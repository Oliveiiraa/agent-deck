/**
 * Installs / removes the Agent Deck status line wrapper in Claude Code's settings.json.
 *
 *   node src/statusline-setup.ts install <settings.json> <wrapper command>
 *     → prints ORIG_JSON_B64=… and ORIG_CMD_B64=… (the user's previous statusLine), unless the
 *       wrapper was already installed (then prints nothing, so the saved original is kept)
 *   node src/statusline-setup.ts restore <settings.json> <ORIG_JSON_B64 or "">
 *
 * The wrapper forwards the status line JSON (which carries the plan's 5 h / weekly usage) to the
 * panel and then runs the previous status line command, so what the user sees doesn't change.
 * Runs on the host (native mode) or inside the image (Docker mode), so it needs only Node.
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

export const MARKER = '# agentdeck-statusline';

type Settings = Record<string, unknown>;

function load(file: string): Settings {
  if (!existsSync(file)) return {};
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${file}: not a JSON object`);
  return raw as Settings;
}

function save(file: string, s: Settings): void {
  if (existsSync(file)) copyFileSync(file, `${file}.agentdeck-backup-${Date.now()}`);
  writeFileSync(file, `${JSON.stringify(s, null, 2)}\n`);
}

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64');

export function install(file: string, wrapper: string): string[] {
  const s = load(file);
  const current = s['statusLine'];
  const cur = typeof current === 'object' && current !== null ? (current as Record<string, unknown>) : null;
  const curCmd = typeof cur?.['command'] === 'string' ? (cur['command'] as string) : '';
  const already = curCmd.includes(MARKER);
  // Keep the user's other options (padding, refreshInterval…), replace only the command.
  s['statusLine'] = { ...(cur ?? {}), type: 'command', command: `${wrapper} ${MARKER}` };
  save(file, s);
  if (already) return [];
  return [`ORIG_JSON_B64=${cur ? b64(JSON.stringify(cur)) : ''}`, `ORIG_CMD_B64=${curCmd ? b64(curCmd) : ''}`];
}

export function restore(file: string, origB64: string): void {
  if (!existsSync(file)) return;
  const s = load(file);
  const current = s['statusLine'];
  const curCmd =
    typeof current === 'object' && current !== null ? String((current as Record<string, unknown>)['command'] ?? '') : '';
  if (!curCmd.includes(MARKER)) return; // the user changed it since; leave it alone
  if (origB64) s['statusLine'] = JSON.parse(Buffer.from(origB64, 'base64').toString('utf8')) as unknown;
  else delete s['statusLine'];
  save(file, s);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, file, arg] = process.argv.slice(2);
  if (cmd === 'install' && file && arg) {
    for (const line of install(file, arg)) console.log(line);
  } else if (cmd === 'restore' && file) {
    restore(file, arg ?? '');
  } else {
    console.error('Uso: statusline-setup.ts install <settings.json> <comando> | restore <settings.json> [orig-b64]');
    process.exit(1);
  }
}
