import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DeckConfig } from './config.ts';
import type { UpdateInfo, UpdateStatus } from './types.ts';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 10_000;

/** "1.10.0" > "1.9.3"; pre-release suffixes are ignored. */
export function isNewer(candidate: string, current: string): boolean {
  const parse = (v: string): number[] =>
    v.replace(/^v/, '').split('-')[0]!.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const a = parse(candidate);
  const b = parse(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

const STATUSES: ReadonlySet<string> = new Set(['idle', 'requested', 'running', 'done', 'failed']);

/**
 * Checks GitHub for a newer release and relays "update" requests to the host.
 *
 * The web server never runs the update itself: it only drops a request file. A small
 * host-side service (scripts/updater.sh, under launchd/systemd) picks it up and runs
 * `agent-deck update`. That keeps the HTTP process unprivileged and also works in Docker,
 * where the container cannot rebuild itself.
 */
export class Updates {
  private readonly cfg: DeckConfig;
  private readonly current: string;
  private latest: string | null = null;
  private checkedAt: number | null = null;
  private status: UpdateStatus = 'idle';
  private statusAt: number | null = null;
  private message: string | null = null;
  private releaseUrl: string | null = null;

  constructor(cfg: DeckConfig, current: string) {
    this.cfg = cfg;
    this.current = current;
  }

  private get statusFile(): string {
    return join(this.cfg.home, 'update.status');
  }
  private get requestFile(): string {
    return join(this.cfg.home, 'requests', 'update.request');
  }

  start(): void {
    if (this.cfg.updateCheck) {
      setTimeout(() => void this.check(), FIRST_CHECK_DELAY_MS).unref();
      setInterval(() => void this.check(), CHECK_EVERY_MS).unref();
    }
    void this.readStatus();
    setInterval(() => void this.readStatus(), 2000).unref();
  }

  /**
   * Only published releases count: a merge to main never reaches anyone's machine until the
   * maintainer tags it (tags v* are restricted to repository admins).
   */
  async check(): Promise<void> {
    const url = `https://api.github.com/repos/${this.cfg.repoSlug}/releases/latest`;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': `agent-deck/${this.current}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return;
      const rel: unknown = await res.json();
      if (typeof rel !== 'object' || rel === null) return;
      const r = rel as Record<string, unknown>;
      const tag = r['tag_name'];
      if (typeof tag === 'string' && /^v?\d+\.\d+\.\d+/.test(tag) && r['draft'] !== true && r['prerelease'] !== true) {
        this.latest = tag.replace(/^v/, '');
        this.releaseUrl = typeof r['html_url'] === 'string' ? r['html_url'] : null;
        this.checkedAt = Date.now();
      }
    } catch {
      /* offline or GitHub unreachable: try again next round */
    }
  }

  /** updater.sh writes `status=…`, `at=<epoch s>`, `message=…` to ~/.agent-deck/update.status. */
  private async readStatus(): Promise<void> {
    try {
      const [txt, st] = await Promise.all([readFile(this.statusFile, 'utf8'), stat(this.statusFile)]);
      const get = (k: string): string | null => new RegExp(`^${k}=(.*)$`, 'm').exec(txt)?.[1]?.trim() ?? null;
      const s = get('status') ?? 'idle';
      this.status = STATUSES.has(s) ? (s as UpdateStatus) : 'idle';
      this.statusAt = Number(get('at')) * 1000 || st.mtimeMs;
      this.message = get('message');
    } catch {
      if (this.status !== 'requested') {
        this.status = 'idle';
        this.statusAt = null;
        this.message = null;
      }
    }
    // A request nobody picked up within 2 minutes means the updater service isn't running.
    if (this.status === 'requested' && this.statusAt && Date.now() - this.statusAt > 120_000) {
      this.status = 'failed';
      this.message = 'O atualizador não respondeu. Rode no terminal: agent-deck update';
    }
  }

  async request(): Promise<{ ok: boolean; message: string }> {
    if (!this.cfg.updaterEnabled) {
      return { ok: false, message: 'Atualização pelo painel indisponível nesta instalação. Rode: agent-deck update' };
    }
    if (this.status === 'running' || this.status === 'requested') {
      return { ok: true, message: 'Atualização já em andamento' };
    }
    try {
      await mkdir(join(this.cfg.home, 'requests'), { recursive: true });
      await writeFile(this.requestFile, `${new Date().toISOString()}\n`);
    } catch {
      return { ok: false, message: 'Não deu para pedir a atualização. Rode: agent-deck update' };
    }
    this.status = 'requested';
    this.statusAt = Date.now();
    this.message = null;
    return { ok: true, message: 'Atualização pedida' };
  }

  info(): UpdateInfo {
    return {
      current: this.current,
      latest: this.latest,
      available: this.latest !== null && isNewer(this.latest, this.current),
      canAuto: this.cfg.updaterEnabled,
      status: this.status,
      statusAt: this.statusAt,
      message: this.message,
      checkedAt: this.checkedAt,
      changesUrl: this.releaseUrl ?? `https://github.com/${this.cfg.repoSlug}/blob/main/CHANGELOG.md`,
    };
  }
}
