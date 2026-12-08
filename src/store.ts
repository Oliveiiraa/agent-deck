import { basename } from 'node:path';
import { labelFor, priceFor, type DeckConfig } from './config.ts';
import { describeClaudeTool, describeCodexTool, oneLine } from './summarize.ts';
import type {
  AgentAction,
  AgentSnapshot,
  AgentStatus,
  ClaudeHookPayload,
  CodexNotifyPayload,
  DayTotals,
  DeckSnapshot,
  FeedEvent,
  FeedKind,
  LimitWindow,
  PlanLimits,
  Provider,
} from './types.ts';

type LastEntry = 'none' | 'user_prompt' | 'thinking' | 'tool_result' | 'assistant_text' | 'turn_complete';
type HookKind = 'working' | 'waiting' | 'needs';

interface PendingTool {
  id: string;
  name: string;
  detail: string;
  at: number;
}

interface HookState {
  kind: HookKind;
  at: number;
  message: string | null;
  tool: { name: string; detail: string } | null;
}

interface UsageTotals {
  input: number;
  cached: number;
  output: number;
  total: number;
}

interface Session {
  id: string;
  provider: Provider;
  cwd: string;
  branch: string | null;
  model: string | null;
  envLabel: string | null;
  startedAt: number;
  lastActivity: number;
  lastEntry: LastEntry;
  lastEntryAt: number;
  pending: PendingTool | null;
  approval: { at: number; detail: string } | null;
  lastMessage: string | null;
  tokens: number;
  costUsd: number;
  contextUsed: number;
  contextWindowHint: number | null;
  subagentsSeen: Map<string, number>;
  activityTimes: number[];
  hook: HookState | null;
  ended: boolean;
  seenUsage: Set<string>;
  codexPrevTotals: UsageTotals | null;
  prevStatus: AgentStatus | null;
  statusSince: number;
}

const MIN = 60_000;
const FEED_MAX = 40;
const ACTIVITY_BUCKETS = 30;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}
function parseTs(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}
function localDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function emptyDay(date: string): DayTotals {
  return { date, tokens: 0, costUsd: 0, costByHour: new Array<number>(24).fill(0), byModel: {} };
}

/** Text blocks of a Claude message content (string or block array). */
function claudeText(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  const parts = content
    .filter((b): b is Record<string, unknown> => isRecord(b) && b['type'] === 'text')
    .map((b) => str(b['text']) ?? '');
  return parts.length ? parts.join('\n') : null;
}

export class Store {
  readonly cfg: DeckConfig;
  readonly sessions = new Map<string, Session>();
  private day: DayTotals;
  private feed: FeedEvent[] = [];
  private warm = false;
  hooksSeen = false;
  private readonly limits = new Map<Provider, PlanLimits>();

  constructor(cfg: DeckConfig) {
    this.cfg = cfg;
    this.day = emptyDay(localDate(Date.now()));
  }

  /** Call once the initial backfill is done, so old transitions don't flood the feed. */
  markWarm(): void {
    this.snapshot(Date.now());
    this.warm = true;
  }

  // ───────────────────────── sessions ─────────────────────────

  private session(id: string, provider: Provider, at: number): Session {
    let s = this.sessions.get(id);
    if (!s) {
      s = {
        id,
        provider,
        cwd: '',
        branch: null,
        model: null,
        envLabel: null,
        startedAt: at,
        lastActivity: at,
        lastEntry: 'none',
        lastEntryAt: at,
        pending: null,
        approval: null,
        lastMessage: null,
        tokens: 0,
        costUsd: 0,
        contextUsed: 0,
        contextWindowHint: null,
        subagentsSeen: new Map(),
        activityTimes: [],
        hook: null,
        ended: false,
        seenUsage: new Set(),
        codexPrevTotals: null,
        prevStatus: null,
        statusSince: at,
      };
      this.sessions.set(id, s);
    }
    return s;
  }

