import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { Store } from './store.ts';

interface Tail {
  path: string;
  kind: 'claude' | 'codex';
  offset: number;
  partial: string;
  mtimeMs: number;
  decoder: StringDecoder;
  codex: { sessionId: string | null; key: string };
}

const READ_CHUNK = 4 * 1024 * 1024;

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

async function walkJsonl(dir: string, depth: number, out: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory() && depth > 0) await walkJsonl(p, depth - 1, out);
    else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
  }
}

/** Codex keeps rollouts in sessions/YYYY/MM/DD/; only the last few days matter. */
function codexDayDirs(codexDir: string, days: number): string[] {
  const dirs: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.now() - i * 86_400_000);
    const y = String(d.getFullYear());
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    dirs.push(join(codexDir, 'sessions', y, m, day));
  }
  return dirs;
}

export class Watcher {
  private readonly store: Store;
  private readonly tails = new Map<string, Tail>();
  private scanning = false;
  private reading = false;

  constructor(store: Store) {
    this.store = store;
  }

  /** Files touched today or inside the session TTL are relevant (today's cost needs the former). */
  private horizon(): number {
    return Math.min(startOfToday(), Date.now() - this.store.cfg.sessionTtlMinutes * 60_000);
  }

  async discover(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const horizon = this.horizon();
      const claude: string[] = [];
      // projects/<encoded-cwd>/<session>.jsonl and projects/<encoded-cwd>/<session>/subagents/*.jsonl
      await walkJsonl(join(this.store.cfg.claudeDir, 'projects'), 3, claude);
      const codex: string[] = [];
      for (const d of codexDayDirs(this.store.cfg.codexDir, 3)) await walkJsonl(d, 0, codex);

      for (const [kind, list] of [['claude', claude], ['codex', codex]] as const) {
        for (const path of list) {
          if (this.tails.has(path)) continue;
          try {
            const st = await stat(path);
            if (st.mtimeMs < horizon) continue;
            this.tails.set(path, {
              path,
              kind,
              offset: 0,
              partial: '',
              mtimeMs: 0,
              decoder: new StringDecoder('utf8'),
              codex: { sessionId: null, key: path },
            });
          } catch {
            /* vanished between readdir and stat */
          }
        }
      }
    } finally {
      this.scanning = false;
    }
  }

  async poll(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    try {
      for (const tail of this.tails.values()) await this.readTail(tail);
    } finally {
      this.reading = false;
    }
  }

  private async readTail(t: Tail): Promise<void> {
    let size: number;
    try {
      const st = await stat(t.path);
      if (st.mtimeMs === t.mtimeMs && st.size === t.offset) return;
      t.mtimeMs = st.mtimeMs;
      size = st.size;
    } catch {
      this.tails.delete(t.path);
      return;
    }
    if (size < t.offset) {
      // Truncated or replaced: start over.
      t.offset = 0;
      t.partial = '';
      t.decoder = new StringDecoder('utf8');
    }
    if (size === t.offset) return;

    const fh = await open(t.path, 'r');
    try {
      while (t.offset < size) {
        const len = Math.min(READ_CHUNK, size - t.offset);
        const buf = Buffer.alloc(len);
        const { bytesRead } = await fh.read(buf, 0, len, t.offset);
        if (bytesRead === 0) break;
        t.offset += bytesRead;
        const text = t.partial + t.decoder.write(buf.subarray(0, bytesRead));
        const lines = text.split('\n');
        t.partial = lines.pop() ?? '';
        for (const line of lines) this.ingest(t, line);
      }
    } finally {
      await fh.close();
    }
  }

  private ingest(t: Tail, line: string): void {
    if (!line.trim()) return;
    let obj: unknown;
    try {
      obj = JSON.parse(line);
    } catch {
      return;
    }
    if (t.kind === 'claude') this.store.claudeLine(obj);
    else this.store.codexLine(obj, t.codex);
  }
}
