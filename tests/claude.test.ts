import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agent, ago, cAssistant, cToolResult, cUser, newStore } from './helpers.ts';

test('prompt + tool call → working, with the tool as the current action', () => {
  const s = newStore();
  s.claudeLine(cUser('s1', ago(5), 'roda os testes'));
  s.claudeLine(cAssistant('s1', ago(4), 'm1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test --filter api' } }]));
  const a = agent(s, 's1');
  assert.equal(a.status, 'working');
  assert.equal(a.action?.tool, 'Bash');
  assert.equal(a.action?.detail, 'pnpm test --filter api');
  assert.equal(a.project, 'billing-api');
  assert.equal(a.branch, 'main');
  assert.equal(a.model, 'claude-opus-4-5');
});

test('final assistant text with no pending tool → waiting after a few seconds', () => {
  const s = newStore();
  s.claudeLine(cUser('s1', ago(60), 'oi'));
  s.claudeLine(cAssistant('s1', ago(30), 'm1', [{ type: 'text', text: 'Pronto, terminei.' }]));
  const a = agent(s, 's1');
  assert.equal(a.status, 'waiting');
  assert.equal(a.lastMessage, 'Pronto, terminei.');
  assert.equal(a.action, null);
});

test('tool result clears the pending tool and keeps working', () => {
  const s = newStore();
  s.claudeLine(cAssistant('s1', ago(10), 'm1', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/a/b/invoice.ts' } }]));
  s.claudeLine(cToolResult('s1', ago(9), 't1'));
  const a = agent(s, 's1');
  assert.equal(a.status, 'working');
  assert.equal(a.action?.tool, 'Pensando');
});

test('AskUserQuestion pending → needs_input, even without hooks', () => {
  const s = newStore();
  s.claudeLine(
    cAssistant('s1', ago(20), 'm1', [
      { type: 'tool_use', id: 't1', name: 'AskUserQuestion', input: { questions: [{ question: 'Qual banco usar?' }] } },
    ]),
  );
  const a = agent(s, 's1');
  assert.equal(a.status, 'needs_input');
  assert.match(a.statusReason ?? '', /Qual banco usar\?/);
});

test('usage repeated across content blocks of one message is counted once', () => {
  const s = newStore();
  const usage = { input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 1000, cache_read_input_tokens: 10_000 };
  s.claudeLine(cAssistant('s1', ago(10), 'm1', [{ type: 'text', text: 'a' }], usage));
  s.claudeLine(cAssistant('s1', ago(10), 'm1', [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }], usage));
  const a = agent(s, 's1');
  assert.equal(a.tokens, 100 + 50 + 1000 + 10_000);
  assert.equal(a.contextUsed, 100 + 1000 + 10_000 + 50);
  // Opus 4.5+: $5 in, $25 out, $6.25 cache write, $0.50 cache read per MTok
  const expected = (100 * 5 + 50 * 25 + 1000 * 6.25 + 10_000 * 0.5) / 1_000_000;
  assert.ok(Math.abs(a.costUsd - expected) < 1e-12, `${a.costUsd} vs ${expected}`);
});

test('<synthetic> messages are not billed', () => {
  const s = newStore();
  s.claudeLine({ ...(cAssistant('s1', ago(5), 'm1', [{ type: 'text', text: 'x' }]) as object), message: { id: 'm1', model: '<synthetic>', content: [], usage: { input_tokens: 999, output_tokens: 999 } } });
  assert.equal(agent(s, 's1').tokens, 0);
});

test('subagent (sidechain) usage counts toward cost but not the main context', () => {
  const s = newStore();
  s.claudeLine(cAssistant('s1', ago(10), 'm1', [{ type: 'text', text: 'main' }], { input_tokens: 1000, output_tokens: 0 }));
  s.claudeLine(cAssistant('s1', ago(5), 'm2', [{ type: 'text', text: 'sub' }], { input_tokens: 50_000, output_tokens: 0 }, { isSidechain: true, agentId: 'a1' }));
  const a = agent(s, 's1');
  assert.equal(a.contextUsed, 1000);
  assert.equal(a.tokens, 51_000);
  assert.equal(a.subagents, 1);
});

test('context above 200k switches the window to 1M', () => {
  const s = newStore();
  s.claudeLine(cAssistant('s1', ago(5), 'm1', [{ type: 'text', text: 'x' }], { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 350_000 }));
  assert.equal(agent(s, 's1').contextWindow, 1_000_000);
});

test('interrupted request ends the turn', () => {
  const s = newStore();
  s.claudeLine(cAssistant('s1', ago(30), 'm1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'sleep 100' } }]));
  s.claudeLine(cUser('s1', ago(20), '[Request interrupted by user for tool use]'));
  assert.equal(agent(s, 's1').status, 'waiting');
});

test('long silence after finishing → idle', () => {
  const s = newStore({ idleAfterMinutes: 10 });
  s.claudeLine(cAssistant('s1', ago(15 * 60), 'm1', [{ type: 'text', text: 'feito' }]));
  assert.equal(agent(s, 's1').status, 'idle');
});

test('sessions older than the TTL are hidden', () => {
  const s = newStore({ sessionTtlMinutes: 90 });
  s.claudeLine(cAssistant('old', ago(3 * 3600), 'm1', [{ type: 'text', text: 'x' }]));
  assert.equal(s.snapshot(Date.now()).agents.length, 0);
});

test('cwd label rule and AGENTDECK_LABEL', () => {
  const s = newStore({ labels: [{ name: 'Billing', color: '#5eead4', match: { cwdIncludes: 'billing' } }] });
  s.claudeLine(cUser('s1', ago(5), 'oi'));
  let a = agent(s, 's1');
  assert.equal(a.label, 'Billing');
  assert.equal(a.color, '#5eead4');
  s.claudeHook({ session_id: 's1', hook_event_name: 'UserPromptSubmit' }, 'release-bot');
  a = agent(s, 's1');
  assert.equal(a.label, 'release-bot');
});