  private touch(s: Session, at: number): void {
    if (at > s.lastActivity) s.lastActivity = at;
    if (at < s.startedAt) s.startedAt = at;
    s.activityTimes.push(at);
    if (s.activityTimes.length > 4000) s.activityTimes = s.activityTimes.slice(-2000);
  }

  private setEntry(s: Session, entry: LastEntry, at: number): void {
    if (at >= s.lastEntryAt) {
      s.lastEntry = entry;
      s.lastEntryAt = at;
    }
  }

  private addUsage(s: Session, at: number, model: string | null, u: UsageTotals, cacheWrite: number): void {
    const price = priceFor(this.cfg, model);
    const freshInput = Math.max(0, u.input - u.cached);
    const cost =
      (freshInput * price.input + u.output * price.output + u.cached * price.cacheRead + cacheWrite * price.cacheWrite) /
      1_000_000;
    s.tokens += u.total;
    s.costUsd += cost;

    const date = localDate(at);
    this.rollDay(Date.now());
    if (date !== this.day.date) return;
    this.day.tokens += u.total;
    this.day.costUsd += cost;
    const hour = new Date(at).getHours();
    this.day.costByHour[hour] = (this.day.costByHour[hour] ?? 0) + cost;
    const key = model ?? 'desconhecido';
    const m = (this.day.byModel[key] ??= { tokens: 0, costUsd: 0 });
    m.tokens += u.total;
    m.costUsd += cost;
  }

  private rollDay(now: number): void {
    const today = localDate(now);
    if (today !== this.day.date) this.day = emptyDay(today);
  }

  // ───────────────────────── Claude Code transcripts ─────────────────────────

  claudeLine(obj: unknown): void {
    if (!isRecord(obj)) return;
    const type = obj['type'];
    if (type !== 'user' && type !== 'assistant') return;
    const sessionId = str(obj['sessionId']);
    const at = parseTs(obj['timestamp']);
    if (!sessionId || at === null) return;

    const s = this.session(sessionId, 'claude', at);
    const cwd = str(obj['cwd']);
    if (cwd) s.cwd = cwd;
    const branch = str(obj['gitBranch']);
    if (branch) s.branch = branch;
    this.touch(s, at);

    const sidechain = obj['isSidechain'] === true;
    const msg = isRecord(obj['message']) ? obj['message'] : null;
    if (!msg) return;

    if (sidechain) {
      s.subagentsSeen.set(str(obj['agentId']) ?? 'sub', at);
    }

    if (type === 'assistant') {
      const model = str(msg['model']);
      const usage = isRecord(msg['usage']) ? msg['usage'] : null;
      const dedupKey = `${str(msg['id']) ?? ''}:${str(obj['requestId']) ?? ''}`;
      if (usage && model !== '<synthetic>' && !s.seenUsage.has(dedupKey)) {
        s.seenUsage.add(dedupKey);
        const input = num(usage['input_tokens']);
        const cacheWrite = num(usage['cache_creation_input_tokens']);
        const cacheRead = num(usage['cache_read_input_tokens']);
        const output = num(usage['output_tokens']);
        this.addUsage(
          s,
          at,
          model,
          // For Claude, input_tokens excludes cache reads/writes; fold them so `input - cached` stays the fresh part.
          { input: input + cacheRead, cached: cacheRead, output, total: input + cacheWrite + cacheRead + output },
          cacheWrite,
        );
        if (!sidechain) s.contextUsed = input + cacheWrite + cacheRead + output;
      }
      if (sidechain) return;
      if (model && model !== '<synthetic>') s.model = model;

      const content = Array.isArray(msg['content']) ? msg['content'] : [];
      for (const block of content) {
        if (!isRecord(block)) continue;
        if (block['type'] === 'tool_use') {
          const name = str(block['name']) ?? 'tool';
          s.pending = { id: str(block['id']) ?? '', name, detail: describeClaudeTool(name, block['input']), at };
          this.setEntry(s, 'thinking', at);
        } else if (block['type'] === 'text') {
          const text = str(block['text']);
          if (text) {
            s.lastMessage = oneLine(text, 280);
            if (!s.pending) this.setEntry(s, 'assistant_text', at);
          }
        } else if (block['type'] === 'thinking') {
          this.setEntry(s, 'thinking', at);
        }
      }
      return;
    }

    // type === 'user'
    if (sidechain) return;
    const content = msg['content'];
    if (Array.isArray(content) && content.some((b) => isRecord(b) && b['type'] === 'tool_result')) {
      for (const b of content) {
        if (isRecord(b) && b['type'] === 'tool_result' && s.pending && b['tool_use_id'] === s.pending.id) {
          s.pending = null;
        }
      }
      this.setEntry(s, 'tool_result', at);
      return;
    }
    if (obj['isMeta'] === true) return;
    const text = claudeText(content) ?? '';
    if (text.startsWith('[Request interrupted')) {
      s.pending = null;
      this.setEntry(s, 'turn_complete', at);
      return;
    }
    if (text.startsWith('<local-command-stdout>') || text.startsWith('<command-name>')) return;
    s.pending = null;
    this.setEntry(s, 'user_prompt', at);
  }

