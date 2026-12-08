import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Approvals, hookOutput } from '../src/approvals.ts';

test('a decision from the panel resolves the waiting hook', async () => {
  const a = new Approvals();
  const { approval, decision } = a.open('s1', 'Bash', 'git push', 5000);
  assert.equal(a.forSession('s1')?.id, approval.id);
  assert.equal(a.decide(approval.id, 'allow')?.tool, 'Bash');
  assert.equal(await decision, 'allow');
  assert.equal(a.forSession('s1'), null);
  assert.equal(a.decide(approval.id, 'deny'), null, 'answered only once');
});

test('no answer in time → no decision (Claude Code asks normally)', async () => {
  const a = new Approvals();
  const { decision } = a.open('s1', 'Bash', 'ls', 30);
  assert.equal(await decision, null);
  assert.equal(a.forSession('s1'), null);
});

test('moving on in the terminal cancels the pending prompt', async () => {
  const a = new Approvals();
  const { decision } = a.open('s1', 'Bash', 'ls', 5000);
  a.cancelSession('s1');
  assert.equal(await decision, null);
});

test('a new prompt in the same session supersedes the previous one', async () => {
  const a = new Approvals();
  const first = a.open('s1', 'Bash', 'a', 5000);
  const second = a.open('s1', 'Edit', 'b', 5000);
  assert.equal(await first.decision, null);
  assert.equal(a.forSession('s1')?.id, second.approval.id);
  a.cancel(second.approval.id);
});

test('hook output matches Claude Code PermissionRequest format', () => {
  assert.deepEqual(JSON.parse(hookOutput('allow')), {
    hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
  });
  const deny = JSON.parse(hookOutput('deny'));
  assert.equal(deny.hookSpecificOutput.decision.behavior, 'deny');
  assert.match(deny.hookSpecificOutput.decision.message, /Agent Deck/);
});
