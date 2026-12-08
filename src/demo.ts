import type { AgentSnapshot, AgentStatus, DeckSnapshot, FeedEvent, Provider } from './types.ts';

/** Synthetic, slowly-changing state so the dashboard can be previewed without real sessions. */

interface DemoAgent {
  id: string;
  provider: Provider;
  label: string;
  color: string | null;
  project: string;
  branch: string;
  model: string;
  baseStatus: AgentStatus;
  reason?: string;
  actions: Array<[string, string]>;
  message: string;
  context: number;
  window: number;
  tokens: number;
  cost: number;
  subagents: number;
  startedMinAgo: number;
  intensity: number;
}

const AGENTS: DemoAgent[] = [
  {
    id: 'demo-release-bot',
    provider: 'claude',
    label: 'release-bot',
    color: '#5eead4',
    project: 'release-bot',
    branch: 'main',
    model: 'claude-opus-4-5',
    baseStatus: 'needs_input',
    reason: 'Permissão para Bash · git push origin main',
    actions: [['Bash', 'git push origin main']],
    message: 'Commits prontos. Vou subir a branch main para o remoto e abrir o deploy.',
    context: 118_400,
    window: 200_000,
    tokens: 2_840_000,
    cost: 4.12,
    subagents: 0,
    startedMinAgo: 74,
    intensity: 5,
  },
  {
    id: 'demo-api',
    provider: 'claude',
    label: 'billing-api',
    color: null,
    project: 'billing-api',
    branch: 'feat/usage-alerts',
    model: 'claude-sonnet-4-5',
    baseStatus: 'working',
    actions: [
      ['Edit', 'usage-alert.service.ts'],
      ['Bash', 'pnpm vitest run usage-alert'],
      ['Read', 'invoice.repository.ts'],
      ['Grep', 'periodStart'],
      ['Task', 'Revisar cobertura de testes do módulo de alertas'],
    ],
    message: 'Adicionei o alerta de consumo por plano e estou rodando a suíte de testes do módulo.',
    context: 64_200,
    window: 200_000,
    tokens: 1_310_000,
    cost: 1.86,
    subagents: 2,
    startedMinAgo: 41,
    intensity: 9,
  },
  {
    id: 'demo-mobile',
    provider: 'codex',
    label: 'mobile-app',
    color: null,
    project: 'mobile-app',
    branch: 'fix/payment-webhook',
    model: 'gpt-5-codex',
    baseStatus: 'working',
    actions: [
      ['shell', 'pnpm test --filter payments'],
      ['apply_patch', 'payment-webhook.controller.ts'],
      ['shell', 'rg "idempotency" src/payments'],
    ],
    message: 'O webhook de pagamento processava eventos duplicados. Corrigindo a idempotência.',
    context: 151_000,
    window: 272_000,
    tokens: 920_000,
    cost: 0.94,
    subagents: 0,
    startedMinAgo: 23,
    intensity: 7,
  },
  {
    id: 'demo-video',
    provider: 'claude',
    label: 'video-pipeline',
    color: null,
    project: 'video-pipeline',
    branch: 'render-variations',
    model: 'claude-opus-4-5',
    baseStatus: 'waiting',
    actions: [],
    message: 'Pronto: o pipeline agora gera 3 variações por roteiro. Quer que eu ligue a fila de render?',
    context: 172_900,
    window: 200_000,
    tokens: 3_420_000,
    cost: 5.37,
    subagents: 0,
    startedMinAgo: 128,
    intensity: 3,
  },
  {
    id: 'demo-docs',
    provider: 'claude',
    label: 'docs-site',
    color: null,
    project: 'docs-site',
    branch: 'main',
    model: 'claude-haiku-4-5',
    baseStatus: 'idle',
    actions: [],
    message: 'Documentação publicada no preview. Os textos novos estão em guide.md.',
    context: 22_100,
    window: 200_000,
    tokens: 210_000,
    cost: 0.09,
    subagents: 0,
    startedMinAgo: 190,
    intensity: 1,
  },
];

