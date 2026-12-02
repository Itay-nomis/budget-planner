'use strict';

/* ---------- Constants ---------- */

const STORE_KEY = 'budget-planner:v1';

const PALETTE = ['#4F8EF7', '#34C759', '#FF9F0A', '#FF453A', '#AF52DE', '#5E5CE6',
  '#FF375F', '#30B0C7', '#A2845E', '#64D2FF', '#FFD60A', '#8E8E93'];

const EMOJIS = ['🏠', '🛒', '🚗', '⚡', '🍽️', '❤️', '🎬', '🛍️', '💰', '📦', '✈️', '🎁', '🎓', '🐾',
  '👕', '📱', '🌐', '🏋️', '💊', '👶', '🎮', '📚', '🔧', '💳', '☕', '⛽', '🏦', '🧾'];

const CURRENCIES = ['ILS', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF'];

const DEFAULT_CATEGORIES = [
  ['דיור', '🏠', '#4F8EF7', 5000],
  ['סופר', '🛒', '#34C759', 2000],
  ['תחבורה', '🚗', '#FF9F0A', 800],
  ['חשבונות', '⚡', '#FFD60A', 700],
  ['מסעדות', '🍽️', '#FF375F', 600],
  ['בריאות', '❤️', '#FF453A', 300],
  ['בילויים', '🎬', '#AF52DE', 500],
  ['קניות', '🛍️', '#5E5CE6', 500],
  ['חיסכון', '💰', '#30B0C7', 1500],
  ['אחר', '📦', '#8E8E93', 300]
];

const ICON = {
  chevRight: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevLeft: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

/* ---------- Helpers ---------- */

const $ = (sel) => document.querySelector(sel);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#8E8E93');
const sum = (list) => list.reduce((t, e) => t + e.amount, 0);
const parseAmount = (v) => {
  const n = parseFloat(String(v).replace(/[^\d.,-]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const todayStr = () => { const d = new Date(); return `${monthKey(d)}-${pad(d.getDate())}`; };
const shiftMonth = (key, n) => { const [y, m] = key.split('-').map(Number); return monthKey(new Date(y, m - 1 + n, 1)); };
/* A "budget month" can start on any day (e.g. the 10th, when the salary arrives).
   It is named after the calendar month it starts in: with start day 10, "December" = 10.12 – 9.1. */
const startDay = () => Math.min(Math.max(parseInt(state.monthStartDay, 10) || 1, 1), 28);
const periodOf = (dateStr) => {
  const key = dateStr.slice(0, 7);
  return Number(dateStr.slice(8, 10)) >= startDay() ? key : shiftMonth(key, -1);
};
const currentPeriod = () => periodOf(todayStr());
function periodRange(key) {
  const sd = startDay();
  if (sd === 1) return '';
  const [y, m] = key.split('-').map(Number);
  const fmt = (d) => d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' });
  return `מ-${fmt(new Date(y, m - 1, sd))} עד ${fmt(new Date(y, m, sd - 1))}`;
}
const monthTitle = (key) => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' }); };
const dayTitle = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }); };

const formatters = {};
function money(value, signed = false) {
  const key = state.currency + (signed ? ':s' : '');
  if (!formatters[key]) {
    formatters[key] = new Intl.NumberFormat('he-IL', {
      style: 'currency', currency: state.currency,
      minimumFractionDigits: 0, maximumFractionDigits: 2,
      signDisplay: signed ? 'exceptZero' : 'auto'
    });
  }
  return formatters[key].format(value);
}

function currencySymbol() {
  const part = new Intl.NumberFormat('he-IL', { style: 'currency', currency: state.currency })
    .formatToParts(0).find((p) => p.type === 'currency');
  return part ? part.value : state.currency;
}

/* ---------- State ---------- */

function defaultState() {
  return {
    version: 1,
    currency: 'ILS',
    plannedIncome: 0,
    monthStartDay: 1,
    categories: DEFAULT_CATEGORIES.map(([name, icon, color, limit]) => ({ id: uid(), name, icon, color, limit })),
    entries: [],
    recurring: []
  };
}

function isValidState(s) {
  return s && Array.isArray(s.categories) && Array.isArray(s.entries);
}

function loadState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE_KEY));
    if (isValidState(parsed)) return { recurring: [], ...parsed };
  } catch (_) { /* fall through */ }
  return defaultState();
}

let state = loadState();

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (_) {
    toast('השמירה נכשלה');
  }
  scheduleSync();
}

/* ---------- Cloud sync (private GitHub repo) ---------- */

const SYNC_KEY = 'budget-planner:sync';
const SYNC_FILE = 'data.json';
const LIST_FIELDS = ['categories', 'entries', 'recurring'];
const SCALAR_FIELDS = ['currency', 'plannedIncome', 'monthStartDay'];

let sync = (() => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch (_) { return {}; } })();
const saveSync = () => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(sync)); } catch (_) { /* ignore */ } };
const syncEnabled = () => Boolean(sync.token && sync.repo);

function defaultSyncRepo() {
  const host = location.hostname;
  return host.endsWith('.github.io') ? `${host.split('.')[0]}/budget-data` : '';
}

/** JSON with sorted object keys, so equal data always compares equal. */
const stable = (v) => JSON.stringify(v, (_k, val) =>
  val && typeof val === 'object' && !Array.isArray(val)
    ? Object.keys(val).sort().reduce((o, k) => { o[k] = val[k]; return o; }, {})
    : val);

const b64encode = (str) => {
  let bin = '';
  new TextEncoder().encode(str).forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
};
const b64decode = (b64) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

/** Three-way merge of a list of {id} items against the last synced base. */
function mergeList(base = [], local = [], remote = []) {
  const B = new Map(base.map((x) => [x.id, x]));
  const L = new Map(local.map((x) => [x.id, x]));
  const R = new Map(remote.map((x) => [x.id, x]));
  const merged = new Map();
  for (const id of new Set([...L.keys(), ...R.keys()])) {
    const b = B.get(id); const l = L.get(id); const r = R.get(id);
    if (b) {
      if (!l || !r) continue; // deleted on one side
      merged.set(id, stable(l) !== stable(b) ? l : r);
    } else {
      merged.set(id, l || r); // added on one side
    }
  }
  const ids = (x) => x.map((i) => i.id).join(',');
  const orderFrom = ids(local) !== ids(base) ? local : remote;
  const out = [];
  for (const item of [...orderFrom, ...local, ...remote]) {
    if (merged.has(item.id)) { out.push(merged.get(item.id)); merged.delete(item.id); }
  }
  return out;
}

function mergeStates(base, local, remote) {
  base = base || {};
  const result = { ...remote, ...local, version: 1 };
  for (const f of LIST_FIELDS) result[f] = mergeList(base[f] || [], local[f] || [], remote[f] || []);
  for (const f of SCALAR_FIELDS) {
    result[f] = stable(local[f]) !== stable(base[f]) ? local[f] : remote[f];
  }
  return result;
}

async function ghContents(options = {}) {
  return fetch(`https://api.github.com/repos/${sync.repo}/contents/${SYNC_FILE}`, {
    ...options,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${sync.token}`,
      Accept: 'application/vnd.github+json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {})
    }
  });
}

/** After a 404 on write: is the repo invisible to this token? */
async function repoProblem() {
  try {
    const res = await fetch(`https://api.github.com/repos/${sync.repo}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${sync.token}`, Accept: 'application/vnd.github+json' }
    });
    return res.status === 404 ? 'norepo' : res.status === 401 ? 'auth' : 'write';
  } catch (_) {
    return 'norepo';
  }
}

/** Finds a GitHub token inside any pasted text (ignores spaces, line breaks, quotes). */
function extractToken(text) {
  const m = String(text || '').replace(/\s/g, '').match(/(github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,})/);
  return m ? m[1] : '';
}

let syncTimer = null;
let syncing = false;
let syncAgain = false;

function scheduleSync() {
  if (!syncEnabled()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 1500);
}

