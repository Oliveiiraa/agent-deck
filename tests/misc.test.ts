import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeClaudeTool, describeCodexTool } from '../src/summarize.ts';
import { isNewer } from '../src/updates.ts';

test('isNewer compares semantic versions', () => {
  assert.equal(isNewer('1.1.0', '1.0.0'), true);
  assert.equal(isNewer('1.10.0', '1.9.9'), true);
  assert.equal(isNewer('v2.0.0', '1.9.0'), true);
  assert.equal(isNewer('1.0.0', '1.0.0'), false);
  assert.equal(isNewer('1.0.1', '1.1.0'), false);
});

test('tool descriptions', () => {
  assert.equal(describeClaudeTool('Edit', { file_path: '/a/b/c.ts' }), 'c.ts');
  assert.equal(describeClaudeTool('WebFetch', { url: 'https://docs.example.com/x' }), 'docs.example.com');
  assert.equal(describeClaudeTool('mcp__github__create_issue', {}), 'create_issue · github');
  assert.equal(describeCodexTool('shell', JSON.stringify({ command: ['zsh', '-lc', 'ls -la'] })), 'ls -la');
});
