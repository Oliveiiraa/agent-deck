import { timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { appVersion, loadConfig, PUBLIC_DIR } from './config.ts';
import { demoState } from './demo.ts';
import { Store } from './store.ts';
import { describeClaudeTool } from './summarize.ts';
import { Updates } from './updates.ts';
import { channelNames, Notifier } from './notify.ts';
import { Approvals, type Decision, hookOutput } from './approvals.ts';
import type { ClaudeHookPayload, CodexNotifyPayload, ConnectInfo, DeckState } from './types.ts';
import { Watcher } from './watcher.ts';

const DEMO = process.argv.includes('--demo') || process.env['AGENTDECK_DEMO'] === '1';
const cfg = loadConfig();
const store = new Store(cfg);
const watcher = new Watcher(store);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const clients = new Set<ServerResponse>();

const version = appVersion();
const updates = new Updates(cfg, version);
const notifier = new Notifier(cfg);
const approvals = new Approvals();

/** Hook events that mean the session moved past a pending prompt (e.g. answered in the terminal). */
const MOVED_ON = new Set(['PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'Stop', 'SessionEnd']);

/** mdns.sh rewrites ~/.agent-deck/mdns.state every 15 s with the IP it is publishing. */
async function mdnsState(): Promise<{ active: boolean; ip: string | null }> {
  const file = join(cfg.home, 'mdns.state');
  try {
    const [st, txt] = await Promise.all([stat(file), readFile(file, 'utf8')]);
    const ip = /^ip=(.+)$/m.exec(txt)?.[1]?.trim() ?? null;
    return { active: Date.now() - st.mtimeMs < 60_000 && !!ip, ip };
  } catch {
    return { active: false, ip: null };
  }
}

async function connectInfo(): Promise<ConnectInfo> {
  if (DEMO) {
    return {
      name: cfg.deckName,
      mdns: { enabled: true, active: true },
      port: cfg.publicPort,
      token: 'demo',
      lanIps: ['192.168.0.12'],
      mode: 'demo',
      version,
      demo: true,
      notify: ['ntfy'],
    };
  }
  const mdns = await mdnsState();
  // Inside Docker the container's own addresses are useless; the host IP comes from mdns.state.
  const ips = cfg.inDocker ? [] : lanAddresses();
  if (mdns.ip && !ips.includes(mdns.ip)) ips.unshift(mdns.ip);
  return {
    name: cfg.deckName,
    mdns: { enabled: cfg.mdnsEnabled, active: cfg.mdnsEnabled && mdns.active },
    port: cfg.publicPort,
    token: cfg.token,
    lanIps: ips,
    mode: cfg.mode,
    version,
    demo: false,
    notify: channelNames(cfg.notify),
  };
}

function state(): DeckState {
  const s = DEMO ? demoState(Date.now()) : store.snapshot(Date.now());
  const agents = DEMO
    ? s.agents
    : s.agents.map((a) => {
        const p = approvals.forSession(a.id);
        return { ...a, approval: p ? { id: p.id, tool: p.tool, detail: p.detail, expiresAt: p.expiresAt } : null };
      });
  return { ...s, agents, app: { version, update: updates.info() } };
}

function isLoopback(req: IncomingMessage): boolean {
  const a = req.socket.remoteAddress ?? '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Hooks are trusted from localhost (native mode) or with the shared key (Docker, where they arrive via the bridge). */
function hookAllowed(req: IncomingMessage): boolean {
  const key = req.headers['x-agent-deck-key'];
  if (cfg.hookKey && typeof key === 'string' && safeEqual(key, cfg.hookKey)) return true;
  return isLoopback(req) && !cfg.inDocker;
}

function authorized(req: IncomingMessage, url: URL): boolean {
  if (!cfg.token) return true;
  if (url.searchParams.get('t') === cfg.token) return true;
  const cookie = req.headers.cookie ?? '';
  return cookie.split(/;\s*/).includes(`agentdeck=${encodeURIComponent(cfg.token)}`);
}

async function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = chunk as Buffer;
    size += b.length;
    if (size > limit) throw new Error('payload too large');
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8'): void {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

async function serveStatic(res: ServerResponse, pathname: string): Promise<void> {
  const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = normalize(join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'forbidden');
  try {
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch {
    send(res, 404, 'not found');
  }
}

const server = createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;

    // Hooks come from Claude Code / Codex running on this machine only.
    if (req.method === 'POST' && (path === '/hook' || path === '/hook/codex' || path === '/hook/statusline')) {
      if (!hookAllowed(req)) return send(res, 403, 'hook rejected: missing or wrong X-Agent-Deck-Key');
      try {
        const body = await readBody(req);
        const payload: unknown = JSON.parse(body || '{}');
        if (path === '/hook') {
          const label = req.headers['x-agent-label'];
          const p = payload as ClaudeHookPayload;
          store.claudeHook(p, typeof label === 'string' && label.trim() ? label.trim() : null);
          if (p.session_id && MOVED_ON.has(p.hook_event_name ?? '')) approvals.cancelSession(p.session_id);
        } else if (path === '/hook/statusline') {
          store.claudeStatusLine(payload);
        } else {
          store.codexNotify(payload as CodexNotifyPayload);
        }
        broadcast();
        return send(res, 204, '');
      } catch {
        return send(res, 400, 'bad payload');
      }
    }

    // PermissionRequest with remote approval: held open until the panel answers (or it times out).
    if (req.method === 'POST' && path === '/hook/permission') {
      if (!hookAllowed(req)) return send(res, 403, 'hook rejected: missing or wrong X-Agent-Deck-Key');
      let p: ClaudeHookPayload;
      try {
        p = JSON.parse((await readBody(req)) || '{}') as ClaudeHookPayload;
      } catch {
        return send(res, 400, 'bad payload');
      }
      const label = req.headers['x-agent-label'];
      store.claudeHook(p, typeof label === 'string' && label.trim() ? label.trim() : null);
      if (!cfg.remoteApproval || !p.session_id) {
        broadcast();
        return send(res, 204, '');
      }
      const tool = p.tool_name ?? 'ferramenta';
      const detail = describeClaudeTool(tool, p.tool_input);
      const { approval, decision } = approvals.open(p.session_id, tool, detail, cfg.approvalWaitSec * 1000);
      // If the hook gives up (Claude Code cancelled it), stop waiting.
      res.on('close', () => {
        if (!res.writableEnded) approvals.cancel(approval.id);
      });
      broadcast();
      const d = await decision;
      broadcast();
      if (res.destroyed) return;
      if (!d) return send(res, 204, '');
      return send(res, 200, hookOutput(d), MIME['.json']);
    }

    if (path === '/healthz') return send(res, 200, 'ok');

    if (!authorized(req, url)) return send(res, 401, 'Abra o painel com ?t=<token>');
    if (cfg.token && url.searchParams.get('t') === cfg.token) {
      res.setHeader(
        'Set-Cookie',
        `agentdeck=${encodeURIComponent(cfg.token)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict`,
      );
    }

    const approvalMatch = /^\/api\/approvals\/([\w-]+)$/.exec(path);
    if (approvalMatch && req.method === 'POST') {
      if (DEMO) return send(res, 409, JSON.stringify({ ok: false, message: 'Indisponível no modo demo' }), MIME['.json']);
      let body: unknown;
      try {
        body = JSON.parse((await readBody(req, 10_000)) || '{}');
      } catch {
        return send(res, 400, 'bad payload');
      }
      const d = (body as Record<string, unknown>)['decision'];
      if (d !== 'allow' && d !== 'deny') return send(res, 400, 'decision must be allow or deny');
      const done = approvals.decide(approvalMatch[1] ?? '', d as Decision);
      if (!done) {
        return send(res, 404, JSON.stringify({ ok: false, message: 'Esse pedido já foi respondido ou expirou' }), MIME['.json']);
      }
      store.logDecision(
        done.sessionId,
        `${d === 'allow' ? 'Permitido' : 'Negado'} pelo painel · ${done.tool}${done.detail ? ` · ${done.detail}` : ''}`,
      );
      broadcast();
      return send(res, 200, JSON.stringify({ ok: true }), MIME['.json']);
    }

    if (path === '/api/notify/test' && req.method === 'POST') {
      if (DEMO) return send(res, 409, JSON.stringify({ ok: false, message: 'Indisponível no modo demo' }), MIME['.json']);
      const r = await notifier.test();
      return send(res, r.ok ? 200 : 409, JSON.stringify(r), MIME['.json']);
    }

    if (path === '/api/update' && req.method === 'POST') {
      if (DEMO) return send(res, 409, JSON.stringify({ ok: false, message: 'Indisponível no modo demo' }), MIME['.json']);
      const r = await updates.request();
      broadcast();
      return send(res, r.ok ? 202 : 409, JSON.stringify(r), MIME['.json']);
    }

    if (req.method !== 'GET') return send(res, 405, 'method not allowed');

    if (path === '/api/state') return send(res, 200, JSON.stringify(state()), MIME['.json']);
    if (path === '/api/connect') return send(res, 200, JSON.stringify(await connectInfo()), MIME['.json']);

    if (path === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 2000\n\n');
      res.write(`data: ${JSON.stringify(state())}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    return serveStatic(res, path);
  })().catch((err: unknown) => {
    console.error(err);
    if (!res.headersSent) send(res, 500, 'internal error');
  });
});

function broadcast(): void {
  if (clients.size === 0) return;
  const msg = `data: ${JSON.stringify(state())}\n\n`;
  for (const c of clients) c.write(msg);
}

function lanAddresses(): string[] {
  const out: string[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    // Virtual interfaces (Docker bridges, VPN tunnels) are not reachable from the iPad.
    if (/^(docker|br-|veth|utun|bridge|vmnet|lo)/.test(name)) continue;
    for (const ni of list ?? []) {
      if (ni.family === 'IPv4' && !ni.internal && !ni.address.startsWith('169.254.')) out.push(ni.address);
    }
  }
  return out;
}

async function main(): Promise<void> {
  if (!DEMO) updates.start();
  if (!DEMO && notifier.enabled) {
    setInterval(() => notifier.tick(store.snapshot(Date.now()).agents, Date.now()), 2000).unref();
    console.log(`  Avisos no celular: ${channelNames(cfg.notify).join(', ')}`);
  }
  if (!DEMO) {
    await watcher.discover();
    await watcher.poll();
    store.markWarm();
    setInterval(() => void watcher.poll(), 1000);
    setInterval(() => void watcher.discover(), 8000);
  }
  setInterval(broadcast, 1000);

  server.listen(cfg.port, cfg.host, () => {
    const q = cfg.token ? `?t=${cfg.token}` : '';
    console.log(`\n  Agent Deck${DEMO ? ' (demo)' : ''} rodando`);
    if (cfg.inDocker) {
      console.log(`  Porta interna ${cfg.port}. O endereço para o iPad aparece no fim do install.sh.`);
    } else {
      console.log(`  Neste computador:  http://localhost:${cfg.port}/${q}`);
      for (const ip of lanAddresses()) console.log(`  No iPad:           http://${ip}:${cfg.port}/${q}`);
    }
    if (!DEMO) {
      console.log(`\n  Lendo ${cfg.claudeDir}/projects e ${cfg.codexDir}/sessions`);
      console.log(`  ${store.sessions.size} sessões carregadas.`);
    }
    if (!cfg.token && cfg.host === '0.0.0.0' && !DEMO) {
      console.log('\n  Aviso: qualquer aparelho na sua rede pode abrir o painel. Defina "token" no config.json para proteger.');
    }
    console.log('');
  });
}

void main();