async function syncNow() {
  if (!syncEnabled()) return false;
  if (syncing) { syncAgain = true; return false; }
  syncing = true;
  clearTimeout(syncTimer);
  updateSyncStatus('מסנכרן…');
  let ok = false;
  try {
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const res = await ghContents();
      let remote = null;
      let sha;
      if (res.status === 200) {
        const body = await res.json();
        sha = body.sha;
        remote = JSON.parse(b64decode(body.content));
        if (!isValidState(remote)) throw new Error('invalid');
      } else if (res.status !== 404) {
        throw new Error(res.status === 401 ? 'auth' : `http ${res.status}`);
      }

      const base = sync.base ? JSON.parse(sync.base) : null;
      const merged = remote ? mergeStates(base, state, remote) : state;

      if (!remote || stable(merged) !== stable(remote)) {
        const put = await ghContents({
          method: 'PUT',
          body: JSON.stringify({
            message: 'Sync from app',
            content: b64encode(JSON.stringify(merged, null, 1) + '\n'),
            ...(sha ? { sha } : {})
          })
        });
        if (put.status === 409 || put.status === 422) continue; // changed meanwhile, retry
        if (put.status === 401) throw new Error('auth');
        if (put.status === 403) throw new Error('write');
        if (put.status === 404) throw new Error(await repoProblem());
        if (!put.ok) throw new Error(`http ${put.status}`);
      }

      const localChanged = stable(merged) !== stable(state);
      const startDayChanged = (merged.monthStartDay || 1) !== (state.monthStartDay || 1);
      state = merged;
      if (startDayChanged) ui.month = currentPeriod();
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) { /* ignore */ }
      sync.base = JSON.stringify(merged);
      sync.lastSync = Date.now();
      sync.error = null;
      saveSync();
      ok = true;
      if (localChanged) renderAll();
    }
    if (!ok) throw new Error('conflict');
  } catch (err) {
    const messages = {
      auth: 'הטוקן לא תקין או שפג תוקפו. ודא שהעתקת את כולו (מתחיל ב-github_pat_).',
      write: 'לטוקן אין הרשאת כתיבה. ב-Permissions צריך Contents: Read and write.',
      norepo: `הטוקן לא רואה את הריפו ${sync.repo}. ודא שבחרת אותו ב-Repository access של הטוקן ושהשם נכון.`,
      invalid: 'קובץ הנתונים בריפו לא תקין.'
    };
    sync.error = messages[err.message]
      || (err instanceof TypeError ? 'אין חיבור לאינטרנט. אנסה שוב אחר כך.' : `שגיאה מ-GitHub (${err.message}).`);
    saveSync();
  } finally {
    syncing = false;
    updateSyncStatus();
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
  return ok;
}

function syncStatusText() {
  if (sync.error) return `⚠️ ${sync.error}`;
  if (!sync.lastSync) return 'עדיין לא סונכרן';
  const t = new Date(sync.lastSync);
  const sameDay = t.toDateString() === new Date().toDateString();
  return `✓ סונכרן ${sameDay ? 'היום' : t.toLocaleDateString('he-IL')} ב-${t.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`;
}

function updateSyncStatus(text) {
  const el = document.getElementById('sync-status');
  if (el) el.textContent = text || syncStatusText();
}

const ui = { tab: 'overview', month: currentPeriod(), search: '' };
let sheet = null; // state of the open bottom sheet

const catById = (id) => state.categories.find((c) => c.id === id);

function monthEntries(key = ui.month) {
  return state.entries
    .filter((e) => periodOf(e.date) === key)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
}

function monthStats(key) {
  const entries = monthEntries(key);
  const expenses = entries.filter((e) => !e.income);
  const actualIncome = sum(entries.filter((e) => e.income));
  const plannedIncomeUsed = actualIncome === 0;
  const income = plannedIncomeUsed ? state.plannedIncome : actualIncome;
  const spent = sum(expenses);
  const budgeted = state.categories.reduce((t, c) => t + c.limit, 0);
  const byCat = {};
  for (const e of expenses) {
    const k = catById(e.catId) ? e.catId : 'none';
    byCat[k] = (byCat[k] || 0) + e.amount;
  }
  return { entries, expenses, income, plannedIncomeUsed, spent, budgeted, left: income - spent, byCat };
}

const recById = (id) => state.recurring.find((r) => r.id === id);

function dateInMonth(month, day) {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  return `${month}-${pad(Math.min(day, daysInMonth))}`;
}

/** Adds each recurring item once per month, from its start month up to the current month. */
function applyRecurring() {
  const current = startDay() > 1 ? shiftMonth(currentPeriod(), 1) : monthKey(new Date());
  let changed = false;
  for (const r of state.recurring) {
    r.generated = r.generated || [];
    for (let m = r.start; m <= current; m = shiftMonth(m, 1)) {
      if (r.generated.includes(m)) continue;
      state.entries.push({
        id: `${r.id}-${m}`, created: Date.now(), recurringId: r.id,
        amount: r.amount, date: dateInMonth(m, r.day), note: r.note,
        income: r.income, catId: r.income ? null : r.catId
      });
      r.generated.push(m);
      changed = true;
    }
  }
  if (changed) save();
}

/* ---------- Shared pieces ---------- */

const catIcon = (icon, color, cls = '') =>
  `<span class="cat-icon ${cls}" style="background:${safeColor(color)}">${esc(icon)}</span>`;

function monthSwitcher() {
  const isCurrent = ui.month === currentPeriod();
  const range = periodRange(ui.month);
  return `
    <div class="month-switcher">
      <button class="circle" data-action="prev-month" aria-label="חודש קודם">${ICON.chevRight}</button>
      <div class="month-title">
        <strong>${monthTitle(ui.month)}</strong>
        ${range ? `<span class="muted xsmall" dir="rtl">${range}</span>` : ''}
        ${isCurrent ? '' : '<button class="link" data-action="this-month">חזרה לחודש הנוכחי</button>'}
      </div>
      <button class="circle" data-action="next-month" aria-label="חודש הבא">${ICON.chevLeft}</button>
    </div>`;
}

function entryRow(e) {
  const c = catById(e.catId);
  const icon = e.income ? '💵' : (c ? c.icon : '❔');
  const color = e.income ? '#34C759' : (c ? c.color : '#8E8E93');
  const subtitle = e.income ? 'הכנסה' : (c ? c.name : 'ללא קטגוריה');
  const title = e.note || subtitle;
  return `
    <button class="entry-row" data-action="edit-entry" data-id="${esc(e.id)}">
      ${catIcon(icon, color)}
      <div class="grow">
        <div class="ellipsis">${esc(title)}</div>
        <div class="muted xsmall">${esc(subtitle)}</div>
      </div>
      <div class="amount num ${e.income ? 'pos' : ''}">${money(e.income ? e.amount : -e.amount, true)}</div>
    </button>`;
}

function categoryProgress(c, spent) {
  const ratio = c.limit > 0 ? spent / c.limit : (spent > 0 ? 1 : 0);
  const color = ratio > 1 ? 'var(--red)' : ratio > 0.85 ? 'var(--orange)' : 'var(--accent)';
  const remaining = c.limit - spent;
  return `
    <button class="cat-row tappable" data-action="open-cat" data-id="${esc(c.id)}">
      ${catIcon(c.icon, c.color)}
      <div class="grow">
        <div class="row-between">
          <strong class="small ellipsis">${esc(c.name)}</strong>
          <span class="muted xsmall num">${money(Math.round(spent))} מתוך ${money(c.limit)}</span>
        </div>
        <div class="bar thin"><span style="width:${Math.min(ratio, 1) * 100}%;background:${color}"></span></div>
        ${c.limit > 0 ? `<div class="xsmall ${remaining < 0 ? 'neg' : 'muted'}">${remaining >= 0 ? `נשארו ${money(Math.round(remaining))}` : `⚠️ חריגה של ${money(Math.round(-remaining))}`}</div>` : ''}
      </div>
      <span class="chev" aria-hidden="true">‹</span>
    </button>`;
}

/* ---------- Insights ---------- */

const DAY = 86400000;

function periodBounds(key) {
  const [y, m] = key.split('-').map(Number);
  const sd = startDay();
  return { start: new Date(y, m - 1, sd), end: new Date(y, m, sd) };
}

