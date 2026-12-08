import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agent, ago, cAssistant, newStore } from './helpers.ts';

test('PermissionRequest → needs_input with the tool and command', () => {
  const s = newStore();
  s.claudeLine(cAssistant('s1', ago(3), 'm1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'git push origin main' } }]));
  s.claudeHook(
    { session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'git push origin main' } },
    null,
  );
  const a = agent(s, 's1');
  assert.equal(a.status, 'needs_input');
  assert.equal(a.statusReason, 'Permissão para Bash · git push origin main');
  assert.equal(a.hooked, true);
  assert.equal(s.hooksSeen, true);
});

test('permission Notification (older Claude Code) → needs_input using the last PreToolUse', () => {
  const s = newStore();
  s.claudeHook({ session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: '/x/deploy.sh' } }, null);
  s.claudeHook({ session_id: 's1', hook_event_name: 'Notification', message: 'Claude needs your permission to use Write' }, null);
  const a = agent(s, 's1');
  assert.equal(a.status, 'needs_input');
  assert.equal(a.statusReason, 'Permissão para Write · deploy.sh');
});

test('after approval the agent works again, Stop makes it wait', () => {
  const s = newStore();
  s.claudeHook({ session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'ls' } }, null);
  s.claudeHook({ session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'Bash' }, null);
  assert.equal(agent(s, 's1').status, 'working');
  s.claudeHook({ session_id: 's1', hook_event_name: 'Stop' }, null);
  assert.equal(agent(s, 's1').status, 'waiting');
});

test('idle Notification is "waiting", not "needs you"', () => {
  const s = newStore();
  s.claudeHook({ session_id: 's1', hook_event_name: 'UserPromptSubmit' }, null);
  s.claudeHook({ session_id: 's1', hook_event_name: 'Notification', notification_type: 'idle_prompt', message: 'Claude is waiting for your input' }, null);
  assert.equal(agent(s, 's1').status, 'waiting');
});

test('SessionEnd hides the session', () => {
  const s = newStore();
  s.claudeHook({ session_id: 's1', hook_event_name: 'SessionStart', cwd: '/p/x' }, null);
  assert.equal(s.snapshot(Date.now()).agents.length, 1);
  s.claudeHook({ session_id: 's1', hook_event_name: 'SessionEnd' }, null);
  assert.equal(s.snapshot(Date.now()).agents.length, 0);
});

test('feed records needs_input transitions after warm-up', () => {
  const s = newStore();
  s.claudeHook({ session_id: 's1', hook_event_name: 'UserPromptSubmit', cwd: '/p/api' }, null);
  s.markWarm();
  s.claudeHook({ session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf dist' } }, null);
  const feed = s.snapshot(Date.now()).feed;
  assert.equal(feed[0]?.kind, 'needs_input');
  assert.match(feed[0]?.text ?? '', /rm -rf dist/);
});
