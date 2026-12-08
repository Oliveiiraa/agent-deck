import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.ts';

/**
 * Adds (or removes) Agent Deck hooks in ~/.claude/settings.json.
 * The hooks only POST the event JSON to the local server; they never block Claude Code
 * (1 s timeout, errors swallowed). Existing hooks are preserved; a backup is written first.
 */

const MARKER = '# agentdeck';
const EVENTS = [
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'Notification',
  'Stop',
] as const;
const TOOL_EVENTS = new Set<string>(['PreToolUse', 'PostToolUse']);

interface HookCommand {
  type: string;
  command?: string;
  [k: string]: unknown;
}
interface HookGroup {
  matcher?: string;
  hooks: HookCommand[];
  [k: string]: unknown;
}
type Settings = Record<string, unknown> & { hooks?: Record<string, HookGroup[]> };

const cfg = loadConfig();
const settingsPath = join(cfg.claudeDir, 'settings.json');
/**
 * Fallback for Claude Code versions without plugin support: same sender the plugin uses.
 * Prefer the plugin (install.sh does that); this only edits settings.json.
 */
const sender = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'hooks', 'send.sh');
const command = `sh "${sender}" ${MARKER}`;

function load(): Settings {
  if (!existsSync(settingsPath)) return {};
  const raw: unknown = JSON.parse(readFileSync(settingsPath, 'utf8'));
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`${settingsPath} não é um objeto JSON`);
  }
  return raw as Settings;
}

function strip(groups: HookGroup[]): HookGroup[] {
  return groups
    .map((g) => ({ ...g, hooks: g.hooks.filter((h) => !(h.command ?? '').includes(MARKER)) }))
    .filter((g) => g.hooks.length > 0);
}

function save(settings: Settings): void {
  mkdirSync(dirname(settingsPath), { recursive: true });
  if (existsSync(settingsPath)) {
    const backup = `${settingsPath}.agentdeck-backup-${Date.now()}`;
    copyFileSync(settingsPath, backup);
    console.log(`Backup: ${backup}`);
  }
  writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
}

const mode = process.argv[2];
const settings = load();
const hooks: Record<string, HookGroup[]> = settings.hooks ?? {};

if (mode === 'install') {
  for (const event of EVENTS) {
    const groups = strip(hooks[event] ?? []);
    const group: HookGroup = { hooks: [{ type: 'command', command }] };
    if (TOOL_EVENTS.has(event)) group.matcher = '*';
    groups.push(group);
    hooks[event] = groups;
  }
  settings.hooks = hooks;
  save(settings);
  console.log(`Hooks do Agent Deck instalados em ${settingsPath}.`);
  console.log('Reinicie as sessões do Claude Code que já estavam abertas.');
} else if (mode === 'uninstall') {
  for (const event of Object.keys(hooks)) {
    const groups = strip(hooks[event] ?? []);
    if (groups.length) hooks[event] = groups;
    else delete hooks[event];
  }
  if (Object.keys(hooks).length) settings.hooks = hooks;
  else delete settings.hooks;
  save(settings);
  console.log('Hooks do Agent Deck removidos.');
} else {
  console.error('Uso: node scripts/hooks.ts install | uninstall');
  process.exit(1);
}