/** Days left, daily allowance and an end-of-month forecast for the current budget month. */
function pace(s) {
  if (ui.month !== currentPeriod()) return null;
  const { start, end } = periodBounds(ui.month);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const total = Math.round((end - start) / DAY);
  const elapsed = Math.round((today - start) / DAY) + 1;
  const daysLeft = Math.max(total - elapsed + 1, 1);
  const fixed = sum(s.expenses.filter((e) => e.recurringId));
  const variable = sum(s.expenses.filter((e) => !e.recurringId));
  const forecast = elapsed >= 5 ? s.income - (fixed + (variable / elapsed) * total) : null;
  return { daysLeft, perDay: s.left / daysLeft, forecast };
}

/** The last `count` budget months up to the current one, starting where data starts. */
function recentPeriods(count = 6) {
  const first = state.entries.reduce((min, e) => {
    const p = periodOf(e.date);
    return !min || p < min ? p : min;
  }, null);
  const out = [];
  for (let k = currentPeriod(), i = 0; i < count; i++, k = shiftMonth(k, -1)) {
    if (first && k < first) break;
    out.unshift(k);
  }
  return out;
}

const shortMonth = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('he-IL', { month: 'short' }).replace('׳', '');
};

/**
 * Single-series bar chart with an optional dashed reference line (income or budget).
 * Bars over the reference turn red; the selected bar shows its value.
 */
function barChart(items, { ref = 0, refLabel = '', selected, action }) {
  const W = 320, H = 168, top = 22, bottom = 24, left = 6, right = 6;
  const max = Math.max(ref, ...items.map((i) => i.value), 1) * 1.12;
  const plotH = H - top - bottom;
  const slot = (W - left - right) / items.length;
  const bw = Math.min(34, slot - 10);
  const y = (v) => top + plotH - (v / max) * plotH;
  const bars = items.map((it, i) => {
    const x = left + slot * i + (slot - bw) / 2;
    const h = Math.max((it.value / max) * plotH, it.value > 0 ? 3 : 0);
    const r = Math.min(4, h);
    const yTop = top + plotH - h;
    const over = ref > 0 && it.value > ref;
    const fill = over ? 'var(--red)' : 'var(--accent)';
    const isSel = it.key === selected;
    const path = h > 0
      ? `M${x},${top + plotH} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + bw - r} Q${x + bw},${yTop} ${x + bw},${yTop + r} V${top + plotH} Z`
      : '';
    return `
      <g class="bar-g" data-action="${action}" data-key="${it.key}" role="button" aria-label="${esc(it.label)}: ${esc(money(Math.round(it.value)))}">
        <rect x="${left + slot * i}" y="0" width="${slot}" height="${H}" fill="transparent"/>
        <path d="${path}" fill="${fill}" opacity="${isSel ? 1 : 0.55}"/>
        ${isSel ? `<text x="${x + bw / 2}" y="${Math.max(yTop - 6, 12)}" text-anchor="middle" class="chart-value">${Math.round(it.value).toLocaleString('he-IL')}</text>` : ''}
        <text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" class="chart-axis ${isSel ? 'sel' : ''}">${esc(it.label)}</text>
      </g>`;
  }).join('');
  const refLine = ref > 0 ? `
    <line x1="${left}" x2="${W - right}" y1="${y(ref)}" y2="${y(ref)}" class="chart-ref"><title>${esc(refLabel)}</title></line>` : '';
  return `<svg class="bar-chart" viewBox="0 0 ${W} ${H}" direction="ltr">
    <line x1="${left}" x2="${W - right}" y1="${top + plotH}" y2="${top + plotH}" class="chart-base"/>
    ${refLine}${bars}</svg>`;
}

function topMerchants(expenses, limit = 5) {
  const map = new Map();
  for (const e of expenses) {
    if (e.recurringId) continue;
    const name = (e.note || catById(e.catId)?.name || 'ללא שם').trim();
    const cur = map.get(name) || { name, total: 0, count: 0 };
    cur.total += e.amount; cur.count += 1;
    map.set(name, cur);
  }
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, limit);
}

function merchantRows(list) {
  const max = list[0]?.total || 1;
  return list.map((m) => `
    <button class="merchant-row" data-action="find-merchant" data-name="${esc(m.name)}">
      <div class="row-between">
        <span class="ellipsis small">${esc(m.name)}</span>
        <strong class="num small">${money(Math.round(m.total))}</strong>
      </div>
      <div class="row-between xsmall muted">
        <div class="bar thin grow" style="margin:4px 0 0"><span style="width:${(m.total / max) * 100}%;background:var(--accent)"></span></div>
        <span style="min-width:62px;text-align:left">${m.count === 1 ? 'פעם אחת' : `${m.count} פעמים`}</span>
      </div>
    </button>`).join('');
}

/* ---------- Subscriptions & quick add ---------- */

