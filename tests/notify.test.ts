import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Notice, Notifier, notifySettings } from '../src/notify.ts';
import type { AgentSnapshot } from '../src/types.ts';

function snap(over: Partial<AgentSnapshot>): AgentSnapshot {
  return {
    id: 'a1', provider: 'claude', label: 'release-bot', color: null, project: 'release-bot', cwd: '/p', branch: 'main',
    model: 'claude-opus-4-5', status: 'working', statusReason: null, statusSince: 0, action: null, lastMessage: null,
    lastActivity: 0, startedAt: 0, contextUsed: 0, contextWindow: 200_000, tokens: 0, costUsd: 0, subagents: 0,
    activity: [], hooked: true, approval: null, ...over,
  };
}

function make(env: Record<string, string>) {
  const sent: Notice[] = [];
  const n = new Notifier({ notify: notifySettings(env) }, () => {}, async (x) => void sent.push(x));
  return { n, sent };
}

test('settings parse channels and defaults', () => {
  const s = notifySettings({ AGENTDECK_NTFY_TOPIC: 'abc', AGENTDECK_TELEGRAM_BOT_TOKEN: 't' });
  assert.equal(s.ntfy?.server, 'https://ntfy.sh');
  assert.equal(s.telegram, null); // needs chat id too
  assert.equal(s.delaySeconds, 15);
  assert.equal(s.notifyDone, false);
});

test('needs_input is notified once, only after the delay', () => {
  const { n, sent } = make({ AGENTDECK_NOTIFY_DELAY: '15' });
  const since = 1_000_000;
  const a = snap({ status: 'needs_input', statusSince: since, statusReason: 'Permissão para Bash · git push' });
  n.tick([a], since + 5_000);
  assert.equal(sent.length, 0, 'not before the delay');
  n.tick([a], since + 16_000);
  n.tick([a], since + 30_000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.title, 'release-bot precisa de você');
  assert.equal(sent[0]?.body, 'Permissão para Bash · git push');
  // A new blocked period notifies again.
  n.tick([snap({ status: 'working', statusSince: since + 40_000 })], since + 40_000);
  n.tick([{ ...a, statusSince: since + 50_000 }], since + 70_000);
  assert.equal(sent.length, 2);
});

test('details can be hidden', () => {
  const { n, sent } = make({ AGENTDECK_NOTIFY_DELAY: '0', AGENTDECK_NOTIFY_DETAILS: '0' });
  n.tick([snap({ status: 'needs_input', statusSince: 1, statusReason: 'Permissão para Bash · cat .env' })], 2);
  assert.equal(sent[0]?.body, 'Está esperando sua resposta');
});

test('done notices only when enabled, on working → waiting', () => {
  const off = make({});
  off.n.tick([snap({ status: 'working' })], 1);
  off.n.tick([snap({ status: 'waiting', lastMessage: 'ok' })], 2);
  assert.equal(off.sent.length, 0);

  const on = make({ AGENTDECK_NOTIFY_DONE: '1' });
  on.n.tick([snap({ status: 'working' })], 1);
  on.n.tick([snap({ status: 'waiting', lastMessage: 'Deploy feito.' })], 2);
  assert.equal(on.sent.length, 1);
  assert.equal(on.sent[0]?.kind, 'done');
  assert.equal(on.sent[0]?.body, 'Deploy feito.');
});
