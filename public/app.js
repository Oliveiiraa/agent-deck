// @ts-check
/** @typedef {import('../src/types.ts').DeckState} DeckState */
/** @typedef {import('../src/types.ts').AgentSnapshot} AgentSnapshot */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

const STATUS_LABEL = {
  needs_input: 'Precisa de você',
  working: 'Trabalhando',
  waiting: 'Aguardando instrução',
  idle: 'Ocioso',
};

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyBig = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const clockFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
const hm = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** @param {number} n */
function compact(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.', ',')}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
/** @param {number} n */
function usd(n) {
  return (n >= 1000 ? moneyBig.format(n) : money.format(n)).replace(/^US\$\s?/, '$');
}
/** @param {number} ms */
function dur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}
/** @param {string} tag @param {string} [cls] @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const SVG_NS = 'http://www.w3.org/2000/svg';

// ───────────────────────── clock (server time offset) ─────────────────────────

let skew = 0;
const now = () => Date.now() + skew;

function tickClock() {
  const d = new Date(now());
  $('clock-time').textContent = clockFmt.format(d);
  $('clock-date').textContent = dateFmt.format(d).replace(/\./g, '');
}

// ───────────────────────── agent cards ─────────────────────────

/**
 * @typedef {{
 *   root: HTMLElement, name: HTMLElement, color: HTMLElement, prov: HTMLElement, subs: HTMLElement,
 *   stateLabel: HTMLElement, stateTime: HTMLElement, meta: HTMLElement,
 *   nowTool: HTMLElement, nowDetail: HTMLElement, nowTime: HTMLElement, msg: HTMLElement,
 *   ctxBar: HTMLElement, ctxFill: HTMLElement, ctxPct: HTMLElement, tokens: HTMLElement, cost: HTMLElement,
 *   spark: SVGSVGElement, bars: SVGRectElement[],
 *   approve: HTMLElement, allowBtn: HTMLButtonElement, denyBtn: HTMLButtonElement, approveTime: HTMLElement
 * }} CardRefs
 */

/** @type {Map<string, CardRefs>} */
const cards = new Map();

/** @returns {CardRefs} */
function createCard() {
  const root = el('article', 'card');
  const top = el('div', 'card-top');
  const dot = el('span', 'status-dot');
  const stateLabel = el('span', 'state');
  const stateTime = el('span', 'state-time');
  const subs = el('span', 'subs');
  const prov = el('span', 'prov');
  top.append(dot, stateLabel, stateTime, subs, prov);

  const head = el('header', 'card-head');
  const color = el('span', 'chip-color');
  const name = el('h2', 'name');
  head.append(color, name);

  const meta = el('div', 'meta mono');

  const nowRow = el('div', 'now');
  const nowTool = el('span', 'now-tool');
  const nowDetail = el('span', 'now-detail');
  const nowTime = el('span', 'now-time');
  nowRow.append(nowTool, nowDetail, nowTime);

  const approve = el('div', 'approve');
  const allowBtn = /** @type {HTMLButtonElement} */ (el('button', 'ap-allow', 'Permitir'));
  const denyBtn = /** @type {HTMLButtonElement} */ (el('button', 'ap-deny', 'Negar'));
  allowBtn.type = 'button';
  denyBtn.type = 'button';
  const approveTime = el('span', 'ap-time');
  approve.append(allowBtn, denyBtn, approveTime);
  approve.hidden = true;
  allowBtn.addEventListener('click', () => void decide(approve, allowBtn, 'allow'));
  denyBtn.addEventListener('click', () => void decide(approve, denyBtn, 'deny'));

  const msg = el('p', 'msg');

  const metrics = el('div', 'metrics');
  const mCtx = el('div', 'm m-ctx');
  const ctxRow = el('div', 'ctx-row');
  const ctxBar = el('div', 'ctx-bar');
  const ctxFill = el('i');
  ctxBar.append(ctxFill);
  const ctxPct = el('span', 'ctx-pct');
  ctxRow.append(ctxBar, ctxPct);
  mCtx.append(el('div', 'mk', 'Contexto'), ctxRow);

  const mTok = el('div', 'm');
  const tokens = el('div', 'mv');
  mTok.append(el('div', 'mk', 'Tokens'), tokens);

  const mCost = el('div', 'm');
  const cost = el('div', 'mv');
  mCost.append(el('div', 'mk', 'Custo'), cost);

  const mAct = el('div', 'm');
  const spark = /** @type {SVGSVGElement} */ (document.createElementNS(SVG_NS, 'svg'));
  spark.setAttribute('class', 'spark');
  spark.setAttribute('viewBox', '0 0 120 22');
  spark.setAttribute('preserveAspectRatio', 'none');
  /** @type {SVGRectElement[]} */
  const bars = [];
  for (let i = 0; i < 30; i++) {
    const r = /** @type {SVGRectElement} */ (document.createElementNS(SVG_NS, 'rect'));
    r.setAttribute('x', String(i * 4));
    r.setAttribute('width', '2.6');
    spark.append(r);
    bars.push(r);
  }
  mAct.append(el('div', 'mk', '30 min'), spark);

  metrics.append(mCtx, mTok, mCost, mAct);
  root.append(top, head, meta, nowRow, approve, msg, metrics);
  return {
    root, name, color, prov, subs, stateLabel, stateTime, meta,
    nowTool, nowDetail, nowTime, msg, ctxBar, ctxFill, ctxPct, tokens, cost, spark, bars,
    approve, allowBtn, denyBtn, approveTime,
  };
}

