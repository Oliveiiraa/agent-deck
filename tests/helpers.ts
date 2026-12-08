import { defaults, type DeckConfig } from '../src/config.ts';
import { Store } from '../src/store.ts';
import type { AgentSnapshot } from '../src/types.ts';

export function testConfig(over: Partial<DeckConfig> = {}): DeckConfig {
  return { ...defaults(), home: '/nonexistent', labels: [], ...over };
}

export function newStore(over: Partial<DeckConfig> = {}): Store {
  return new Store(testConfig(over));
}

/** ISO timestamp `secondsAgo` seconds before now (transcripts store ISO strings). */
export function ago(secondsAgo: number): string {
  return new Date(Date.now() - secondsAgo * 1000).toISOString();
}

export function agent(store: Store, id: string): AgentSnapshot {
  const a = store.snapshot(Date.now()).agents.find((x) => x.id === id);
  if (!a) throw new Error(`agent ${id} not in snapshot`);
  return a;
}

// ───────── Claude Code transcript lines ─────────

const base = (sid: string, at: string) => ({ sessionId: sid, cwd: '/Users/dev/projects/billing-api', gitBranch: 'main', timestamp: at });

export function cUser(sid: string, at: string, text: string): unknown {
  return { ...base(sid, at), type: 'user', message: { role: 'user', content: text } };
}

export function cToolResult(sid: string, at: string, toolUseId: string): unknown {
  return {
    ...base(sid, at),
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: 'ok' }] },
  };
}

interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

export function cAssistant(
  sid: string,
  at: string,
  msgId: string,
  content: unknown[],
  usage: Usage = { input_tokens: 10, output_tokens: 20 },
  extra: Record<string, unknown> = {},
): unknown {
  return {
    ...base(sid, at),
    type: 'assistant',
    requestId: `req_${msgId}`,
    message: { id: msgId, model: 'claude-opus-4-5', role: 'assistant', content, usage },
    ...extra,
  };
}

// ───────── Codex rollout lines ─────────

export function x(type: string, at: string, payload: Record<string, unknown>): unknown {
  return { timestamp: at, type, payload };
}