  claudeHook(p: ClaudeHookPayload, envLabel: string | null): void {
    this.hooksSeen = true;
    const id = str(p.session_id);
    if (!id) return;
    const now = Date.now();
    const s = this.session(id, 'claude', now);
    if (p.cwd) s.cwd = p.cwd;
    if (envLabel) s.envLabel = envLabel;
    const event = p.hook_event_name ?? '';
    const message = str(p.message);

    switch (event) {
      case 'SessionStart':
        s.ended = false;
        this.touch(s, now);
        return;
      case 'SessionEnd':
        s.ended = true;
        return;
      case 'UserPromptSubmit':
      case 'PostToolUse':
        s.ended = false;
        s.hook = { kind: 'working', at: now, message: null, tool: null };
        this.touch(s, now);
        return;
      case 'PreToolUse': {
        const name = str(p.tool_name) ?? 'tool';
        const detail = describeClaudeTool(name, p.tool_input);
        if (name === 'AskUserQuestion') {
          s.hook = { kind: 'needs', at: now, message: `Pergunta: ${detail}`, tool: { name, detail } };
        } else if (name === 'ExitPlanMode') {
          s.hook = { kind: 'needs', at: now, message: 'Plano aguardando sua aprovação', tool: { name, detail } };
        } else {
          s.hook = { kind: 'working', at: now, message: null, tool: { name, detail } };
        }
        this.touch(s, now);
        return;
      }
      case 'PermissionRequest': {
        const name = str(p.tool_name) ?? s.pending?.name ?? 'ferramenta';
        const detail = p.tool_input !== undefined ? describeClaudeTool(name, p.tool_input) : (s.pending?.detail ?? '');
        s.hook = {
          kind: 'needs',
          at: now,
          message: `Permissão para ${name}${detail ? ` · ${detail}` : ''}`,
          tool: { name, detail },
        };
        return;
      }
      case 'Stop':
        s.hook = { kind: 'waiting', at: now, message: null, tool: null };
        s.pending = null;
        return;
      case 'Notification': {
        const type = p.notification_type ?? '';
        const text = message ?? '';
        if (
          type === 'permission_prompt' ||
          type === 'elicitation_dialog' ||
          /permission|approv|needs your/i.test(text)
        ) {
          const tool = s.hook?.tool ?? (s.pending ? { name: s.pending.name, detail: s.pending.detail } : null);
          const reason = tool
            ? `Permissão para ${tool.name}${tool.detail ? ` · ${tool.detail}` : ''}`
            : text || 'Precisa da sua aprovação';
          s.hook = { kind: 'needs', at: now, message: reason, tool };
        } else if (type === 'idle_prompt' || /waiting for your input/i.test(text)) {
          s.hook = { kind: 'waiting', at: now, message: null, tool: null };
        }
        return;
      }
      default:
        return;
    }
  }