/** @param {CardRefs} c @param {AgentSnapshot} a @param {number} t */
function updateCard(c, a, t) {
  if (c.root.dataset['status'] !== a.status) c.root.dataset['status'] = a.status;
  c.name.textContent = a.label;
  c.color.style.background = a.color ?? 'transparent';
  c.color.style.display = a.color ? '' : 'none';
  c.prov.textContent = a.provider === 'claude' ? 'Claude' : 'Codex';
  c.prov.dataset['p'] = a.provider;
  c.subs.textContent = a.subagents > 0 ? `+${a.subagents} sub` : '';
  c.stateLabel.textContent = STATUS_LABEL[a.status];
  c.stateTime.textContent = dur(t - a.statusSince);

  const meta = [a.label !== a.project ? a.project : null, a.branch, a.model].filter(Boolean);
  c.meta.replaceChildren();
  meta.forEach((m, i) => {
    if (i) c.meta.append(el('span', 'sep', '/'));
    c.meta.append(document.createTextNode(String(m)));
  });

  if (a.status === 'needs_input') {
    c.nowTool.textContent = '';
    c.nowDetail.textContent = a.statusReason ?? (a.action ? `${a.action.tool} · ${a.action.detail}` : 'Responda no terminal');
    c.nowTime.textContent = '';
  } else if (a.action) {
    c.nowTool.textContent = a.action.tool;
    c.nowDetail.textContent = a.action.detail || (a.action.tool === 'Pensando' ? '…' : '');
    c.nowTime.textContent = dur(t - a.action.startedAt);
  } else {
    c.nowTool.textContent = '';
    c.nowDetail.textContent = '';
    c.nowTime.textContent = '';
  }

  if (a.approval && a.status === 'needs_input') {
    if (c.approve.dataset['id'] !== a.approval.id) {
      c.approve.dataset['id'] = a.approval.id;
      resetApprove(c.approve);
    }
    c.approve.hidden = false;
    const left = Math.max(0, Math.round((a.approval.expiresAt - t) / 1000));
    c.approveTime.textContent = left > 0 ? `expira em ${left}s` : 'responda no terminal';
  } else {
    c.approve.hidden = true;
    delete c.approve.dataset['id'];
  }

  c.msg.textContent = a.lastMessage ?? '';

  const pct = a.contextWindow > 0 ? Math.min(100, (a.contextUsed / a.contextWindow) * 100) : 0;
  c.ctxFill.style.width = `${pct}%`;
  c.ctxBar.dataset['level'] = pct >= 85 ? 'hot' : pct >= 65 ? 'warn' : 'ok';
  c.ctxPct.textContent = `${Math.round(pct)}%`;
  c.tokens.textContent = compact(a.tokens);
  c.cost.textContent = usd(a.costUsd);

  const max = Math.max(4, ...a.activity);
  a.activity.forEach((v, i) => {
    const r = c.bars[i];
    if (!r) return;
    const h = v === 0 ? 1.5 : Math.max(3, (v / max) * 22);
    r.setAttribute('y', String(22 - h));
    r.setAttribute('height', String(h));
    r.setAttribute('class', v === 0 ? 'zero' : '');
  });
}

