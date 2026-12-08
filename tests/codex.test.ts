import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agent, ago, newStore, x } from './helpers.ts';

function session() {
  const s = newStore();
  const file = { sessionId: null as string | null, key: '/tmp/rollout.jsonl' };
  s.codexLine(x('session_meta', ago(60), { id: 'cx1', timestamp: ago(60), cwd: '/Users/dev/mobile-app', git: { branch: 'fix/pix' } }), file);
  s.codexLine(x('turn_context', ago(59), { cwd: '/Users/dev/mobile-app', model: 'gpt-5-codex' }), file);
  return { s, file };
}

test('session meta, model and shell call', () => {
  const { s, file } = session();
  s.codexLine(x('event_msg', ago(58), { type: 'user_message', message: 'corrige o webhook' }), file);
  s.codexLine(
    x('response_item', ago(50), { type: 'function_call', name: 'shell', call_id: 'c1', arguments: JSON.stringify({ command: ['bash', '-lc', 'pnpm test --filter payments'] }) }),
    file,
  );
  const a = agent(s, 'cx1');
  assert.equal(a.provider, 'codex');
  assert.equal(a.project, 'mobile-app');
  assert.equal(a.branch, 'fix/pix');
  assert.equal(a.model, 'gpt-5-codex');
  assert.equal(a.status, 'working');
  assert.equal(a.action?.detail, 'pnpm test --filter payments');
});

test('apply_patch shows the file being edited', () => {
  const { s, file } = session();
  s.codexLine(x('response_item', ago(5), { type: 'custom_tool_call', name: 'apply_patch', call_id: 'c2', input: '*** Begin Patch\n*** Update File: src/pix/webhook.ts\n@@' }), file);
  assert.equal(agent(s, 'cx1').action?.detail, 'webhook.ts');
});

test('token_count uses deltas of the cumulative totals (no double counting)', () => {
  const { s, file } = session();
  const tc = (total: number, cached: number, out: number) =>
    x('event_msg', ago(10), {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: total - out, cached_input_tokens: cached, output_tokens: out, total_tokens: total },
        last_token_usage: { input_tokens: 4000, output_tokens: 200, total_tokens: 4200 },
        model_context_window: 272_000,
      },
    });
  s.codexLine(tc(10_000, 6000, 1000), file);
  s.codexLine(tc(10_000, 6000, 1000), file); // repeated event
  s.codexLine(tc(15_000, 9000, 1500), file);
  const a = agent(s, 'cx1');
  assert.equal(a.tokens, 15_000);
  assert.equal(a.contextUsed, 4200);
  assert.equal(a.contextWindow, 272_000);
  // gpt-5: $1.25 fresh input, $0.125 cached, $10 output
  const expected = ((13_500 - 9000) * 1.25 + 9000 * 0.125 + 1500 * 10) / 1_000_000;
  assert.ok(Math.abs(a.costUsd - expected) < 1e-12, `${a.costUsd} vs ${expected}`);
});

test('task_complete → waiting with the last message', () => {
  const { s, file } = session();
  s.codexLine(x('event_msg', ago(30), { type: 'task_started' }), file);
  s.codexLine(x('event_msg', ago(20), { type: 'task_complete', last_agent_message: 'Webhook corrigido.' }), file);
  const a = agent(s, 'cx1');
  assert.equal(a.status, 'waiting');
  assert.equal(a.lastMessage, 'Webhook corrigido.');
});

test('exec approval request → needs_input until the next item', () => {
  const { s, file } = session();
  s.codexLine(x('event_msg', ago(10), { type: 'exec_approval_request', command: ['bash', '-lc', 'rm -rf node_modules'] }), file);
  let a = agent(s, 'cx1');
  assert.equal(a.status, 'needs_input');
  assert.match(a.statusReason ?? '', /rm -rf node_modules/);
  s.codexLine(x('response_item', ago(5), { type: 'function_call_output', call_id: 'c1' }), file);
  a = agent(s, 'cx1');
  assert.equal(a.status, 'working');
});

test('notify hook marks the turn complete', () => {
  const { s, file } = session();
  s.codexLine(x('event_msg', ago(5), { type: 'task_started' }), file);
  s.codexNotify({ type: 'agent-turn-complete', 'thread-id': 'cx1', 'last-assistant-message': 'Feito!' });
  const a = agent(s, 'cx1');
  assert.equal(a.status, 'waiting');
  assert.equal(a.lastMessage, 'Feito!');
});