  /** Claude Code status line JSON: `rate_limits.five_hour|seven_day.{used_percentage,resets_at}`. */
  claudeStatusLine(payload: unknown): void {
    this.hooksSeen = true;
    if (!isRecord(payload) || !isRecord(payload['rate_limits'])) return;
    const rl = payload['rate_limits'];
    const win = (v: unknown): LimitWindow | null => {
      if (!isRecord(v) || typeof v['used_percentage'] !== 'number') return null;
      const reset = num(v['resets_at']);
      return { usedPct: v['used_percentage'], resetsAt: reset > 0 ? reset * 1000 : null };
    };
    const fiveHour = win(rl['five_hour']);
    const weekly = win(rl['seven_day']);
    if (!fiveHour && !weekly) return;
    this.limits.set('claude', { provider: 'claude', fiveHour, weekly, updatedAt: Date.now() });
  }

  /** Codex token_count events carry `rate_limits.{primary,secondary}` (5 h and weekly windows). */
  private codexRateLimits(rl: Record<string, unknown>, at: number): void {
    const win = (v: unknown): { w: LimitWindow; minutes: number } | null => {
      if (!isRecord(v) || typeof v['used_percent'] !== 'number') return null;
      let resetsAt: number | null = null;
      if (num(v['resets_at']) > 0) resetsAt = num(v['resets_at']) * 1000;
      else if (num(v['resets_in_seconds']) > 0) resetsAt = at + num(v['resets_in_seconds']) * 1000;
      return { w: { usedPct: v['used_percent'], resetsAt }, minutes: num(v['window_minutes']) };
    };
    const windows = [win(rl['primary']), win(rl['secondary'])].filter((x): x is NonNullable<typeof x> => x !== null);
    if (!windows.length) return;
    let fiveHour: LimitWindow | null = null;
    let weekly: LimitWindow | null = null;
    windows.forEach((x, i) => {
      // Prefer the declared window length; fall back to primary = 5 h, secondary = weekly.
      const isWeekly = x.minutes > 0 ? x.minutes >= 24 * 60 : i === 1;
      if (isWeekly) weekly = x.w;
      else fiveHour = x.w;
    });
    const prev = this.limits.get('codex');
    if (prev && prev.updatedAt > at) return;
    this.limits.set('codex', { provider: 'codex', fiveHour, weekly, updatedAt: at });
  }

  // ───────────────────────── Codex rollouts ─────────────────────────