/** @param {HTMLElement} box */
function resetApprove(box) {
  box.classList.remove('busy');
  box.querySelectorAll('button').forEach((b) => {
    b.disabled = false;
    delete b.dataset['armed'];
    b.textContent = b.classList.contains('ap-allow') ? 'Permitir' : 'Negar';
  });
}

/**
 * Two taps: the first arms the button (avoids accidental approvals on a touch screen),
 * the second sends the decision.
 * @param {HTMLElement} box @param {HTMLButtonElement} btn @param {'allow' | 'deny'} decision
 */
async function decide(box, btn, decision) {
  const id = box.dataset['id'];
  if (!id) return;
  if (btn.dataset['armed'] !== '1') {
    resetApprove(box);
    btn.dataset['armed'] = '1';
    btn.textContent = decision === 'allow' ? 'Toque de novo para permitir' : 'Toque de novo para negar';
    setTimeout(() => {
      if (btn.dataset['armed'] === '1' && box.dataset['id'] === id) resetApprove(box);
    }, 4000);
    return;
  }
  box.classList.add('busy');
  box.querySelectorAll('button').forEach((b) => (b.disabled = true));
  btn.textContent = 'Enviando…';
  const res = await fetch(`/api/approvals/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision }),
  }).catch(() => null);
  if (!res || !res.ok) {
    const body = res ? await res.json().catch(() => null) : null;
    btn.textContent = body?.message ?? 'Não deu, tente de novo';
    setTimeout(() => resetApprove(box), 2500);
    return;
  }
  btn.textContent = decision === 'allow' ? 'Permitido' : 'Negado';
}

/** @param {AgentSnapshot[]} agents @param {number} t */
function renderAgents(agents, t) {
  const host = $('agents');
  const seen = new Set();
  agents.forEach((a, idx) => {
    seen.add(a.id);
    let c = cards.get(a.id);
    if (!c) {
      c = createCard();
      cards.set(a.id, c);
    }
    updateCard(c, a, t);
    if (host.children[idx] !== c.root) host.insertBefore(c.root, host.children[idx] ?? null);
  });
  for (const [id, c] of cards) {
    if (!seen.has(id)) {
      c.root.remove();
      cards.delete(id);
    }
  }
  $('empty').hidden = agents.length > 0;
}

// ───────────────────────── header, alert, rail ─────────────────────────

/** @param {DeckState} s @param {number} t */
function renderSummary(s, t) {
  const need = s.agents.filter((a) => a.status === 'needs_input');
  const work = s.agents.filter((a) => a.status === 'working');
  const active = s.agents.filter((a) => a.status !== 'idle');
  $('s-active').textContent = String(active.length);
  $('s-need').textContent = String(need.length);
  $('s-work').textContent = String(work.length);
  $('s-need').parentElement?.classList.toggle('on', need.length > 0);
  $('s-work').parentElement?.classList.toggle('on', work.length > 0);
  $('s-cost').textContent = usd(s.today.costUsd);
  $('demo-tag').hidden = !s.demo;
  document.title = need.length ? `(${need.length}) Agent Deck` : 'Agent Deck';

  const alert = $('alert');
  const first = need[0];
  if (first) {
    const more = need.length > 1 ? ` e mais ${need.length - 1}` : '';
    const text = $('alert-text');
    text.replaceChildren(el('b', '', first.label), document.createTextNode(` precisa de você${more} · ${first.statusReason ?? 'responda no terminal'}`));
    $('alert-time').textContent = dur(t - first.statusSince);
    alert.hidden = false;
  } else {
    alert.hidden = true;
  }
}

/** @param {DeckState} s */
function renderToday(s) {
  $('t-cost').textContent = usd(s.today.costUsd);
  $('t-tokens').textContent = compact(s.today.tokens);

  const budget = $('budget');
  if (s.budgetUsd) {
    const pct = Math.min(100, (s.today.costUsd / s.budgetUsd) * 100);
    budget.hidden = false;
    $('budget-v').textContent = `${Math.round(pct)}% de ${usd(s.budgetUsd)}`;
    $('budget-fill').style.width = `${pct}%`;
    const bar = /** @type {HTMLElement} */ ($('budget-fill').parentElement);
    bar.classList.toggle('warn', pct >= 75 && pct < 95);
    bar.classList.toggle('hot', pct >= 95);
  } else {
    budget.hidden = true;
  }

  const svg = $('hours');
  const cur = new Date(s.now).getHours();
  const max = Math.max(0.01, ...s.today.costByHour);
  svg.replaceChildren();
  s.today.costByHour.forEach((v, h) => {
    const r = document.createElementNS(SVG_NS, 'rect');
    const height = v > 0 ? Math.max(2, (v / max) * 70) : 1;
    r.setAttribute('x', String(h * 12 + 1));
    r.setAttribute('width', '9');
    r.setAttribute('y', String(72 - height));
    r.setAttribute('height', String(height));
    r.setAttribute('rx', '1.5');
    if (h === cur) r.setAttribute('class', 'cur');
    else if (h < cur && v > 0) r.setAttribute('class', 'past');
    svg.append(r);
  });

  const list = $('models');
  const entries = Object.entries(s.today.byModel).sort((a, b) => b[1].costUsd - a[1].costUsd).slice(0, 4);
  list.replaceChildren();
  if (!entries.length) {
    list.append(el('li', 'empty-row', 'Sem uso hoje'));
  }
  const top = entries[0]?.[1].costUsd || 1;
  for (const [model, v] of entries) {
    const li = el('li');
    const bar = el('div', 'mb');
    const fill = el('i');
    fill.style.width = `${(v.costUsd / top) * 100}%`;
    bar.append(fill);
    li.append(el('span', 'mn', model.replace(/^claude-/, '')), el('span', 'mc', usd(v.costUsd)), bar);
    list.append(li);
  }
}

/** @param {number} ms */
function until(ms) {
  if (ms <= 0) return 'agora';
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, '0')}`;
  return `${Math.round(h / 24)} dias`;
}

/** @param {DeckState} s */
function renderLimits(s) {
  const panel = $('limits-panel');
  const box = $('limits');
  const limits = s.limits ?? [];
  panel.hidden = limits.length === 0;
  box.replaceChildren();
  for (const l of limits) {
    const prov = el('div', 'limit-prov');
    const name = el('div', 'limit-name', l.provider === 'claude' ? 'Claude' : 'Codex');
    name.dataset['p'] = l.provider;
    prov.append(name);
    for (const [key, w] of /** @type {const} */ ([['5 horas', l.fiveHour], ['Semana', l.weekly]])) {
      if (!w) continue;
      const pct = Math.max(0, Math.min(100, w.usedPct));
      const row = el('div', 'limit-row');
      const bar = el('div', 'limit-bar');
      const fill = el('i');
      fill.style.width = `${pct}%`;
      bar.dataset['level'] = pct >= 90 ? 'hot' : pct >= 70 ? 'warn' : 'ok';
      bar.append(fill);
      const lv = el('span', 'lv', `${Math.round(w.usedPct)}%`);
      if (w.resetsAt) {
        const small = el('small', '', `↻ ${until(w.resetsAt - s.now)}`);
        small.title = 'renova em';
        lv.append(small);
      }
      row.append(el('span', 'lk', key), bar, lv);
      prov.append(row);
    }
    box.append(prov);
  }
}

/** @param {DeckState} s */
function renderFeed(s) {
  const list = $('feed');
  list.replaceChildren();
  if (!s.feed.length) {
    list.append(el('li', 'none', 'Os eventos aparecem aqui conforme os agentes trabalham.'));
    return;
  }
  for (const e of s.feed.slice(0, 20)) {
    const li = el('li');
    const dot = el('span', 'fd');
    dot.dataset['k'] = e.kind;
    const x = el('div', 'fx');
    const body = el('span');
    body.append(el('b', '', e.label), document.createTextNode(e.text));
    x.append(body);
    li.append(el('span', 'ft', hm.format(new Date(e.at))), dot, x);
    list.append(li);
  }
}

/** @param {DeckState} s */
function renderFoot(s) {
  const note = $('foot-note');
  if (!s.demo && !s.hooksSeen && s.agents.length) {
    note.textContent = 'Hooks não detectados: pedidos de permissão podem não aparecer. Rode npm run hooks:install no Mac.';
    note.classList.add('warn');
  } else {
    note.textContent = 'Custos estimados pelo preço de API';
    note.classList.remove('warn');
  }
}

// ───────────────────────── sound ─────────────────────────

let soundOn = localStorage.getItem('agentdeck.sound') === '1';
/** @type {AudioContext | null} */
let audio = null;
let lastNeedIds = new Set();

function chime() {
  if (!soundOn) return;
  audio ??= new AudioContext();
  const t0 = audio.currentTime;
  [880, 1320].forEach((f, i) => {
    if (!audio) return;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t0 + i * 0.16);
    g.gain.linearRampToValueAtTime(0.18, t0 + i * 0.16 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.16 + 0.5);
    o.connect(g).connect(audio.destination);
    o.start(t0 + i * 0.16);
    o.stop(t0 + i * 0.16 + 0.55);
  });
}

