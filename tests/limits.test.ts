import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { install, restore } from '../src/statusline-setup.ts';
import { ago, newStore, x } from './helpers.ts';

test('Claude status line rate_limits become plan limits', () => {
  const s = newStore();
  const now = Math.floor(Date.now() / 1000);
  s.claudeStatusLine({
    model: { display_name: 'Opus' },
    rate_limits: { five_hour: { used_percentage: 23.5, resets_at: now + 3600 }, seven_day: { used_percentage: 41.2, resets_at: now + 86400 } },
  });
  const [l] = s.snapshot(Date.now()).limits;
  assert.equal(l?.provider, 'claude');
  assert.equal(l?.fiveHour?.usedPct, 23.5);
  assert.equal(l?.weekly?.resetsAt, (now + 86400) * 1000);
});

test('status line without rate_limits (API key users) adds nothing', () => {
  const s = newStore();
  s.claudeStatusLine({ model: { display_name: 'Opus' } });
  assert.equal(s.snapshot(Date.now()).limits.length, 0);
});

test('windows past their reset are dropped', () => {
  const s = newStore();
  const now = Math.floor(Date.now() / 1000);
  s.claudeStatusLine({ rate_limits: { five_hour: { used_percentage: 99, resets_at: now - 10 }, seven_day: { used_percentage: 50, resets_at: now + 999 } } });
  const [l] = s.snapshot(Date.now()).limits;
  assert.equal(l?.fiveHour, null);
  assert.equal(l?.weekly?.usedPct, 50);
});

test('Codex rate_limits from token_count (window_minutes and resets_in_seconds)', () => {
  const s = newStore();
  const file = { sessionId: null as string | null, key: 'f' };
  s.codexLine(x('session_meta', ago(30), { id: 'cx', cwd: '/p/app' }), file);
  s.codexLine(
    x('event_msg', ago(10), {
      type: 'token_count',
      info: null,
      rate_limits: {
        primary: { used_percent: 18, window_minutes: 300, resets_in_seconds: 7200 },
        secondary: { used_percent: 9, window_minutes: 10080, resets_in_seconds: 400_000 },
      },
    }),
    file,
  );
  const l = s.snapshot(Date.now()).limits.find((x) => x.provider === 'codex');
  assert.equal(l?.fiveHour?.usedPct, 18);
  assert.equal(l?.weekly?.usedPct, 9);
  assert.ok((l?.fiveHour?.resetsAt ?? 0) > Date.now());
});

test('status line setup keeps and restores the user status line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ad-'));
  const file = join(dir, 'settings.json');
  writeFileSync(file, JSON.stringify({ model: 'opus', statusLine: { type: 'command', command: 'echo hi', padding: 2 } }));
  const out = install(file, 'sh "/app/scripts/statusline.sh"');
  const orig = out.find((l) => l.startsWith('ORIG_JSON_B64='))?.split('=').slice(1).join('=') ?? '';
  const cmd = out.find((l) => l.startsWith('ORIG_CMD_B64='))?.slice('ORIG_CMD_B64='.length) ?? '';
  assert.equal(Buffer.from(cmd, 'base64').toString(), 'echo hi');
  let s = JSON.parse(readFileSync(file, 'utf8'));
  assert.match(s.statusLine.command, /statusline\.sh" # agentdeck-statusline$/);
  assert.equal(s.statusLine.padding, 2);
  assert.deepEqual(install(file, 'sh "/other/statusline.sh"'), [], 'reinstall keeps the saved original');
  restore(file, orig);
  s = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(s.statusLine, { type: 'command', command: 'echo hi', padding: 2 });
  assert.equal(s.model, 'opus');
});

test('restore without a previous status line removes ours; a user-changed one is left alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ad-'));
  const file = join(dir, 'settings.json');
  writeFileSync(file, JSON.stringify({}));
  install(file, 'sh "/app/statusline.sh"');
  restore(file, '');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).statusLine, undefined);
  writeFileSync(file, JSON.stringify({ statusLine: { type: 'command', command: 'my-own' } }));
  restore(file, '');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).statusLine.command, 'my-own');
});
