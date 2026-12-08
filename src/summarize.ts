import { basename } from 'node:path';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

export function oneLine(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Human-readable one-liner for a Claude Code tool call. */
export function describeClaudeTool(name: string, input: unknown): string {
  const i = isRecord(input) ? input : {};
  if (name.startsWith('mcp__')) {
    const [, server = '', tool = name] = name.split('__');
    return `${tool} · ${server}`;
  }
  switch (name) {
    case 'Bash':
    case 'BashOutput':
      return oneLine(str(i['command']) ?? str(i['description']) ?? '');
    case 'Read':
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit': {
      const p = str(i['file_path']) ?? str(i['notebook_path']);
      return p ? basename(p) : '';
    }
    case 'Grep':
    case 'Glob':
      return oneLine(str(i['pattern']) ?? '');
    case 'WebFetch':
      return host(str(i['url']) ?? '');
    case 'WebSearch':
      return oneLine(str(i['query']) ?? '');
    case 'Task':
    case 'Agent':
      return oneLine(str(i['description']) ?? str(i['subagent_type']) ?? 'subagente');
    case 'TodoWrite':
      return 'atualizando a lista de tarefas';
    case 'ExitPlanMode':
      return 'plano pronto para aprovação';
    case 'AskUserQuestion': {
      const qs = i['questions'];
      if (Array.isArray(qs) && isRecord(qs[0])) return oneLine(str(qs[0]['question']) ?? 'pergunta');
      return 'pergunta';
    }
    case 'Skill':
      return oneLine(str(i['skill']) ?? str(i['command']) ?? '');
    default: {
      const first = Object.values(i).find((v) => typeof v === 'string');
      return typeof first === 'string' ? oneLine(first) : '';
    }
  }
}

/** Human-readable one-liner for a Codex tool call. */
export function describeCodexTool(name: string, rawArgs: unknown): string {
  if (name === 'apply_patch' && typeof rawArgs === 'string') {
    const m = /\*\*\* (?:Update|Add|Delete) File: (.+)/.exec(rawArgs);
    return m?.[1] ? basename(m[1].trim()) : 'aplicando patch';
  }
  let args: unknown = rawArgs;
  if (typeof rawArgs === 'string') {
    try {
      args = JSON.parse(rawArgs);
    } catch {
      return oneLine(rawArgs);
    }
  }
  if (!isRecord(args)) return '';
  const cmd = args['command'] ?? args['cmd'];
  if (Array.isArray(cmd)) {
    const parts = cmd.filter((c): c is string => typeof c === 'string');
    // ["bash", "-lc", "<script>"] → "<script>"
    const script = parts[0]?.endsWith('sh') && parts[1]?.startsWith('-') ? parts.slice(2) : parts;
    return oneLine(script.join(' '));
  }
  if (typeof cmd === 'string') return oneLine(cmd);
  const first = Object.values(args).find((v) => typeof v === 'string');
  return typeof first === 'string' ? oneLine(first) : '';
}