function syncSoundBtn() {
  const b = $('btn-sound');
  b.textContent = soundOn ? 'Som: ligado' : 'Som: desligado';
  b.classList.toggle('on', soundOn);
}
$('btn-sound').addEventListener('click', () => {
  soundOn = !soundOn;
  localStorage.setItem('agentdeck.sound', soundOn ? '1' : '0');
  if (soundOn) {
    audio ??= new AudioContext();
    void audio.resume();
    chime();
  }
  syncSoundBtn();
});
syncSoundBtn();

/** @param {DeckState} s */
function maybeChime(s) {
  const ids = new Set(s.agents.filter((a) => a.status === 'needs_input').map((a) => a.id));
  for (const id of ids) {
    if (!lastNeedIds.has(id)) {
      chime();
      break;
    }
  }
  lastNeedIds = ids;
}

// ───────────────────────── wake lock ─────────────────────────

/** @type {any} */
let wakeLock = null;
let wantWake = localStorage.getItem('agentdeck.wake') === '1';

async function requestWake() {
  try {
    // @ts-ignore – Screen Wake Lock API (Safari 16.4+)
    wakeLock = await navigator.wakeLock?.request('screen');
    wakeLock?.addEventListener('release', () => syncWakeBtn());
  } catch {
    wakeLock = null;
  }
  syncWakeBtn();
}
function syncWakeBtn() {
  const b = $('btn-wake');
  const active = Boolean(wakeLock && !wakeLock.released);
  b.textContent = active ? 'Tela sempre ligada' : 'Manter tela ligada';
  b.classList.toggle('on', active);
}
$('btn-wake').addEventListener('click', async () => {
  if (wakeLock && !wakeLock.released) {
    await wakeLock.release();
    wakeLock = null;
    wantWake = false;
  } else {
    wantWake = true;
    await requestWake();
  }
  localStorage.setItem('agentdeck.wake', wantWake ? '1' : '0');
  syncWakeBtn();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wantWake) void requestWake();
});
if (wantWake) void requestWake();