function noise(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

const T0 = Date.now();

export function demoState(now: number): DeckSnapshot {
  const tick = Math.floor((now - T0) / 6000);
  const agents: AgentSnapshot[] = AGENTS.map((a, i) => {
    const action = a.actions.length ? a.actions[(tick + i) % a.actions.length]! : null;
    const activity = Array.from({ length: 30 }, (_, k) => {
      const v = noise(i * 100 + k + Math.floor((now - T0) / 60000));
      return a.baseStatus === 'idle' && k > 8 ? 0 : Math.round(v * a.intensity * (0.4 + k / 50));
    });
    const grow = (now - T0) / 1000;
    return {
      id: a.id,
      provider: a.provider,
      label: a.label,
      color: a.color,
      project: a.project,
      cwd: `/Users/dev/projects/${a.project}`,
      branch: a.branch,
      model: a.model,
      status: a.baseStatus,
      statusReason: a.reason ?? null,
      statusSince: a.baseStatus === 'needs_input' ? T0 - 95_000 : T0 - (i + 1) * 61_000,
      action:
        a.baseStatus === 'working' || a.baseStatus === 'needs_input'
          ? action
            ? { tool: action[0], detail: action[1], startedAt: now - ((now - T0) % 6000) - 1500 * i }
            : null
          : null,
      lastMessage: a.message,
      lastActivity: a.baseStatus === 'idle' ? now - 24 * 60_000 : now - 4000 * i,
      startedAt: now - a.startedMinAgo * 60_000,
      contextUsed: Math.min(a.window, a.context + (a.baseStatus === 'working' ? grow * 180 : 0)),
      contextWindow: a.window,
      tokens: a.tokens + (a.baseStatus === 'working' ? grow * 900 : 0),
      costUsd: a.cost + (a.baseStatus === 'working' ? grow * 0.0011 : 0),
      subagents: a.subagents,
      activity,
      hooked: true,
      approval:
        a.baseStatus === 'needs_input'
          ? { id: 'demo', tool: 'Bash', detail: 'git push origin main', expiresAt: now + 42_000 }
          : null,
    };
  });

  const hour = new Date(now).getHours();
  const costByHour = Array.from({ length: 24 }, (_, h) =>
    h > hour || h < 8 ? 0 : Number((0.3 + noise(h) * 2.4 + (h === 12 ? -0.3 : 0)).toFixed(2)),
  );
  const totalCost = agents.reduce((s, a) => s + a.costUsd, 0);
  const totalTokens = agents.reduce((s, a) => s + a.tokens, 0);

  const ago = (m: number): number => now - m * 60_000;
  const feed: FeedEvent[] = [
    { at: ago(1.6), agentId: 'demo-release-bot', label: 'release-bot', provider: 'claude', kind: 'needs_input', text: 'Permissão para Bash · git push origin main' },
    { at: ago(4), agentId: 'demo-video', label: 'video-pipeline', provider: 'claude', kind: 'done', text: 'Pronto: o pipeline agora gera 3 variações por roteiro.' },
    { at: ago(9), agentId: 'demo-mobile', label: 'mobile-app', provider: 'codex', kind: 'started', text: 'Nova sessão em mobile-app' },
    { at: ago(17), agentId: 'demo-api', label: 'billing-api', provider: 'claude', kind: 'resumed', text: 'Voltou a trabalhar' },
    { at: ago(26), agentId: 'demo-docs', label: 'docs-site', provider: 'claude', kind: 'done', text: 'Documentação publicada no preview.' },
    { at: ago(41), agentId: 'demo-api', label: 'billing-api', provider: 'claude', kind: 'started', text: 'Nova sessão em billing-api' },
  ];

  return {
    now,
    agents,
    today: {
      date: new Date(now).toISOString().slice(0, 10),
      tokens: totalTokens + 4_100_000,
      costUsd: totalCost + 6.4,
      costByHour,
      byModel: {
        'claude-opus-4-5': { tokens: 6_900_000, costUsd: 15.2 },
        'claude-sonnet-4-5': { tokens: 2_100_000, costUsd: 3.1 },
        'gpt-5-codex': { tokens: 1_300_000, costUsd: 1.31 },
        'claude-haiku-4-5': { tokens: 480_000, costUsd: 0.21 },
      },
    },
    feed,
    budgetUsd: 40,
    hooksSeen: true,
    limits: [
      { provider: 'claude', fiveHour: { usedPct: 62, resetsAt: now + 97 * 60_000 }, weekly: { usedPct: 38, resetsAt: now + 3.2 * 86_400_000 }, updatedAt: now },
      { provider: 'codex', fiveHour: { usedPct: 18, resetsAt: now + 211 * 60_000 }, weekly: { usedPct: 9, resetsAt: now + 5.6 * 86_400_000 }, updatedAt: now },
    ],
    demo: true,
  };
}
