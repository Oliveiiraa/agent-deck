export type Provider = 'claude' | 'codex';

/**
 * needs_input – blocked on you (permission prompt, question, plan approval)
 * working     – thinking or running a tool
 * waiting     – finished its turn, waiting for your next instruction
 * idle        – waiting for a long time
 */
export type AgentStatus = 'needs_input' | 'working' | 'waiting' | 'idle';

export interface AgentAction {
  tool: string;
  detail: string;
  startedAt: number;
}

export interface AgentSnapshot {
  id: string;
  provider: Provider;
  label: string;
  color: string | null;
  project: string;
  cwd: string;
  branch: string | null;
  model: string | null;
  status: AgentStatus;
  statusReason: string | null;
  statusSince: number;
  action: AgentAction | null;
  lastMessage: string | null;
  lastActivity: number;
  startedAt: number;
  contextUsed: number;
  contextWindow: number;
  tokens: number;
  costUsd: number;
  subagents: number;
  /** Activity events per minute, oldest → newest, last 30 minutes. */
  activity: number[];
  hooked: boolean;
  /** A permission prompt waiting for an answer from the panel (remote approval on). */
  approval: { id: string; tool: string; detail: string; expiresAt: number } | null;
}

export interface ModelTotals {
  tokens: number;
  costUsd: number;
}

export interface DayTotals {
  date: string;
  tokens: number;
  costUsd: number;
  /** 24 buckets, local time of the machine running the server. */
  costByHour: number[];
  byModel: Record<string, ModelTotals>;
}

export type FeedKind = 'needs_input' | 'done' | 'started' | 'resumed' | 'ended' | 'decided';

export interface FeedEvent {
  at: number;
  agentId: string;
  label: string;
  provider: Provider;
  kind: FeedKind;
  text: string;
}

export type UpdateStatus = 'idle' | 'requested' | 'running' | 'done' | 'failed';

export interface UpdateInfo {
  current: string;
  latest: string | null;
  available: boolean;
  /** The host-side updater is installed, so the panel can trigger the update. */
  canAuto: boolean;
  status: UpdateStatus;
  statusAt: number | null;
  message: string | null;
  checkedAt: number | null;
  changesUrl: string;
}

export interface LimitWindow {
  /** 0–100 (may exceed 100 when over the limit). */
  usedPct: number;
  /** Epoch ms when the window resets; null when unknown. */
  resetsAt: number | null;
}

/** Subscription rate limits as reported by the tools themselves (Claude status line, Codex rollouts). */
export interface PlanLimits {
  provider: Provider;
  fiveHour: LimitWindow | null;
  weekly: LimitWindow | null;
  updatedAt: number;
}

export interface DeckState {
  now: number;
  /** Version of the running server and update state. */
  app: { version: string; update: UpdateInfo };
  agents: AgentSnapshot[];
  today: DayTotals;
  feed: FeedEvent[];
  budgetUsd: number | null;
  hooksSeen: boolean;
  limits: PlanLimits[];
  demo: boolean;
}

/** Payload Claude Code sends to command hooks on stdin. */
export interface ClaudeHookPayload {
  session_id?: string;
  transcript_path?: string;
  cwd?: string;
  hook_event_name?: string;
  message?: string;
  notification_type?: string;
  tool_name?: string;
  tool_input?: unknown;
  prompt?: string;
}

/** Payload Codex sends to the `notify` program (first CLI argument). */
export interface CodexNotifyPayload {
  type?: string;
  'thread-id'?: string;
  'turn-id'?: string;
  cwd?: string;
  'last-assistant-message'?: string;
}

/** What the "Conectar aparelho" panel needs to build links for other devices. */
export interface ConnectInfo {
  name: string;
  mdns: { enabled: boolean; active: boolean };
  port: number;
  token: string | null;
  lanIps: string[];
  mode: string | null;
  version: string;
  demo: boolean;
  /** Configured phone-notification channels (names only, never secrets). */
  notify: string[];
}

/** Everything in DeckState except the app/update block, which the server adds. */
export type DeckSnapshot = Omit<DeckState, 'app'>;
