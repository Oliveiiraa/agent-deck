import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { notifySettings, type NotifySettings } from './notify.ts';
import type { Provider } from './types.ts';

export interface PriceRule {
  /** Case-insensitive substring of the model id. First match wins. */
  match: string;
  /** USD per million tokens. */
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export interface LabelRule {
  name: string;
  color?: string;
  match: {
    /** Case-insensitive substring of the session working directory. */
    cwdIncludes?: string;
    provider?: Provider;
  };
}

export interface DeckConfig {
  /** Where Agent Deck keeps its own files (config.json, agent-deck.env). */
  home: string;
  port: number;
  host: string;
  /** Optional shared secret. When set, the iPad must open the URL with ?t=<token> once. */
  token: string | null;
  /** Shared secret hooks send in X-Agent-Deck-Key. Required for hooks that don't come from localhost (Docker). */
  hookKey: string | null;
  /** Running inside the Docker image: LAN addresses printed by the server are meaningless. */
  inDocker: boolean;
  claudeDir: string;
  codexDir: string;
  /** Hide a session after this many minutes without activity (unless it needs you). */
  sessionTtlMinutes: number;
  /** A session that finished its turn becomes "idle" after this many minutes. */
  idleAfterMinutes: number;
  dailyBudgetUsd: number | null;
  /** Name published on the LAN as <name>.local (install.sh --name). */
  deckName: string;
  /** install.sh set up the mDNS publisher. */
  mdnsEnabled: boolean;
  /** Port as seen from other devices (differs from `port` inside Docker). */
  publicPort: number;
  /** docker | launchd | systemd | background, as recorded by install.sh. */
  mode: string | null;
  /** owner/repo used for update checks. */
  repoSlug: string;
  /** Check GitHub for new versions (AGENTDECK_UPDATE_CHECK=0 turns it off). */
  updateCheck: boolean;
  /** install.sh set up the host-side updater, so the panel can trigger updates. */
  updaterEnabled: boolean;
  /** Phone notifications (ntfy, Telegram, webhook). */
  notify: NotifySettings;
  /** Answer Claude Code permission prompts from the panel (opt-in). */
  remoteApproval: boolean;
  /** How long the PermissionRequest hook waits for the panel, in seconds. */
  approvalWaitSec: number;
  labels: LabelRule[];
  prices: PriceRule[];
  defaultContextWindow: { claude: number; codex: number };
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PUBLIC_DIR = join(ROOT, 'public');

export function appVersion(): string {
  try {
    const pkg: unknown = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    const v = isRecord(pkg) ? pkg['version'] : null;
    return typeof v === 'string' ? v : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * API list prices used for the cost estimate. Subscription plans (Pro/Max, ChatGPT)
 * do not bill per token, so treat the figure as "what this would cost on the API".
 * Override or extend in config.json; first matching rule wins.
 */
const DEFAULT_PRICES: PriceRule[] = [
  { match: 'opus-4-1', input: 15, output: 75, cacheWrite: 18.75, cacheRead: 1.5 },
  { match: 'opus-4-2025', input: 15, output: 75, cacheWrite: 18.75, cacheRead: 1.5 },
  { match: 'opus', input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  { match: 'sonnet', input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3 },
  { match: 'haiku', input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.1 },
  { match: 'gpt-5', input: 1.25, output: 10, cacheWrite: 0, cacheRead: 0.125 },
  { match: 'codex', input: 1.25, output: 10, cacheWrite: 0, cacheRead: 0.125 },
  { match: '', input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3 },
];

export function agentDeckHome(): string {
  return process.env['AGENTDECK_HOME'] ?? join(homedir(), '.agent-deck');
}

/** Minimal KEY=VALUE parser for agent-deck.env (shared with the hook script and Docker's env_file). */
function readEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export function defaults(): DeckConfig {
  const home = homedir();
  return {
    home: agentDeckHome(),
    port: 4777,
    host: '0.0.0.0',
    token: null,
    hookKey: null,
    inDocker: process.env['AGENTDECK_IN_DOCKER'] === '1',
    claudeDir: process.env['CLAUDE_CONFIG_DIR'] ?? join(home, '.claude'),
    codexDir: process.env['CODEX_HOME'] ?? join(home, '.codex'),
    sessionTtlMinutes: 90,
    idleAfterMinutes: 10,
    dailyBudgetUsd: null,
    deckName: 'agentdeck',
    mdnsEnabled: false,
    publicPort: 4777,
    mode: null,
    repoSlug: 'Oliveiiraa/agent-deck',
    updateCheck: true,
    updaterEnabled: false,
    notify: notifySettings({}),
    remoteApproval: false,
    approvalWaitSec: 60,
    labels: [],
    prices: DEFAULT_PRICES,
    defaultContextWindow: { claude: 200_000, codex: 272_000 },
  };
}

function expandHome(p: string): string {
  return p.startsWith('~/') ? join(homedir(), p.slice(2)) : p;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function loadConfig(): DeckConfig {
  const cfg = defaults();
  const candidates = [process.env['AGENTDECK_CONFIG'], join(cfg.home, 'config.json'), join(ROOT, 'config.json')];
  const file = candidates.find((f): f is string => typeof f === 'string' && existsSync(f));
  if (file) {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!isRecord(raw)) throw new Error(`${file}: expected a JSON object`);
    if (typeof raw['port'] === 'number') cfg.port = raw['port'];
    if (typeof raw['host'] === 'string') cfg.host = raw['host'];
    if (typeof raw['token'] === 'string' && raw['token'].length > 0) cfg.token = raw['token'];
    if (typeof raw['claudeDir'] === 'string') cfg.claudeDir = expandHome(raw['claudeDir']);
    if (typeof raw['codexDir'] === 'string') cfg.codexDir = expandHome(raw['codexDir']);
    if (typeof raw['sessionTtlMinutes'] === 'number') cfg.sessionTtlMinutes = raw['sessionTtlMinutes'];
    if (typeof raw['idleAfterMinutes'] === 'number') cfg.idleAfterMinutes = raw['idleAfterMinutes'];
    if (typeof raw['dailyBudgetUsd'] === 'number') cfg.dailyBudgetUsd = raw['dailyBudgetUsd'];
    if (Array.isArray(raw['labels'])) cfg.labels = raw['labels'] as LabelRule[];
    if (Array.isArray(raw['prices'])) cfg.prices = [...(raw['prices'] as PriceRule[]), ...DEFAULT_PRICES];
    if (isRecord(raw['defaultContextWindow'])) {
      const w = raw['defaultContextWindow'];
      if (typeof w['claude'] === 'number') cfg.defaultContextWindow.claude = w['claude'];
      if (typeof w['codex'] === 'number') cfg.defaultContextWindow.codex = w['codex'];
    }
  }
  // Precedence: process env > agent-deck.env > config.json > defaults.
  const fileEnv = readEnvFile(join(cfg.home, 'agent-deck.env'));
  const env: Record<string, string | undefined> = { ...fileEnv };
  for (const [k, v] of Object.entries(process.env)) if (v) env[k] = v;
  if (env['AGENTDECK_PORT']) cfg.port = Number(env['AGENTDECK_PORT']);
  if (env['AGENTDECK_HOST']) cfg.host = env['AGENTDECK_HOST'];
  if (env['AGENTDECK_TOKEN']) cfg.token = env['AGENTDECK_TOKEN'];
  if (env['AGENTDECK_HOOK_KEY']) cfg.hookKey = env['AGENTDECK_HOOK_KEY'];
  if (env['AGENTDECK_CLAUDE_DIR']) cfg.claudeDir = expandHome(env['AGENTDECK_CLAUDE_DIR']);
  if (env['AGENTDECK_CODEX_DIR']) cfg.codexDir = expandHome(env['AGENTDECK_CODEX_DIR']);
  if (env['AGENTDECK_BUDGET_USD']) cfg.dailyBudgetUsd = Number(env['AGENTDECK_BUDGET_USD']);
  if (env['AGENTDECK_NAME']) cfg.deckName = env['AGENTDECK_NAME'];
  cfg.mdnsEnabled = env['AGENTDECK_MDNS'] === '1';
  cfg.mode = env['AGENTDECK_MODE'] ?? null;
  if (env['AGENTDECK_REPO_SLUG']) cfg.repoSlug = env['AGENTDECK_REPO_SLUG'];
  cfg.updateCheck = env['AGENTDECK_UPDATE_CHECK'] !== '0';
  cfg.updaterEnabled = env['AGENTDECK_UPDATER'] === '1';
  cfg.notify = notifySettings(env);
  cfg.remoteApproval = env['AGENTDECK_REMOTE_APPROVAL'] === '1';
  const wait = Number(env['AGENTDECK_APPROVAL_WAIT']);
  if (Number.isFinite(wait) && wait > 0) cfg.approvalWaitSec = Math.min(600, Math.round(wait));
  // agent-deck.env holds the host port; inside Docker AGENTDECK_PORT is the container port.
  cfg.publicPort = Number(fileEnv['AGENTDECK_PORT'] ?? cfg.port) || cfg.port;
  return cfg;
}

export function priceFor(cfg: DeckConfig, model: string | null): PriceRule {
  const m = (model ?? '').toLowerCase();
  for (const rule of cfg.prices) {
    if (m.includes(rule.match.toLowerCase())) return rule;
  }
  // DEFAULT_PRICES ends with a catch-all, so this is unreachable in practice.
  return DEFAULT_PRICES[DEFAULT_PRICES.length - 1]!;
}

export function labelFor(
  cfg: DeckConfig,
  provider: Provider,
  cwd: string,
): { name: string; color: string | null } | null {
  const c = cwd.toLowerCase();
  for (const rule of cfg.labels) {
    if (rule.match.provider && rule.match.provider !== provider) continue;
    if (rule.match.cwdIncludes && !c.includes(rule.match.cwdIncludes.toLowerCase())) continue;
    return { name: rule.name, color: rule.color ?? null };
  }
  return null;
}