// ───────────────────────── conectar aparelho ─────────────────────────
/** @typedef {import('../src/types.ts').ConnectInfo} ConnectInfo */

/** navigator.clipboard only exists on https/localhost; the iPad opens us over http, so fall back. */
async function copyText(/** @type {string} */ text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.append(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/** @param {string} text */
function copyButton(text) {
  const b = el('button', 'copy-btn', 'Copiar');
  b.type = 'button';
  b.addEventListener('click', async () => {
    const ok = await copyText(text);
    b.textContent = ok ? 'Copiado' : 'Selecione e copie';
    b.classList.toggle('done', ok);
    setTimeout(() => {
      b.textContent = 'Copiar';
      b.classList.remove('done');
    }, 1600);
  });
  return b;
}

/** @param {string} text */
function renderQr(text) {
  const box = $('qr');
  box.replaceChildren();
  // @ts-ignore – global from /vendor/qrcode.js
  const make = window.qrcode;
  if (typeof make !== 'function') return;
  const qr = make(0, 'M');
  qr.addData(text);
  qr.make();
  box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

async function openConnect() {
  const dialog = /** @type {HTMLDialogElement} */ ($('connect'));
  /** @type {ConnectInfo} */
  let info;
  try {
    const res = await fetch('/api/connect', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    info = await res.json();
  } catch {
    $('connect-links').replaceChildren(el('li', '', 'Não deu para carregar os dados de conexão. O servidor está rodando?'));
    dialog.showModal();
    return;
  }

  const suffix = info.port === 80 ? '' : `:${info.port}`;
  const query = info.token ? `?t=${encodeURIComponent(info.token)}` : '';
  const url = (/** @type {string} */ host) => `http://${host}${suffix}/${query}`;

  /** @type {{ label: string, host: string, badge?: { text: string, ok: boolean }, primary?: boolean }[]} */
  const entries = [];
  if (info.mdns.enabled) {
    entries.push({
      label: 'Endereço na rede',
      host: `${info.name}.local`,
      badge: info.mdns.active ? { text: 'Publicado', ok: true } : { text: 'Indisponível', ok: false },
      primary: info.mdns.active,
    });
  }
  info.lanIps.forEach((ip, i) => {
    entries.push({ label: info.lanIps.length > 1 ? `Pelo IP (${i + 1})` : 'Pelo IP', host: ip });
  });
  entries.push({ label: 'Neste computador', host: 'localhost' });
  const primary = entries.find((e) => e.primary) ?? entries.find((e) => e.host !== 'localhost') ?? entries[0];
  if (primary) primary.primary = true;

  const list = $('connect-links');
  list.replaceChildren();
  for (const e of entries) {
    const li = el('li', e.primary ? 'primary' : '');
    const top = el('div', 'link-top');
    top.append(el('span', 'label', e.label));
    if (e.badge) top.append(el('span', `badge ${e.badge.ok ? 'ok' : 'off'}`, e.badge.text));
    const row = el('div', 'link-row');
    const link = url(e.host);
    row.append(el('code', '', link), copyButton(link));
    li.append(top, row);
    list.append(li);
  }

  const qrTarget = primary ? url(primary.host) : location.href;
  renderQr(qrTarget);

  const shortHost = info.mdns.active ? `${info.name}.local` : (info.lanIps[0] ?? 'localhost');
  const hint = $('connect-short');
  hint.replaceChildren(
    document.createTextNode('Depois do primeiro acesso o aparelho guarda o token, e o link curto já basta: '),
    el('code', '', `http://${shortHost}${suffix}`),
  );

  const cmds = [
    ['agent-deck', 'mostra estes links'],
    ['agent-deck status', 'se está rodando'],
    ['agent-deck rename <nome>', 'troca o nome .local'],
    ['agent-deck uninstall', 'remove tudo'],
  ];
  const ul = $('connect-cmds');
  ul.replaceChildren();
  for (const [cmd, desc] of cmds) {
    const li = el('li');
    li.append(el('code', '', String(cmd)), el('span', '', String(desc)), copyButton(String(cmd)));
    ul.append(li);
  }

  const nrow = $('connect-notify');
  nrow.replaceChildren(el('span', 'label', 'Avisos no celular'));
  const ntext = el('span', 'grow');
  if (info.notify.length) {
    ntext.append(el('span', 'ok-text', info.notify.join(', ')), document.createTextNode(' · avisa quando um agente precisa de você'));
    const tbtn = el('button', 'copy-btn', 'Enviar teste');
    tbtn.type = 'button';
    tbtn.addEventListener('click', async () => {
      tbtn.textContent = 'Enviando…';
      const r = await fetch('/api/notify/test', { method: 'POST' }).then((x) => x.json()).catch(() => ({ ok: false }));
      tbtn.textContent = r.ok ? 'Enviado' : 'Falhou';
      tbtn.classList.toggle('done', !!r.ok);
      setTimeout(() => { tbtn.textContent = 'Enviar teste'; tbtn.classList.remove('done'); }, 2500);
    });
    nrow.append(ntext, tbtn);
  } else {
    ntext.append(document.createTextNode('Desligados. No computador, rode '), el('code', '', 'agent-deck notify ntfy'));
    nrow.append(ntext, copyButton('agent-deck notify ntfy'));
  }

  $('connect-meta').textContent = [
    `Agent Deck v${info.version}`,
    info.demo ? 'modo demo (links de exemplo)' : info.mode ? `modo ${info.mode}` : null,
    `porta ${info.port}`,
  ]
    .filter(Boolean)
    .join(' · ');

  dialog.showModal();
}

$('btn-connect').addEventListener('click', () => void openConnect());
$('connect-close').addEventListener('click', () => /** @type {HTMLDialogElement} */ ($('connect')).close());
$('connect').addEventListener('click', (ev) => {
  // Click on the backdrop (outside the sheet's box) closes it.
  const d = /** @type {HTMLDialogElement} */ ($('connect'));
  if (ev.target !== d) return;
  const r = d.getBoundingClientRect();
  const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
  if (!inside) d.close();
});

// ───────────────────────── atualização ─────────────────────────
/** @typedef {import('../src/types.ts').UpdateInfo} UpdateInfo */

/** Version the page was loaded with; when the server comes back newer, reload to get the new UI. */
/** @type {string | null} */
let loadedVersion = null;
/** @type {UpdateInfo | null} */
let updateInfo = null;

function renderUpdate(/** @type {DeckState} */ s) {
  const info = s.app.update;
  updateInfo = info;
  loadedVersion ??= s.app.version;
  if (s.app.version !== loadedVersion) {
    setTimeout(() => location.reload(), 800);
    return;
  }
  const btn = $('btn-update');
  const recent = info.statusAt !== null && Date.now() - info.statusAt < 10 * 60_000;
  let state = '';
  if (info.status === 'running' || info.status === 'requested') state = 'running';
  else if (info.status === 'failed' && recent) state = 'failed';
  else if (info.available) state = 'available';
  else if (info.status === 'done' && recent) state = 'done';

  btn.hidden = state === '';
  btn.dataset['state'] = state;
  btn.textContent =
    state === 'running' ? 'Atualizando…'
    : state === 'failed' ? 'Falha ao atualizar'
    : state === 'done' ? `Atualizado · v${s.app.version}`
    : `Atualizar para v${info.latest}`;
}

function openUpdate() {
  const info = updateInfo;
  if (!info) return;
  const dialog = /** @type {HTMLDialogElement} */ ($('update'));
  const go = /** @type {HTMLButtonElement} */ ($('update-go'));
  const msg = $('update-msg');
  const cmd = $('update-cmd');
  const changes = /** @type {HTMLAnchorElement} */ ($('update-changes'));
  changes.href = info.changesUrl;
  msg.classList.remove('err');

  if (info.status === 'failed') {
    $('update-title').textContent = 'A atualização falhou';
    $('update-sub').textContent = info.latest ? `Versão nova: v${info.latest}` : '';
    msg.textContent = info.message ?? 'Veja ~/.agent-deck/update.log no computador.';
    msg.classList.add('err');
  } else if (info.status === 'running' || info.status === 'requested') {
    $('update-title').textContent = 'Atualizando…';
    $('update-sub').textContent = info.latest ? `Instalando a v${info.latest}` : '';
    msg.textContent = 'O painel reinicia sozinho e volta em seguida. No Docker, a imagem é reconstruída, o que leva um ou dois minutos.';
  } else {
    $('update-title').textContent = 'Nova versão disponível';
    $('update-sub').textContent = `Você está na v${info.current}. A v${info.latest} já saiu.`;
    msg.textContent = info.canAuto
      ? 'A atualização roda no computador (também no modo Docker). O painel fica fora do ar por alguns segundos e volta sozinho na versão nova.'
      : 'Esta instalação não tem o atualizador do painel. Rode no terminal do computador:';
  }

  const busy = info.status === 'running' || info.status === 'requested';
  go.hidden = !info.canAuto || busy || (!info.available && info.status !== 'failed');
  go.disabled = false;
  go.textContent = info.status === 'failed' ? 'Tentar de novo' : 'Atualizar agora';
  cmd.hidden = info.canAuto && info.status !== 'failed';
  cmd.replaceChildren(el('code', '', 'agent-deck update'), copyButton('agent-deck update'));
  dialog.showModal();
}

$('btn-update').addEventListener('click', openUpdate);
$('update-close').addEventListener('click', () => /** @type {HTMLDialogElement} */ ($('update')).close());
$('update-go').addEventListener('click', async () => {
  const go = /** @type {HTMLButtonElement} */ ($('update-go'));
  go.disabled = true;
  go.textContent = 'Pedindo…';
  try {
    const res = await fetch('/api/update', { method: 'POST' });
    const body = await res.json().catch(() => ({ ok: false, message: 'Resposta inválida' }));
    if (!res.ok || !body.ok) throw new Error(body.message);
    $('update-title').textContent = 'Atualizando…';
    $('update-msg').textContent = 'Pedido enviado. O painel reinicia sozinho e volta em seguida na versão nova.';
    go.hidden = true;
  } catch (err) {
    const m = $('update-msg');
    m.textContent = err instanceof Error && err.message ? err.message : 'Não deu para pedir a atualização.';
    m.classList.add('err');
    $('update-cmd').hidden = false;
    go.disabled = false;
    go.textContent = 'Tentar de novo';
  }
});

// ───────────────────────── data ─────────────────────────

/** @type {DeckState | null} */
let state = null;
let lastMsgAt = 0;

function render() {
  if (!state) return;
  const t = now();
  renderSummary(state, t);
  renderAgents(state.agents, t);
}

function onState(/** @type {DeckState} */ s) {
  skew = s.now - Date.now();
  state = s;
  lastMsgAt = Date.now();
  maybeChime(s);
  render();
  renderToday(s);
  renderLimits(s);
  renderFeed(s);
  renderFoot(s);
  renderUpdate(s);
}

function connect() {
  const conn = $('conn');
  const es = new EventSource('/events');
  es.onmessage = (ev) => {
    conn.className = 'conn ok';
    onState(JSON.parse(ev.data));
  };
  es.onopen = () => {
    conn.className = 'conn ok';
  };
  es.onerror = () => {
    conn.className = 'conn bad';
    const updating = updateInfo && (updateInfo.status === 'running' || updateInfo.status === 'requested');
    $('conn-text').textContent = updating
      ? 'Atualizando… o painel volta sozinho em instantes'
      : 'Sem conexão com o Mac, tentando de novo…';
  };
}

setInterval(() => {
  tickClock();
  render();
  if ($('conn').classList.contains('ok') && lastMsgAt) {
    const ago = Math.round((Date.now() - lastMsgAt) / 1000);
    $('conn-text').textContent = ago <= 2 ? 'Ao vivo' : `Atualizado há ${ago}s`;
  }
}, 1000);

tickClock();
connect();
