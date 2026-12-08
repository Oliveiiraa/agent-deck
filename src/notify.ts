import type { DeckConfig } from './config.ts';
import type { AgentSnapshot } from './types.ts';

/**
 * Phone notifications. Configured in ~/.agent-deck/agent-deck.env (see `agent-deck notify`):
 *   AGENTDECK_NTFY_TOPIC / AGENTDECK_NTFY_SERVER / AGENTDECK_NTFY_TOKEN
 *   AGENTDECK_TELEGRAM_BOT_TOKEN / AGENTDECK_TELEGRAM_CHAT_ID
 *   AGENTDECK_WEBHOOK_URL
 *   AGENTDECK_NOTIFY_DELAY   seconds an agent must stay blocked before notifying (default 15),
 *                            so you aren't pinged for prompts you answer at the computer
 *   AGENTDECK_NOTIFY_DONE    1 = also notify when an agent finishes its turn
 *   AGENTDECK_NOTIFY_DETAILS 0 = leave the command/file out of the message
 */

export interface NotifySettings {
  ntfy: { server: string; topic: string; token: string | null } | null;
  telegram: { botToken: string; chatId: string } | null;
  webhookUrl: string | null;
  delaySeconds: number;
  notifyDone: boolean;
  includeDetails: boolean;
}

export type NotifyKind = 'needs_input' | 'done' | 'test';

export interface Notice {
  kind: NotifyKind;
  title: string;
  body: string;
  agent: Pick<AgentSnapshot, 'id' | 'label' | 'project' | 'provider'> | null;
}

type Sender = (n: Notice) => Promise<void>;

export function notifySettings(env: Record<string, string | undefined>): NotifySettings {
  const topic = env['AGENTDECK_NTFY_TOPIC']?.trim();
  const tgToken = env['AGENTDECK_TELEGRAM_BOT_TOKEN']?.trim();
  const tgChat = env['AGENTDECK_TELEGRAM_CHAT_ID']?.trim();
  const delay = Number(env['AGENTDECK_NOTIFY_DELAY']);
  return {
    ntfy: topic
      ? {
          server: (env['AGENTDECK_NTFY_SERVER']?.trim() || 'https://ntfy.sh').replace(/\/+$/, ''),
          topic,
          token: env['AGENTDECK_NTFY_TOKEN']?.trim() || null,
        }
      : null,
    telegram: tgToken && tgChat ? { botToken: tgToken, chatId: tgChat } : null,
    webhookUrl: env['AGENTDECK_WEBHOOK_URL']?.trim() || null,
    delaySeconds: Number.isFinite(delay) && delay >= 0 ? delay : 15,
    notifyDone: env['AGENTDECK_NOTIFY_DONE'] === '1',
    includeDetails: env['AGENTDECK_NOTIFY_DETAILS'] !== '0',
  };
}

export function channelNames(s: NotifySettings): string[] {
  const out: string[] = [];
  if (s.ntfy) out.push('ntfy');
  if (s.telegram) out.push('Telegram');
  if (s.webhookUrl) out.push('webhook');
  return out;
}

async function post(url: string, init: RequestInit): Promise<void> {
  const res = await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} respondeu ${res.status}`);
}

function senders(s: NotifySettings): Sender[] {
  const list: Sender[] = [];
  const ntfy = s.ntfy;
  if (ntfy) {
    list.push((n) => {
      const headers: Record<string, string> = {
        // ntfy reads non-ASCII titles only when RFC 2047-encoded.
        Title: `=?UTF-8?B?${Buffer.from(n.title).toString('base64')}?=`,
        Priority: n.kind === 'needs_input' ? 'high' : 'default',
        Tags: n.kind === 'needs_input' ? 'warning' : n.kind === 'done' ? 'white_check_mark' : 'bell',
      };
      if (ntfy.token) headers['Authorization'] = `Bearer ${ntfy.token}`;
      return post(`${ntfy.server}/${encodeURIComponent(ntfy.topic)}`, { headers, body: n.body });
    });
  }
  const tg = s.telegram;
  if (tg) {
    list.push((n) =>
      post(`https://api.telegram.org/bot${tg.botToken}/sendMessage`, {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tg.chatId, text: `${n.title}\n${n.body}`, disable_web_page_preview: true }),
      }),
    );
  }
  const hook = s.webhookUrl;
  if (hook) {
    list.push((n) =>
      post(hook, {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: n.kind, title: n.title, text: n.body, agent: n.agent, at: new Date().toISOString() }),
      }),
    );
  }
  return list;
}

/** Watches agent snapshots and sends at most one notice per blocked period / finished turn. */
export class Notifier {
  readonly settings: NotifySettings;
  private readonly send: Sender[];
  private readonly notifiedNeeds = new Map<string, number>(); // agent id → statusSince notified
  private readonly prevStatus = new Map<string, AgentSnapshot['status']>();
  private readonly log: (msg: string) => void;

  constructor(cfg: Pick<DeckConfig, 'notify'>, log: (msg: string) => void = (m) => console.error(m), sendOverride?: Sender) {
    this.settings = cfg.notify;
    this.send = sendOverride ? [sendOverride] : senders(cfg.notify);
    this.log = log;
  }

  get enabled(): boolean {
    return this.send.length > 0;
  }

  private dispatch(n: Notice): Promise<void> {
    return Promise.allSettled(this.send.map((s) => s(n))).then((results) => {
      for (const r of results) if (r.status === 'rejected') this.log(`[notify] ${String(r.reason)}`);
    });
  }

  tick(agents: AgentSnapshot[], now: number): void {
    if (!this.enabled) return;
    const seen = new Set<string>();
    for (const a of agents) {
      seen.add(a.id);
      const prev = this.prevStatus.get(a.id);
      this.prevStatus.set(a.id, a.status);

      if (a.status === 'needs_input') {
        const due = now - a.statusSince >= this.settings.delaySeconds * 1000;
        if (due && this.notifiedNeeds.get(a.id) !== a.statusSince) {
          this.notifiedNeeds.set(a.id, a.statusSince);
          const why = this.settings.includeDetails && a.statusReason ? a.statusReason : 'Está esperando sua resposta';
          void this.dispatch({
            kind: 'needs_input',
            title: `${a.label} precisa de você`,
            body: why,
            agent: { id: a.id, label: a.label, project: a.project, provider: a.provider },
          });
        }
      } else if (this.settings.notifyDone && prev === 'working' && a.status === 'waiting') {
        const body = this.settings.includeDetails && a.lastMessage ? a.lastMessage : 'Terminou e está aguardando a próxima instrução';
        void this.dispatch({
          kind: 'done',
          title: `${a.label} terminou`,
          body,
          agent: { id: a.id, label: a.label, project: a.project, provider: a.provider },
        });
      }
    }
    for (const id of this.prevStatus.keys()) {
      if (!seen.has(id)) {
        this.prevStatus.delete(id);
        this.notifiedNeeds.delete(id);
      }
    }
  }

  async test(): Promise<{ ok: boolean; message: string }> {
    if (!this.enabled) return { ok: false, message: 'Nenhum canal configurado. Rode: agent-deck notify ntfy' };
    const results = await Promise.allSettled(
      this.send.map((s) =>
        s({ kind: 'test', title: 'Agent Deck', body: 'Teste de notificação: está funcionando.', agent: null }),
      ),
    );
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed.length) return { ok: false, message: failed.map((f) => String(f.reason)).join('; ') };
    return { ok: true, message: `Enviado para ${channelNames(this.settings).join(', ')}` };
  }
}