const merchantKey = (note) => String(note || '').replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();
const median = (xs) => { const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

/**
 * Charges from the same merchant, about once a month, with a steady amount
 * (at least 3 budget months, each within 15% of the typical amount).
 * Items already set up as fixed (recurring) payments are listed separately and skipped here.
 */
function detectSubscriptions() {
  const fixedNotes = new Set(state.recurring.map((r) => merchantKey(r.note)));
  const groups = new Map();
  for (const e of state.entries) {
    if (e.income || e.recurringId || !e.note) continue;
    const key = merchantKey(e.note);
    if (fixedNotes.has(key)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const subs = [];
  for (const list of groups.values()) {
    const periods = new Set(list.map((e) => periodOf(e.date)));
    if (periods.size < 3 || list.length > periods.size * 1.5) continue;
    const typical = median(list.map((e) => e.amount));
    if (!list.every((e) => Math.abs(e.amount - typical) <= typical * 0.15)) continue;
    const last = list.reduce((a, b) => (a.date > b.date ? a : b));
    subs.push({ name: last.note.replace(/\s*\(.*\)\s*$/, ''), monthly: typical, months: periods.size, last: last.date, catId: last.catId });
  }
  return subs.sort((a, b) => b.monthly - a.monthly);
}

/** Most frequent expenses of the last 90 days, for one-tap filling of a new entry. */
function quickPicks(limit = 8) {
  const since = new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10);
  const map = new Map();
  for (const e of state.entries) {
    if (e.income || e.recurringId || !e.note || e.date < since || !catById(e.catId)) continue;
    const key = merchantKey(e.note);
    const cur = map.get(key) || { note: e.note.replace(/\s*\(.*\)\s*$/, ''), catId: e.catId, count: 0, last: '' };
    cur.count += 1;
    if (e.date >= cur.last) { cur.last = e.date; cur.catId = e.catId; }
    map.set(key, cur);
  }
  return [...map.values()].filter((x) => x.count >= 2).sort((a, b) => b.count - a.count).slice(0, limit);
}

/* ---------- Category detail sheet ---------- */

function categoryPeriodEntries(catId, key) {
  return monthEntries(key).filter((e) => !e.income && (catId === 'none' ? !catById(e.catId) : e.catId === catId));
}

function openCategoryDetail(catId) {
  sheet = { type: 'cat-detail', catId, sel: ui.month };
  renderCategoryDetail();
}

function renderCategoryDetail() {
  const { catId } = sheet;
  const c = catById(catId) || { id: 'none', name: 'ללא קטגוריה', icon: '❔', color: '#8E8E93', limit: 0 };
  const entries = categoryPeriodEntries(catId, ui.month);
  const spent = sum(entries);
  const ratio = c.limit > 0 ? spent / c.limit : 0;
  const color = ratio > 1 ? 'var(--red)' : ratio > 0.85 ? 'var(--orange)' : 'var(--accent)';

  const periods = recentPeriods(6);
  if (!periods.includes(ui.month)) periods.push(ui.month);
  const series = periods.map((k) => ({ key: k, label: shortMonth(k), value: sum(categoryPeriodEntries(catId, k)) }));
  const prev = series.filter((x) => x.key < ui.month);
  const last3 = prev.slice(-3);
  const avg = last3.length ? sum(last3.map((x) => ({ amount: x.value }))) / last3.length : 0;
  const prevVal = prev.length ? prev[prev.length - 1].value : null;
  const diff = prevVal ? Math.round(((spent - prevVal) / prevVal) * 100) : null;
  const merchants = topMerchants(entries, 4);

  openSheet(`
    <div class="sheet-head">
      <button data-action="close-sheet">סגירה</button>
      <strong>${esc(c.name)}</strong>
      ${catById(catId) ? `<button data-action="edit-cat" data-id="${esc(catId)}">עריכה</button>` : '<span style="min-width:60px"></span>'}
    </div>

    <div class="card">
      <div style="display:flex;gap:14px;align-items:center">
        ${catIcon(c.icon, c.color, 'md')}
        <div class="grow">
          <div class="muted xsmall">${monthTitle(ui.month)}</div>
          <div class="detail-big num">${money(Math.round(spent))}</div>
          ${c.limit > 0 ? `<div class="xsmall muted">מתוך תקציב של ${money(c.limit)}</div>` : ''}
        </div>
      </div>
      ${c.limit > 0 ? `
        <div class="bar" style="margin-top:12px"><span style="width:${Math.min(ratio, 1) * 100}%;background:${color}"></span></div>
        <div class="xsmall ${spent > c.limit ? 'neg' : 'muted'}">${spent <= c.limit ? `נשארו ${money(Math.round(c.limit - spent))} (${Math.round(ratio * 100)}%)` : `⚠️ חריגה של ${money(Math.round(spent - c.limit))}`}</div>` : ''}
      <div class="mini-stats">
        <div><span class="muted xsmall">ממוצע 3 חודשים</span><strong class="num">${avg ? money(Math.round(avg)) : '—'}</strong></div>
        <div><span class="muted xsmall">לעומת חודש קודם</span><strong class="num ${diff > 0 ? 'neg' : diff < 0 ? 'pos' : ''}">${diff === null ? '—' : `${diff > 0 ? '▲' : diff < 0 ? '▼' : ''} ${Math.abs(diff)}%`}</strong></div>
        <div><span class="muted xsmall">תנועות</span><strong class="num">${entries.length}</strong></div>
      </div>
    </div>

    ${series.length > 1 ? `
      <div class="field-label">הוצאות ב${esc(c.name)} לפי חודש</div>
      <div class="card chart-card">
        ${barChart(series, { ref: c.limit, refLabel: c.limit ? `תקציב ${money(c.limit)}` : '', selected: sheet.sel, action: 'cat-bar' })}
        <div class="xsmall muted chart-note">${c.limit ? `<span class="dash"></span> תקציב ${money(c.limit)} · אדום = מעל התקציב<br>` : ''}לחץ על עמודה כדי לראות את הסכום</div>
      </div>` : ''}

    ${merchants.length > 1 ? `
      <div class="field-label">איפה הכי הרבה</div>
      <div class="card list">${merchantRows(merchants)}</div>` : ''}

    <div class="field-label">התנועות ב${monthTitle(ui.month)}</div>
    <div class="card list">
      ${entries.length ? entries.map(entryRow).join('') : '<p class="muted small" style="margin:12px 0">אין הוצאות בקטגוריה החודש.</p>'}
    </div>

    ${catById(catId) ? `<button class="primary-btn" data-action="add-entry-cat" data-id="${esc(catId)}">＋ הוספת הוצאה ב${esc(c.name)}</button>` : ''}`);
  $('#sheet').scrollTop = sheet.scroll || 0;
}

function donut(slices, total) {
  const r = 70;
  const C = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 2.5 : 0;
  let offset = 0;
  const arcs = slices.map((s) => {
    const len = (s.amount / total) * C;
    const arc = `<circle r="${r}" cx="90" cy="90" fill="none" stroke="${safeColor(s.color)}" stroke-width="26"
      stroke-dasharray="${Math.max(len - gap, 0.01)} ${C}" stroke-dashoffset="${-offset}"/>`;
    offset += len;
    return arc;
  }).join('');
  return `<svg class="donut" viewBox="0 0 180 180" aria-hidden="true"><g transform="rotate(-90 90 90)">${arcs}</g></svg>`;
}

/* ---------- Tabs ---------- */

function renderOverview() {
  const s = monthStats(ui.month);
  const used = s.budgeted > 0 ? s.spent / s.budgeted : 0;
  const slices = Object.entries(s.byCat).map(([id, amount]) => {
    const c = catById(id);
    return { id, name: c ? c.name : 'ללא קטגוריה', color: c ? c.color : '#8E8E93', amount };
  }).sort((a, b) => b.amount - a.amount);
  const p = pace(s);
  const periods = recentPeriods(6);
  const trend = periods.map((k) => ({ key: k, label: shortMonth(k), value: monthStats(k).spent }));
  const merchants = topMerchants(s.expenses);

  const stat = (label, value, color) => `
    <div class="stat"><div class="label">${label}</div><div class="value num" style="color:${color}">${money(Math.round(value))}</div></div>`;

  $('#tab-overview').innerHTML = `
    <header class="large-title"><h1>סקירה</h1></header>
    ${monthSwitcher()}
    <div class="card summary">
      <div class="muted small">נשאר להוציא</div>
      <div class="big num ${s.left < 0 ? 'neg' : ''}">${money(s.left)}</div>
      <div class="bar"><span style="width:${Math.min(used, 1) * 100}%;background:${used > 1 ? 'var(--red)' : 'var(--accent)'}"></span></div>
      <div class="muted xsmall">${s.budgeted > 0 ? `נוצלו ${Math.round(used * 100)}% מהתקציב` : 'הגדר תקציבים בלשונית תכנון'}</div>
      ${p ? `
        <div class="pace">
          <div><span class="muted xsmall">נשארו</span><strong class="num">${p.daysLeft} ${p.daysLeft === 1 ? 'יום' : 'ימים'}</strong></div>
          <div><span class="muted xsmall">אפשר להוציא ליום</span><strong class="num ${p.perDay < 0 ? 'neg' : ''}">${money(Math.round(Math.max(p.perDay, 0)))}</strong></div>
          ${p.forecast !== null ? `<div><span class="muted xsmall">צפי לסוף החודש</span><strong class="num ${p.forecast < 0 ? 'neg' : 'pos'}">${money(Math.round(p.forecast), true)}</strong></div>` : ''}
        </div>` : ''}
      <div class="stats">
        ${stat(s.plannedIncomeUsed ? 'הכנסה (מתוכננת)' : 'הכנסה', s.income, 'var(--green)')}
        ${stat('הוצאות', s.spent, 'var(--orange)')}
        ${stat('מתוקצב', s.budgeted, 'var(--blue)')}
      </div>
    </div>

    ${s.spent > 0 ? `
      <div class="card">
        <h2>הוצאות לפי קטגוריה</h2>
        <div class="donut-wrap">
          ${donut(slices, s.spent)}
          <div class="donut-center"><span class="muted xsmall">הוצאות</span><strong class="num">${money(s.spent)}</strong></div>
        </div>
        <div class="legend">
          ${slices.map((sl) => `<button data-action="open-cat" data-id="${esc(sl.id)}"><i style="background:${safeColor(sl.color)}"></i><span>${esc(sl.name)}</span><span class="muted num">${Math.round((sl.amount / s.spent) * 100)}%</span></button>`).join('')}
        </div>
      </div>` : ''}

    ${trend.length > 1 ? `
      <div class="card chart-card">
        <h2>הוצאות לפי חודש</h2>
        ${barChart(trend, { ref: s.income, refLabel: `הכנסה ${money(Math.round(s.income))}`, selected: ui.month, action: 'trend-bar' })}
        <div class="xsmall muted chart-note"><span class="dash"></span> הכנסה ${money(Math.round(s.income))} · אדום = הוצאת יותר מההכנסה<br>לחץ על חודש כדי לעבור אליו</div>
      </div>` : ''}

    ${merchants.length > 1 ? `
      <div class="card">
        <h2>איפה הכסף הולך</h2>
        <div class="rows">${merchantRows(merchants)}</div>
      </div>` : ''}

    <div class="card">
      <h2>תקציבים <span class="muted xsmall" style="font-weight:400">· לחץ על קטגוריה לפירוט</span></h2>
      ${state.categories.length
        ? state.categories.map((c) => categoryProgress(c, s.byCat[c.id] || 0)).join('')
        : '<p class="muted">אין קטגוריות עדיין. אפשר להוסיף בלשונית תכנון.</p>'}
    </div>

    <div class="card">
      <h2>תנועות אחרונות</h2>
      ${s.entries.length
        ? `<div class="rows">${s.entries.slice(0, 5).map(entryRow).join('')}</div>`
        : '<p class="muted">אין תנועות החודש. לחץ על + כדי להוסיף.</p>'}
    </div>`;
}

function renderEntries() {
  $('#tab-entries').innerHTML = `
    <header class="large-title"><h1>תנועות</h1></header>
    ${monthSwitcher()}
    <input class="search" id="search" type="search" placeholder="חיפוש לפי הערה או קטגוריה" value="${esc(ui.search)}" autocomplete="off">
    <div id="entries-list"></div>`;
  renderEntriesList();
}

function renderEntriesList() {
  const all = monthEntries();
  const q = ui.search.trim().toLowerCase();
  const list = q
    ? all.filter((e) => (e.note || '').toLowerCase().includes(q) || (catById(e.catId)?.name || '').toLowerCase().includes(q))
    : all;

  const container = $('#entries-list');
  if (!list.length) {
    container.innerHTML = `
      <div class="empty">
        <div class="emoji">${q ? '🔍' : '🧾'}</div>
        <strong>${q ? 'אין תוצאות' : 'אין תנועות'}</strong>
        ${q ? 'נסה חיפוש אחר.' : 'לחץ על + כדי להוסיף הכנסה או הוצאה.'}
      </div>`;
    return;
  }

  const groups = [];
  for (const e of list) {
    const last = groups[groups.length - 1];
    if (last && last.day === e.date) last.items.push(e);
    else groups.push({ day: e.date, items: [e] });
  }

  container.innerHTML = `
    <div class="card list">
      <div class="kv"><span>הכנסות</span><strong class="num pos">${money(sum(list.filter((e) => e.income)))}</strong></div>
      <div class="kv"><span>הוצאות</span><strong class="num">${money(sum(list.filter((e) => !e.income)))}</strong></div>
    </div>
    ${groups.map((g) => `
      <div class="group-title">${dayTitle(g.day)}</div>
      <div class="card list">${g.items.map(entryRow).join('')}</div>`).join('')}`;
}

function renderPlan() {
  const total = state.categories.reduce((t, c) => t + c.limit, 0);
  const unallocated = state.plannedIncome - total;
  const last = state.categories.length - 1;

  $('#tab-plan').innerHTML = `
    <header class="large-title"><h1>תכנון</h1></header>
    <div class="card list">
      <label class="kv"><span>הכנסה חודשית</span>
        <input id="planned-income" inputmode="decimal" placeholder="0" value="${state.plannedIncome || ''}" aria-label="הכנסה חודשית">
      </label>
      <div class="kv"><span>סה״כ מתוקצב</span><span class="num">${money(total)}</span></div>
      <div class="kv"><span>לא מוקצה</span><strong class="num" style="color:${!state.plannedIncome ? 'var(--muted)' : unallocated < 0 ? 'var(--red)' : 'var(--green)'}">${state.plannedIncome ? money(unallocated) : '—'}</strong></div>
    </div>
    <p class="footnote">${!state.plannedIncome
      ? 'הזן את ההכנסה החודשית שלך כדי לראות כמה נשאר להקצות.'
      : unallocated < 0
      ? 'תכננת להוציא יותר ממה שאתה מרוויח. כדאי להוריד חלק מהתקציבים.'
      : 'ההכנסה המתוכננת מוצגת בסקירה עד שתרשום הכנסה בפועל לאותו חודש.'}</p>

    <h2 style="margin-inline-start:4px">🔁 קבועות</h2>
    <div class="card list">
      ${state.recurring.map((r) => {
        const c = catById(r.catId);
        const icon = r.income ? '💵' : (c ? c.icon : '❔');
        const color = r.income ? '#34C759' : (c ? c.color : '#8E8E93');
        const name = r.note || (r.income ? 'הכנסה' : (c ? c.name : 'הוצאה'));
        return `
          <button class="list-row" data-action="edit-rec" data-id="${esc(r.id)}">
            ${catIcon(icon, color)}
            <div class="grow"><div class="ellipsis">${esc(name)}</div><div class="muted xsmall">כל חודש ב-${r.day}</div></div>
            <span class="amount num ${r.income ? 'pos' : ''}">${money(r.income ? r.amount : -r.amount, true)}</span>
          </button>`;
      }).join('')}
      <button class="btn-row" data-action="add-rec">＋ הוספת הכנסה / הוצאה קבועה</button>
    </div>
    <p class="footnote">${state.recurring.length
      ? `הכנסות קבועות: ${money(sum(state.recurring.filter((r) => r.income)))} · הוצאות קבועות: ${money(sum(state.recurring.filter((r) => !r.income)))}`
      : 'למשל משכורת, שכר דירה ומנויים. הן יתווספו אוטומטית בכל חודש.'}</p>

    ${(() => {
      const subs = detectSubscriptions();
      if (!subs.length) return '';
      const monthly = subs.reduce((t, x) => t + x.monthly, 0);
      return `
        <h2 style="margin-inline-start:4px">📺 מנויים שזיהיתי</h2>
        <div class="card subs-total">
          <div><span class="muted xsmall">בחודש</span><strong class="num">${money(Math.round(monthly))}</strong></div>
          <div><span class="muted xsmall">בשנה</span><strong class="num">${money(Math.round(monthly * 12))}</strong></div>
          <div><span class="muted xsmall">מנויים</span><strong class="num">${subs.length}</strong></div>
        </div>
        <div class="card list">
          ${subs.map((x) => {
            const c = catById(x.catId);
            return `
              <button class="list-row" data-action="find-merchant" data-name="${esc(x.name)}">
                ${catIcon(c ? c.icon : '🔁', c ? c.color : '#8E8E93')}
                <div class="grow"><div class="ellipsis">${esc(x.name)}</div><div class="muted xsmall">${money(Math.round(x.monthly * 12))} בשנה · אחרון ${x.last.slice(8, 10)}.${x.last.slice(5, 7)}</div></div>
                <span class="amount num">${money(x.monthly)}</span>
              </button>`;
          }).join('')}
        </div>
        <p class="footnote">חיובים שחוזרים כל חודש באותו סכום בערך. לחץ כדי לראות את כל החיובים. שווה לבדוק אם אתה עדיין משתמש בכולם.</p>`;
    })()}

    <h2 style="margin-inline-start:4px">קטגוריות</h2>
    <div class="card list">
      ${state.categories.map((c, i) => `
        <div class="list-row">
          <button class="grow" data-action="edit-cat" data-id="${esc(c.id)}" style="display:flex;align-items:center;gap:12px;text-align:start">
            ${catIcon(c.icon, c.color)}
            <span class="grow ellipsis">${esc(c.name)}</span>
            <span class="muted num">${money(c.limit)}</span>
          </button>
          <div class="row-actions">
            <button class="mini" data-action="move-cat" data-id="${esc(c.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="הזזה למעלה">▲</button>
            <button class="mini" data-action="move-cat" data-id="${esc(c.id)}" data-dir="1" ${i === last ? 'disabled' : ''} aria-label="הזזה למטה">▼</button>
          </div>
        </div>`).join('')}
      <button class="btn-row" data-action="add-cat">＋ הוספת קטגוריה</button>
    </div>`;
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function renderSettings() {
  const options = CURRENCIES.includes(state.currency) ? CURRENCIES : [state.currency, ...CURRENCIES];
  const currencyName = (code) => {
    try { return new Intl.DisplayNames(['he'], { type: 'currency' }).of(code); } catch (_) { return code; }
  };

  $('#tab-settings').innerHTML = `
    <header class="large-title"><h1>הגדרות</h1></header>

    ${isStandalone() ? '' : `
      <div class="card">
        <h2>📲 הוספה למסך הבית</h2>
        <ol class="install-steps">
          <li>פתח את הדף הזה ב-<strong>Safari</strong>.</li>
          <li>לחץ על כפתור <strong>השיתוף</strong> (ריבוע עם חץ למעלה).</li>
          <li>בחר <strong>״הוסף למסך הבית״</strong> ולחץ <strong>הוסף</strong>.</li>
        </ol>
      </div>`}

    <div class="card list">
      <label class="kv"><span>מטבע</span>
        <select id="currency">
          ${options.map((c) => `<option value="${esc(c)}" ${c === state.currency ? 'selected' : ''}>${esc(currencyName(c))} (${esc(c)})</option>`).join('')}
        </select>
      </label>
      <label class="kv"><span>חודש התקציב מתחיל ב-</span>
        <select id="month-start">
          ${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === startDay() ? 'selected' : ''}>${d === 1 ? '1 (חודש קלנדרי)' : d + ' בחודש'}</option>`).join('')}
        </select>
      </label>
    </div>
    <p class="footnote">למשל 10, אם המשכורת והחיוב באשראי הם ב-10 לחודש.</p>

    <h2 style="margin-inline-start:4px">☁️ סנכרון</h2>
    ${syncEnabled() ? `
      <div class="card list">
        <div class="kv"><span>ריפו</span><span class="muted" dir="ltr">${esc(sync.repo)}</span></div>
        <div class="kv"><span id="sync-status" class="small">${esc(syncStatusText())}</span></div>
        <button class="btn-row" data-action="sync-now">🔄 סנכרון עכשיו</button>
        <button class="btn-row danger" data-action="sync-disconnect">ניתוק הסנכרון</button>
      </div>
      <p class="footnote">הנתונים מסונכרנים לריפו פרטי ב-GitHub, כך ש-Claude יכול להוסיף קבלות ופירוטי אשראי.</p>` : `
      <div class="card list">
        <label class="kv"><span>ריפו</span><input id="sync-repo" dir="ltr" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(sync.repo || defaultSyncRepo())}" placeholder="owner/budget-data" style="width:60%"></label>
        <button class="btn-row" data-action="sync-paste" style="font-weight:600">📋 הדבקת הטוקן והתחברות</button>
        <label class="kv"><span>טוקן</span><input id="sync-token" type="password" dir="ltr" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="github_pat_…" style="width:60%"></label>
        <button class="btn-row" data-action="sync-connect">🔗 חיבור</button>
      </div>
      <p class="footnote">העתק את הטוקן (לחיצה ארוכה ← העתק) ולחץ על ״הדבקת הטוקן והתחברות״. אפשר גם להדביק אותו בשדה ולחץ ״חיבור״.<br>חבר ריפו פרטי ב-GitHub כדי ש-Claude יוכל להוסיף קבלות ופירוטי אשראי לתקציב. הטוקן נשמר רק במכשיר הזה.</p>`}

    <h2 style="margin-inline-start:4px">גיבוי ונתונים</h2>
    <div class="card list">
      <button class="btn-row" data-action="backup">💾 גיבוי נתונים (קובץ)</button>
      <button class="btn-row" data-action="restore">📂 שחזור מגיבוי</button>
      <button class="btn-row" data-action="export-csv" ${state.entries.length ? '' : 'disabled'}>📊 ייצוא תנועות ל-CSV</button>
    </div>
    <p class="footnote">הנתונים נשמרים רק במכשיר הזה. כדאי לגבות מדי פעם.</p>

    <div class="card list">
      <button class="btn-row danger" data-action="erase-entries">🗑️ מחיקת כל התנועות</button>
      <button class="btn-row danger" data-action="reset-all">↺ איפוס מלא של האפליקציה</button>
    </div>

    <p class="footnote" style="text-align:center;margin-top:8px">מתכנן תקציב · ${state.entries.length} תנועות</p>`;
}

function renderAll() {
  applyRecurring();
  renderOverview();
  renderEntries();
  renderPlan();
  renderSettings();
}

function switchTab(tab) {
  ui.tab = tab;
  document.querySelectorAll('.tab').forEach((el) => el.classList.toggle('active', el.id === `tab-${tab}`));
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#fab').classList.toggle('hidden', !(tab === 'overview' || tab === 'entries'));
  window.scrollTo(0, 0);
}

/* ---------- Bottom sheets ---------- */

function openSheet(html) {
  const el = $('#sheet');
  el.innerHTML = html;
  el.hidden = false;
  $('#overlay').hidden = false;
  document.body.classList.add('sheet-open');
  el.scrollTop = 0;
}

function closeSheet() {
  $('#sheet').hidden = true;
  $('#overlay').hidden = true;
  $('#sheet').innerHTML = '';
  document.body.classList.remove('sheet-open');
  sheet = null;
}

function typeAndAmountFields(income, amount) {
  return `
    <div class="segmented" role="tablist">
      <button data-action="set-type" data-income="0" class="${income ? '' : 'on'}">הוצאה</button>
      <button data-action="set-type" data-income="1" class="${income ? 'on' : ''}">הכנסה</button>
    </div>

    <div class="field-label">סכום</div>
    <div class="card amount-field">
      <span>${esc(currencySymbol())}</span>
      <input id="f-amount" inputmode="decimal" placeholder="0" value="${amount ?? ''}" aria-label="סכום">
    </div>

    <div id="cat-section" ${income ? 'hidden' : ''}>
      <div class="field-label">קטגוריה</div>
      <div class="card">
        <div class="cat-grid">
          ${state.categories.map((c) => `
            <button class="cat-choice ${c.id === sheet.catId ? 'selected' : ''}" data-action="pick-cat" data-id="${esc(c.id)}" style="--sel:${safeColor(c.color)}">
              ${catIcon(c.icon, c.color)}<span>${esc(c.name)}</span>
            </button>`).join('')}
        </div>
      </div>
    </div>`;
}

function openEntrySheet(entry, presetCatId = null) {
  const defaultDate = ui.month === currentPeriod() ? todayStr() : `${ui.month}-${pad(startDay())}`;
  const rec = entry?.recurringId ? recById(entry.recurringId) : null;
  sheet = {
    type: 'entry',
    id: entry?.id || null,
    income: entry?.income || false,
    catId: entry?.catId || presetCatId || null
  };

  openSheet(`
    <div class="sheet-head">
      <button data-action="close-sheet">ביטול</button>
      <strong>${entry ? 'עריכת תנועה' : 'תנועה חדשה'}</strong>
      <button data-action="save-entry" id="save-btn">שמירה</button>
    </div>

    ${entry ? '' : (() => {
      const picks = quickPicks();
      return picks.length ? `
        <div id="quick-section">
          <div class="field-label">⚡ מהיר</div>
          <div class="chips">
            ${picks.map((q) => `<button class="chip" data-action="quick-pick" data-note="${esc(q.note)}" data-cat="${esc(q.catId)}">${esc(catById(q.catId).icon)} ${esc(q.note)}</button>`).join('')}
          </div>
        </div>` : '';
    })()}

    ${typeAndAmountFields(sheet.income, entry?.amount)}

    <div class="field-label">פרטים</div>
    <div class="card list">
      <label class="kv"><span>תאריך</span><input id="f-date" class="date-input" type="date" value="${esc(entry?.date || defaultDate)}" style="width:auto;color:inherit"></label>
      <div class="kv"><input id="f-note" class="text-input" placeholder="הערה (לא חובה)" value="${esc(entry?.note || '')}" maxlength="80"></div>
      ${entry ? '' : `
        <label class="kv"><span>🔁 חוזר כל חודש</span><input id="f-repeat" type="checkbox" class="switch"></label>`}
    </div>
    ${entry ? '' : '<p class="footnote" style="margin-top:-10px">מתאים לשכר דירה, משכורת, מנויים וכו׳. התנועה תתווסף אוטומטית בכל חודש.</p>'}
    ${rec ? `<p class="footnote" style="margin-top:-10px">🔁 זו תנועה קבועה. שינוי כאן משפיע רק על החודש הזה. <button class="link" data-action="edit-rec" data-id="${esc(rec.id)}">לעריכת התנועה הקבועה</button></p>` : ''}

    ${entry ? '<button class="danger-btn" data-action="delete-entry">מחיקת התנועה</button>' : ''}`);

  updateEntrySaveState();
  if (!entry) setTimeout(() => $('#f-amount')?.focus(), 300);
}

function openRecurringSheet(rec) {
  sheet = {
    type: 'rec',
    id: rec?.id || null,
    income: rec?.income || false,
    catId: rec?.catId || null
  };

  openSheet(`
    <div class="sheet-head">
      <button data-action="close-sheet">ביטול</button>
      <strong>${rec ? 'עריכת תנועה קבועה' : 'תנועה קבועה חדשה'}</strong>
      <button data-action="save-rec" id="save-btn">שמירה</button>
    </div>

    ${typeAndAmountFields(sheet.income, rec?.amount)}

    <div class="field-label">פרטים</div>
    <div class="card list">
      <div class="kv"><input id="f-note" class="text-input" placeholder="שם (למשל: שכר דירה)" value="${esc(rec?.note || '')}" maxlength="80"></div>
      <label class="kv"><span>יום בחודש</span><input id="f-day" inputmode="numeric" value="${rec?.day || 1}" style="width:60px" aria-label="יום בחודש"></label>
    </div>
    <p class="footnote" style="margin-top:-10px">התנועה תתווסף אוטומטית בכל חודש${rec ? '. שינוי הסכום יחול מהחודש הנוכחי והלאה' : ', החל מהחודש הנוכחי'}.</p>

    ${rec ? '<button class="danger-btn" data-action="delete-rec">הפסקת התנועה הקבועה</button>' : ''}`);

  updateEntrySaveState();
  if (!rec) setTimeout(() => $('#f-amount')?.focus(), 300);
}

function updateEntrySaveState() {
  const btn = $('#save-btn');
  if (!btn || !sheet || (sheet.type !== 'entry' && sheet.type !== 'rec')) return;
  const amount = parseAmount($('#f-amount').value);
  btn.disabled = !(amount > 0 && (sheet.income || sheet.catId));
}

function saveEntry() {
  const amount = parseAmount($('#f-amount').value);
  const date = $('#f-date').value || todayStr();
  if (!(amount > 0)) return toast('הזן סכום');
  if (!sheet.income && !sheet.catId) return toast('בחר קטגוריה');

  const data = {
    amount,
    date,
    note: $('#f-note').value.trim(),
    income: sheet.income,
    catId: sheet.income ? null : sheet.catId
  };

  const wasNew = !sheet.id;
  if (!wasNew) {
    Object.assign(state.entries.find((e) => e.id === sheet.id), data);
  } else if ($('#f-repeat')?.checked) {
    const month = date.slice(0, 7);
    const rec = {
      id: uid(), amount: data.amount, income: data.income, catId: data.catId, note: data.note,
      day: Number(date.slice(8, 10)), start: month, generated: [month]
    };
    state.recurring.push(rec);
    state.entries.push({ id: uid(), created: Date.now(), recurringId: rec.id, ...data });
    applyRecurring();
  } else {
    state.entries.push({ id: uid(), created: Date.now(), ...data });
  }
  save();
  closeSheet();
  if (wasNew && periodOf(date) !== ui.month) ui.month = periodOf(date);
  renderAll();
  toast(wasNew ? 'נשמר ✓' : 'עודכן ✓');
}

function saveRecurring() {
  const amount = parseAmount($('#f-amount').value);
  if (!(amount > 0)) return toast('הזן סכום');
  if (!sheet.income && !sheet.catId) return toast('בחר קטגוריה');
  const day = Math.min(Math.max(parseInt($('#f-day').value, 10) || 1, 1), 31);
  const data = {
    amount, day,
    income: sheet.income,
    catId: sheet.income ? null : sheet.catId,
    note: $('#f-note').value.trim()
  };
  const current = monthKey(new Date());

  if (sheet.id) {
    const rec = recById(sheet.id);
    Object.assign(rec, data);
    // Update this month's and any later generated copies.
    for (const e of state.entries) {
      if (e.recurringId === rec.id && e.date.slice(0, 7) >= current) {
        Object.assign(e, {
          amount, income: data.income, catId: data.catId, note: data.note,
          date: dateInMonth(e.date.slice(0, 7), day)
        });
      }
    }
  } else {
    state.recurring.push({ id: uid(), ...data, start: current, generated: [] });
    applyRecurring();
  }
  save();
  closeSheet();
  renderAll();
  toast('נשמר ✓');
}

function openCategorySheet(cat) {
  sheet = {
    type: 'cat',
    id: cat?.id || null,
    icon: cat?.icon || EMOJIS[1],
    color: cat?.color || PALETTE[state.categories.length % PALETTE.length]
  };

  openSheet(`
    <div class="sheet-head">
      <button data-action="close-sheet">ביטול</button>
      <strong>${cat ? 'עריכת קטגוריה' : 'קטגוריה חדשה'}</strong>
      <button data-action="save-cat" id="save-btn" ${cat ? '' : 'disabled'}>שמירה</button>
    </div>

    <div class="center" id="cat-preview">${catIcon(sheet.icon, sheet.color, 'lg')}</div>

    <div class="field-label">שם</div>
    <div class="card"><input id="f-name" class="text-input" placeholder="לדוגמה: סופר" value="${esc(cat?.name || '')}" maxlength="30"></div>

    <div class="field-label">תקציב חודשי</div>
    <div class="card amount-field">
      <span>${esc(currencySymbol())}</span>
      <input id="f-limit" inputmode="decimal" placeholder="0" value="${cat ? cat.limit : ''}" aria-label="תקציב חודשי" style="font-size:28px">
    </div>

    <div class="field-label">צבע</div>
    <div class="card"><div class="swatches">
      ${PALETTE.map((c) => `<button class="swatch" data-action="pick-color" data-color="${c}" style="background:${c}" aria-label="צבע">${c === sheet.color ? '✓' : ''}</button>`).join('')}
    </div></div>

    <div class="field-label">סמל</div>
    <div class="card"><div class="emoji-grid">
      ${EMOJIS.map((e) => `<button class="emoji-choice ${e === sheet.icon ? 'selected' : ''}" data-action="pick-emoji" data-emoji="${e}">${e}</button>`).join('')}
    </div></div>

    ${cat ? '<button class="danger-btn" data-action="delete-cat">מחיקת הקטגוריה</button>' : ''}`);

  if (!cat) setTimeout(() => $('#f-name')?.focus(), 300);
}

function refreshCategoryPreview() {
  $('#cat-preview').innerHTML = catIcon(sheet.icon, sheet.color, 'lg');
  document.querySelectorAll('.swatch').forEach((b) => { b.textContent = b.dataset.color === sheet.color ? '✓' : ''; });
  document.querySelectorAll('.emoji-choice').forEach((b) => b.classList.toggle('selected', b.dataset.emoji === sheet.icon));
}

function saveCategory() {
  const name = $('#f-name').value.trim();
  if (!name) return toast('הזן שם');
  const limit = Math.max(parseAmount($('#f-limit').value) || 0, 0);
  if (sheet.id) {
    Object.assign(catById(sheet.id), { name, limit, icon: sheet.icon, color: sheet.color });
  } else {
    state.categories.push({ id: uid(), name, limit, icon: sheet.icon, color: sheet.color });
  }
  save();
  closeSheet();
  renderAll();
}

/* ---------- Files ---------- */

async function shareOrDownload(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], filename, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function makeCSV() {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['תאריך', 'סוג', 'קטגוריה', 'סכום', 'הערה'].join(',')];
  [...state.entries].sort((a, b) => a.date.localeCompare(b.date)).forEach((e) => {
    rows.push([e.date, e.income ? 'הכנסה' : 'הוצאה', q(e.income ? '' : catById(e.catId)?.name || ''), e.amount.toFixed(2), q(e.note)].join(','));
  });
  return '﻿' + rows.join('\n'); // BOM so Excel shows Hebrew correctly
}

function importBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!isValidState(data)) throw new Error('invalid');
      if (!confirm('השחזור יחליף את כל הנתונים הנוכחיים. להמשיך?')) return;
      state = { ...defaultState(), recurring: [], ...data };
      save();
      renderAll();
      toast('הנתונים שוחזרו ✓');
    } catch (_) {
      toast('קובץ גיבוי לא תקין');
    }
  };
  reader.readAsText(file);
}

/* ---------- Toast ---------- */

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 1800);
}

/* ---------- Events ---------- */

document.addEventListener('click', (ev) => {
  const tabBtn = ev.target.closest('#tabbar button');
  if (tabBtn) return switchTab(tabBtn.dataset.tab);

  const el = ev.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action, id } = el.dataset;

  switch (action) {
    case 'prev-month': ui.month = shiftMonth(ui.month, -1); renderOverview(); renderEntries(); break;
    case 'next-month': ui.month = shiftMonth(ui.month, 1); renderOverview(); renderEntries(); break;
    case 'this-month': ui.month = currentPeriod(); renderOverview(); renderEntries(); break;

    case 'add-entry': openEntrySheet(null); break;
    case 'add-entry-cat': openEntrySheet(null, id); break;
    case 'quick-pick': {
      $('#f-note').value = el.dataset.note;
      sheet.catId = el.dataset.cat;
      sheet.income = false;
      document.querySelectorAll('.segmented button').forEach((b) => b.classList.toggle('on', b.dataset.income === '0'));
      $('#cat-section').hidden = false;
      document.querySelectorAll('.cat-choice').forEach((b) => b.classList.toggle('selected', b.dataset.id === sheet.catId));
      document.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b === el));
      updateEntrySaveState();
      $('#f-amount').focus();
      break;
    }
    case 'open-cat': openCategoryDetail(id); break;
    case 'cat-bar':
      sheet.sel = el.dataset.key; sheet.scroll = $('#sheet').scrollTop; renderCategoryDetail();
      break;
    case 'trend-bar': ui.month = el.dataset.key; renderOverview(); renderEntries(); break;
    case 'find-merchant':
      closeSheet();
      ui.search = el.dataset.name;
      renderEntries();
      switchTab('entries');
      break;
    case 'edit-entry': openEntrySheet(state.entries.find((e) => e.id === id)); break;
    case 'close-sheet': closeSheet(); break;
    case 'set-type':
      sheet.income = el.dataset.income === '1';
      document.querySelectorAll('.segmented button').forEach((b) => b.classList.toggle('on', b === el));
      $('#cat-section').hidden = sheet.income;
      updateEntrySaveState();
      break;
    case 'pick-cat':
      sheet.catId = id;
      document.querySelectorAll('.cat-choice').forEach((b) => b.classList.toggle('selected', b === el));
      updateEntrySaveState();
      break;
    case 'save-entry': saveEntry(); break;
    case 'sync-paste':
      if (!navigator.clipboard || !navigator.clipboard.readText) { toast('הדבק את הטוקן בשדה'); break; }
      navigator.clipboard.readText().then((text) => {
        const found = extractToken(text);
        if (!found) { toast('לא נמצא טוקן בהעתקה'); return; }
        $('#sync-token').value = found;
        document.querySelector('[data-action="sync-connect"]').click();
      }).catch(() => toast('הדבק את הטוקן בשדה'));
      break;
    case 'sync-connect': {
      const repo = $('#sync-repo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
      const token = extractToken($('#sync-token').value) || $('#sync-token').value.replace(/\s/g, '');
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { toast('שם ריפו לא תקין'); break; }
      if (!token) { toast('הדבק טוקן'); break; }
      sync = { repo, token };
      saveSync();
      toast('מתחבר…');
      syncNow().then((ok) => {
        if (!ok) { const err = sync.error; sync = { repo }; saveSync(); toast('החיבור נכשל'); renderSettings(); if (err) setTimeout(() => alert(err), 50); return; }
        renderSettings(); toast('מחובר ומסונכרן ✓');
      });
      break;
    }
    case 'sync-now': syncNow().then((ok) => toast(ok ? 'סונכרן ✓' : 'הסנכרון נכשל')); break;
    case 'sync-disconnect':
      if (confirm('לנתק את הסנכרון? הנתונים יישארו במכשיר.')) { sync = { repo: sync.repo }; saveSync(); renderSettings(); }
      break;
    case 'add-rec': openRecurringSheet(null); break;
    case 'edit-rec': openRecurringSheet(recById(id)); break;
    case 'save-rec': saveRecurring(); break;
    case 'delete-rec':
      if (confirm('להפסיק את התנועה הקבועה? תנועות שכבר נרשמו יישארו.')) {
        state.recurring = state.recurring.filter((r) => r.id !== sheet.id);
        save(); closeSheet(); renderAll(); toast('התנועה הקבועה הופסקה');
      }
      break;
    case 'delete-entry':
      if (confirm('למחוק את התנועה?')) {
        state.entries = state.entries.filter((e) => e.id !== sheet.id);
        save(); closeSheet(); renderAll(); toast('נמחק');
      }
      break;

    case 'add-cat': openCategorySheet(null); break;
    case 'edit-cat': openCategorySheet(catById(id)); break;
    case 'pick-color': sheet.color = el.dataset.color; refreshCategoryPreview(); break;
    case 'pick-emoji': sheet.icon = el.dataset.emoji; refreshCategoryPreview(); break;
    case 'save-cat': saveCategory(); break;
    case 'delete-cat':
      if (confirm('למחוק את הקטגוריה? התנועות שלה יישארו ללא קטגוריה.')) {
        state.categories = state.categories.filter((c) => c.id !== sheet.id);
        save(); closeSheet(); renderAll();
      }
      break;
    case 'move-cat': {
      const i = state.categories.findIndex((c) => c.id === id);
      const j = i + Number(el.dataset.dir);
      if (i < 0 || j < 0 || j >= state.categories.length) break;
      [state.categories[i], state.categories[j]] = [state.categories[j], state.categories[i]];
      save(); renderAll();
      break;
    }

    case 'backup':
      shareOrDownload(`budget-backup-${todayStr()}.json`, JSON.stringify(state, null, 2), 'application/json');
      break;
    case 'restore': $('#import-file').click(); break;
    case 'export-csv': shareOrDownload(`budget-transactions-${todayStr()}.csv`, makeCSV(), 'text/csv'); break;
    case 'erase-entries':
      if (confirm('למחוק את כל התנועות? הקטגוריות והתכנון יישמרו. אי אפשר לבטל.')) {
        state.entries = []; save(); renderAll(); toast('התנועות נמחקו');
      }
      break;
    case 'reset-all':
      if (confirm('לאפס את האפליקציה? כל הנתונים יימחקו ויוחזרו קטגוריות ברירת המחדל.')) {
        state = defaultState(); save(); renderAll(); toast('האפליקציה אופסה');
      }
      break;
  }
});

$('#overlay').addEventListener('click', closeSheet);

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'search') { ui.search = ev.target.value; renderEntriesList(); }
  if (ev.target.id === 'f-amount') updateEntrySaveState();
  if (ev.target.id === 'f-name' && sheet?.type === 'cat') $('#save-btn').disabled = !ev.target.value.trim();
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'planned-income') {
    state.plannedIncome = Math.max(parseAmount(ev.target.value) || 0, 0);
    save(); renderAll();
  }
  if (ev.target.id === 'month-start') {
    state.monthStartDay = Number(ev.target.value);
    ui.month = currentPeriod();
    save(); renderAll();
    toast(state.monthStartDay === 1 ? 'חודש קלנדרי' : `חודש התקציב: מה-${state.monthStartDay} עד ה-${state.monthStartDay - 1}`);
  }
  if (ev.target.id === 'currency') {
    state.currency = ev.target.value;
    save(); renderAll();
  }
  if (ev.target.id === 'import-file' && ev.target.files[0]) {
    importBackup(ev.target.files[0]);
    ev.target.value = '';
  }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && sheet) closeSheet();
  if (ev.key === 'Enter' && sheet && ev.target.tagName === 'INPUT') {
    ev.target.blur();
    if (sheet.type === 'entry' && !$('#save-btn').disabled) saveEntry();
    if (sheet.type === 'cat' && !$('#save-btn').disabled) saveCategory();
    if (sheet.type === 'rec' && !$('#save-btn').disabled) saveRecurring();
  }
});

// Keep "this month" correct if the app stays open past midnight / month change.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderAll(); syncNow(); } });
window.addEventListener('online', () => syncNow());

/* ---------- Start ---------- */

renderAll();
switchTab('overview');
save();
syncNow();

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update())
      .catch(() => {});
    // A new version took over: reload once so the new code runs (not while a sheet is open).
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded || sheet) return;
      reloaded = true;
      location.reload();
    });
  });
}