  /** `fileKey` identifies the rollout file; the session id comes from its session_meta line. */
  codexLine(obj: unknown, file: { sessionId: string | null; key: string }): void {
    if (!isRecord(obj)) return;
    const at = parseTs(obj['timestamp']);
    const payload = isRecord(obj['payload']) ? obj['payload'] : null;
    if (at === null || !payload) return;
    const type = obj['type'];

    if (type === 'session_meta') {
      file.sessionId = str(payload['id']) ?? file.key;
      const s = this.session(file.sessionId, 'codex', parseTs(payload['timestamp']) ?? at);
      const cwd = str(payload['cwd']);
      if (cwd) s.cwd = cwd;
      const git = isRecord(payload['git']) ? payload['git'] : null;
      const branch = git ? str(git['branch']) : null;
      if (branch) s.branch = branch;
      return;
    }

    const s = this.session(file.sessionId ?? file.key, 'codex', at);
    this.touch(s, at);

    if (type === 'turn_context') {
      const model = str(payload['model']);
      if (model) s.model = model;
      const cwd = str(payload['cwd']);
      if (cwd) s.cwd = cwd;
      return;
    }

    const ptype = payload['type'];
    if (type === 'response_item') {
      s.approval = null;
      switch (ptype) {
        case 'function_call':
        case 'custom_tool_call':
        case 'local_shell_call': {
          const name = str(payload['name']) ?? (ptype === 'local_shell_call' ? 'shell' : 'tool');
          const args = payload['arguments'] ?? payload['input'] ?? payload['action'];
          s.pending = { id: str(payload['call_id']) ?? '', name, detail: describeCodexTool(name, args), at };
          this.setEntry(s, 'thinking', at);
          return;
        }
        case 'function_call_output':
        case 'custom_tool_call_output':
          if (s.pending && payload['call_id'] === s.pending.id) s.pending = null;
          this.setEntry(s, 'tool_result', at);
          return;
        case 'reasoning':
        case 'web_search_call':
          this.setEntry(s, 'thinking', at);
          return;
        case 'message': {
          const role = payload['role'];
          const content = Array.isArray(payload['content']) ? payload['content'] : [];
          const text = content
            .filter((b): b is Record<string, unknown> => isRecord(b))
            .map((b) => str(b['text']) ?? '')
            .join('\n')
            .trim();
          if (role === 'assistant' && text) {
            s.lastMessage = oneLine(text, 280);
            this.setEntry(s, 'assistant_text', at);
          } else if (role === 'user' && text && !text.startsWith('<')) {
            s.pending = null;
            this.setEntry(s, 'user_prompt', at);
          }
          return;
        }
        default:
          return;
      }
    }

    if (type === 'event_msg') {
      switch (ptype) {
        case 'token_count': {
          if (isRecord(payload['rate_limits'])) this.codexRateLimits(payload['rate_limits'], at);
          const info = isRecord(payload['info']) ? payload['info'] : null;
          if (!info) return;
          const total = isRecord(info['total_token_usage']) ? info['total_token_usage'] : null;
          const last = isRecord(info['last_token_usage']) ? info['last_token_usage'] : null;
          const win = num(info['model_context_window']);
          if (win > 0) s.contextWindowHint = win;
          if (last) {
            s.contextUsed = num(last['total_tokens']) || num(last['input_tokens']) + num(last['output_tokens']);
          }
          if (total) {
            const cur: UsageTotals = {
              input: num(total['input_tokens']),
              cached: num(total['cached_input_tokens']),
              output: num(total['output_tokens']),
              total: num(total['total_tokens']),
            };
            const prev = s.codexPrevTotals ?? { input: 0, cached: 0, output: 0, total: 0 };
            if (cur.total > prev.total) {
              this.addUsage(
                s,
                at,
                s.model,
                {
                  input: Math.max(0, cur.input - prev.input),
                  cached: Math.max(0, cur.cached - prev.cached),
                  output: Math.max(0, cur.output - prev.output),
                  total: cur.total - prev.total,
                },
                0,
              );
              s.codexPrevTotals = cur;
            }
          }
          return;
        }
        case 'agent_message': {
          const m = str(payload['message']);
          if (m) s.lastMessage = oneLine(m, 280);
          return;
        }
        case 'user_message':
          s.pending = null;
          s.approval = null;
          this.setEntry(s, 'user_prompt', at);
          return;
        case 'task_started':
          this.setEntry(s, 'thinking', at);
          return;
        case 'task_complete':
        case 'turn_aborted': {
          const m = str(payload['last_agent_message']);
          if (m) s.lastMessage = oneLine(m, 280);
          s.pending = null;
          this.setEntry(s, 'turn_complete', at);
          return;
        }
        case 'exec_approval_request':
        case 'apply_patch_approval_request': {
          const cmd = payload['command'];
          const detail = Array.isArray(cmd)
            ? describeCodexTool('shell', { command: cmd })
            : ptype === 'apply_patch_approval_request'
              ? 'aplicar alterações nos arquivos'
              : '';
          s.approval = { at, detail };
          return;
        }
        default:
          return;
      }
    }
  }

  codexNotify(p: CodexNotifyPayload): void {
    this.hooksSeen = true;
    const id = str(p['thread-id']);
    if (!id) return;
    const s = this.sessions.get(id);
    if (!s) return;
    const now = Date.now();
    if (p.type === 'agent-turn-complete') {
      const m = str(p['last-assistant-message']);
      if (m) s.lastMessage = oneLine(m, 280);
      s.pending = null;
      s.hook = { kind: 'waiting', at: now, message: null, tool: null };
    }
  }

  // ───────────────────────── status & snapshot ─────────────────────────

  private derive(s: Session, now: number): { status: AgentStatus; reason: string | null; action: AgentAction | null } {
    let status: AgentStatus;
    let reason: string | null = null;
    let action: AgentAction | null = s.pending
      ? { tool: s.pending.name, detail: s.pending.detail, startedAt: s.pending.at }
      : null;

    const hook = s.hook && s.hook.at >= s.lastEntryAt - 1500 ? s.hook : null;

    if (s.approval) {
      status = 'needs_input';
      reason = s.approval.detail ? `Aprovar comando · ${s.approval.detail}` : 'Precisa da sua aprovação';
    } else if (hook) {
      status = hook.kind === 'needs' ? 'needs_input' : hook.kind;
      reason = hook.message;
      if (!action && hook.tool && hook.kind !== 'waiting') {
        action = { tool: hook.tool.name, detail: hook.tool.detail, startedAt: hook.at };
      }
    } else if (s.pending?.name === 'AskUserQuestion') {
      status = 'needs_input';
      reason = `Pergunta: ${s.pending.detail}`;
    } else if (s.pending?.name === 'ExitPlanMode') {
      status = 'needs_input';
      reason = 'Plano aguardando sua aprovação';
    } else if (s.pending) {
      status = 'working';
    } else {
      switch (s.lastEntry) {
        case 'user_prompt':
        case 'thinking':
        case 'tool_result':
          status = 'working';
          break;
        case 'assistant_text':
          status = now - s.lastEntryAt < 4000 ? 'working' : 'waiting';
          break;
        default:
          status = 'waiting';
      }
    }

    if (status === 'working' && !action) {
      action = { tool: 'Pensando', detail: '', startedAt: s.lastEntryAt };
    }
    if (status !== 'working') action = status === 'needs_input' ? action : null;

    const quiet = now - s.lastActivity;
    if (status === 'waiting' && quiet > this.cfg.idleAfterMinutes * MIN) status = 'idle';
    // A "working" session that has been silent this long most likely crashed or was closed.
    if (status === 'working' && quiet > 20 * MIN) {
      status = 'idle';
      action = null;
    }
    return { status, reason, action };
  }

  private labelOf(s: Session): { label: string; color: string | null } {
    const rule = labelFor(this.cfg, s.provider, s.cwd);
    if (s.envLabel) return { label: s.envLabel, color: rule?.color ?? null };
    if (rule) return { label: rule.name, color: rule.color };
    return { label: s.cwd ? basename(s.cwd) : s.id.slice(0, 8), color: null };
  }

  /** Records a decision taken on the panel (remote approval) in the feed. */
  logDecision(sessionId: string, text: string): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    const { label } = this.labelOf(s);
    this.pushFeed(this.feedEvent(s, label, 'decided', text, Date.now()));
  }

  private pushFeed(e: FeedEvent): void {
    if (!this.warm) return;
    this.feed.unshift(e);
    if (this.feed.length > FEED_MAX) this.feed.length = FEED_MAX;
  }

  snapshot(now: number): DeckSnapshot {
    this.rollDay(now);
    const ttl = this.cfg.sessionTtlMinutes * MIN;
    const agents: AgentSnapshot[] = [];

    for (const s of this.sessions.values()) {
      const { status, reason, action } = this.derive(s, now);
      const { label, color } = this.labelOf(s);
      const quiet = now - s.lastActivity;
      const visible = !s.ended && (quiet < ttl || (status === 'needs_input' && quiet < 24 * 60 * MIN));

      if (s.prevStatus !== status) {
        if (s.prevStatus === null && visible && quiet < 5 * MIN) {
          this.pushFeed(this.feedEvent(s, label, 'started', `Nova sessão em ${basename(s.cwd) || 'projeto'}`, now));
        } else if (s.prevStatus !== null && visible) {
          if (status === 'needs_input') {
            this.pushFeed(this.feedEvent(s, label, 'needs_input', reason ?? 'Precisa de você', now));
          } else if (status === 'waiting' && s.prevStatus === 'working') {
            this.pushFeed(this.feedEvent(s, label, 'done', s.lastMessage ?? 'Concluiu o turno', now));
          } else if (status === 'working' && (s.prevStatus === 'idle' || s.prevStatus === 'needs_input')) {
            this.pushFeed(this.feedEvent(s, label, 'resumed', 'Voltou a trabalhar', now));
          }
        }
        s.prevStatus = status;
        s.statusSince = this.warm ? now : Math.max(s.lastEntryAt, s.hook?.at ?? 0);
      }
      if (!visible) continue;

      const buckets = new Array<number>(ACTIVITY_BUCKETS).fill(0);
      const since = now - ACTIVITY_BUCKETS * MIN;
      s.activityTimes = s.activityTimes.filter((t) => t >= since);
      for (const t of s.activityTimes) {
        const idx = Math.min(ACTIVITY_BUCKETS - 1, Math.floor((t - since) / MIN));
        buckets[idx] = (buckets[idx] ?? 0) + 1;
      }

      let subagents = 0;
      for (const t of s.subagentsSeen.values()) if (now - t < 90_000) subagents++;

      const defaultWindow = this.cfg.defaultContextWindow[s.provider];
      const contextWindow =
        s.contextWindowHint ?? (s.provider === 'claude' && s.contextUsed > defaultWindow ? 1_000_000 : defaultWindow);

      agents.push({
        id: s.id,
        provider: s.provider,
        label,
        color,
        project: s.cwd ? basename(s.cwd) : '',
        cwd: s.cwd,
        branch: s.branch,
        model: s.model,
        status,
        statusReason: reason,
        statusSince: s.statusSince,
        action,
        lastMessage: s.lastMessage,
        lastActivity: s.lastActivity,
        startedAt: s.startedAt,
        contextUsed: s.contextUsed,
        contextWindow,
        tokens: s.tokens,
        costUsd: s.costUsd,
        subagents,
        activity: buckets,
        hooked: s.hook !== null,
        approval: null,
      });
    }

    const rank: Record<AgentStatus, number> = { needs_input: 0, working: 1, waiting: 2, idle: 3 };
    agents.sort((a, b) => rank[a.status] - rank[b.status] || a.startedAt - b.startedAt);

    return {
      now,
      agents,
      today: this.day,
      feed: this.feed,
      budgetUsd: this.cfg.dailyBudgetUsd,
      hooksSeen: this.hooksSeen,
      limits: this.planLimits(now),
      demo: false,
    };
  }

  /** Windows past their reset time are dropped (the numbers would be stale). */
  private planLimits(now: number): PlanLimits[] {
    const fresh = (w: LimitWindow | null): LimitWindow | null => (w && w.resetsAt !== null && w.resetsAt <= now ? null : w);
    const out: PlanLimits[] = [];
    for (const l of this.limits.values()) {
      const fiveHour = fresh(l.fiveHour);
      const weekly = fresh(l.weekly);
      if (fiveHour || weekly) out.push({ ...l, fiveHour, weekly });
    }
    return out.sort((a, b) => a.provider.localeCompare(b.provider));
  }

  private feedEvent(s: Session, label: string, kind: FeedKind, text: string, at: number): FeedEvent {
    return { at, agentId: s.id, label, provider: s.provider, kind, text: oneLine(text, 140) };
  }
}
