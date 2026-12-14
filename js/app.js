import { state, save, snapshot, restore, replaceAll, backupObject, validateBackup, defaultTypes } from './store.js?v=5';
import { t, applyStaticI18n } from './i18n.js';
import * as U from './util.js?v=5';
import { buildICS, parseICS } from './ics.js?v=5';
import { toCSV, parseCSV } from './csv.js?v=5';
import * as H from './hours.js?v=5';
import { buildPDF } from './pdf.js?v=5';
import { openEditor, PALETTE } from './editor.js?v=5';

const $ = (s, r = document) => r.querySelector(s);
const today = () => U.ymd(new Date());
const MODES = ['month', 'week', 'list'];
const ui = { tab: 'cal', mode: 'month', cursor: today(), paint: null, statsMode: 'month', statsCursor: today(), statsFrom: U.monthStart(today()), statsTo: U.monthEnd(today()), exportScope: 'month', pen: false, sel: null, flash: null };
const COLORS = ['#ff375f', '#ff453a', '#ff9f0a', '#ffd60a', '#30d158', '#2ec4a6', '#64d2ff', '#0a84ff', '#5e5ce6', '#bf5af2', '#ac8e68', '#8e8e93', '#ec4899', '#64748b', '#78716c', '#111827'];
const COLORS_OLD = ['#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef', '#ec4899', '#64748b', '#78716c', '#111827'];
const EMOJIS = ['🌅', '☀️', '🌇', '🌙', '🌃', '⭐', '✂️', '🍽️', '🍷', '🍸', '☕', '🛎️', '🏨', '🧑‍🍳', '📋', '📚', '🎓', '🏥', '🚑', '🚒', '🚌', '✈️', '🏭', '🛒', '💼', '📞', '🏠', '😴', '🌴', '🏖️', '🤒', '🎉', '🎂', '👶', '🏋️', '⚽', '🎯', '❗', '🔁', '💤'];
const typeById = id => state.types.find(x => x.id === id);
const locale = () => (state.settings.lang === 'de' ? 'de-AT' : 'en-GB');
const shiftMin = s => U.durationMin(s.start, s.end, s.breakMin);
const fmtDate = (d, o) => U.parseYmd(d).toLocaleDateString(locale(), o);
const money = v => (state.settings.currency || '€') + ' ' + v.toFixed(2);

function indexByDate() { const m = new Map(); for (const s of state.shifts) { if (!m.has(s.date)) m.set(s.date, []); m.get(s.date).push(s); } for (const a of m.values()) a.sort(sortShifts); return m; }
const sortShifts = (a, b) => (a.start || '').localeCompare(b.start || '') || state.types.indexOf(typeById(a.typeId)) - state.types.indexOf(typeById(b.typeId));
function startOfWeek(d) { const x = U.parseYmd(d); const diff = (x.getDay() - state.settings.weekStart + 7) % 7; return U.addDays(d, -diff); }
function weekdayNames(style = 'short') { const a = []; for (let i = 0; i < 7; i++) a.push(new Date(2024, 0, 1 + ((i + state.settings.weekStart - 1 + 7) % 7)).toLocaleDateString(locale(), { weekday: style })); return a; }
function timeLabel(s) { return s.start && s.end ? s.start + '–' + s.end : t('All day'); }

/* ---------- theme ---------- */
const mq = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const th = state.settings.theme === 'system' ? (mq.matches ? 'dark' : 'light') : state.settings.theme;
  document.documentElement.dataset.theme = th;
  document.documentElement.lang = state.settings.lang;
  $('meta[name=theme-color]').setAttribute('content', th === 'dark' ? '#000000' : '#f2f2f7');
}
mq.addEventListener?.('change', applyTheme);

/* ---------- toast / undo ---------- */
let toastTimer;
function toast(msg, undoSnap) {
  const el = $('#toast'); el.innerHTML = '<span>' + U.esc(msg) + '</span>' + (undoSnap ? '<button data-act="undo">' + t('Undo') + '</button>' : '');
  el.hidden = false; el._snap = undoSnap; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, undoSnap ? 6000 : 2500);
}

/* ---------- sheet ---------- */
let sheetRender = null;
function openSheet(render) { sheetRender = render; $('#overlay').hidden = false; refreshSheet(); }
function refreshSheet() { if (sheetRender) { $('#sheet').innerHTML = sheetRender(); sheetRender.mount?.($('#sheet')); } }
function closeSheet() { $('#overlay').hidden = true; sheetRender = null; $('#sheet').innerHTML = ''; }
$('#overlay').addEventListener('click', e => { if (e.target.id === 'overlay') closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetRender && !document.querySelector('.editor')) closeSheet(); });

/* ---------- data ops ---------- */
function addShift(date, typeId, extra = {}) {
  const ty = typeById(typeId); if (!ty) return null;
  const s = { id: U.uid(), date, typeId, start: ty.allDay ? '' : ty.start, end: ty.allDay ? '' : ty.end, breakMin: ty.allDay ? 0 : (+ty.breakMin || 0), note: '', ...extra };
  state.shifts.push(s); return s;
}
function commit(msg, snap) { save(); render(); if (sheetRender) refreshSheet(); if (msg) toast(msg, snap); }

/* ---------- render ---------- */
function monthTitle() { const d = U.parseYmd(ui.cursor), cur = d.getFullYear() === new Date().getFullYear(); return d.toLocaleDateString(locale(), cur ? { month: 'long' } : { month: 'long', year: 'numeric' }); }
function render() {
  applyTheme(); applyStaticI18n();
  renderTabbar(); renderBanner();
  const main = $('#main'), cal = ui.tab === 'cal';
  document.body.dataset.tab = ui.tab; document.body.classList.toggle('pen', !!ui.pen);
  if (cal) main.innerHTML = calBar() + (ui.mode === 'month' ? renderMonth() : ui.mode === 'week' ? renderWeek() : renderList());
  else if (ui.tab === 'stats') main.innerHTML = renderStats();
  else if (ui.tab === 'share') main.innerHTML = renderSharing();
  else if (ui.tab === 'types') main.innerHTML = renderTypes();
  else main.innerHTML = renderMore();
  $('#title').textContent = cal ? monthTitle() : { stats: t('Reports'), share: t('Sharing'), types: t('Shifts'), more: t('More') }[ui.tab];
  $('#topActions').innerHTML = cal ? '<div class="pill"><button data-act="search" aria-label="' + t('Search') + '">' + ICON.search + '</button><button data-act="picker" aria-label="' + t('Go to month') + '">' + ICON.grid + '</button></div>' : '';
  renderFab();
  if (pop) placePopover();
}

function renderBanner() {
  const s = state.settings, now = Date.now();
  const ch = s.changesSinceBackup || 0;
  const need = state.shifts.length > 0 && now > (s.snoozeUntil || 0) && (s.lastBackup ? (ch > 0 && now - s.lastBackup > 14 * 864e5) : ch >= 15);
  $('#banner').innerHTML = need ? '<div class="banner"><span>💾 ' + t('Your shifts are stored only on this device. Export a backup now and then.') + '</span><span class="row"><button class="btn small" data-act="snooze">' + t('Later') + '</button><button class="btn small primary" data-act="backup">' + t('Backup') + '</button></span></div>' : '';
}

function chipHtml(s) {
  const ty = typeById(s.typeId) || { color: '#888', name: '?', abbr: '?' };
  return '<div class="chip" draggable="true" data-sid="' + s.id + '" style="--c:' + ty.color + ';--fg:' + U.textColor(ty.color) + '"><span class="cn">' + U.esc(ty.name || ty.abbr) + '</span></div>' + (s.start ? '<div class="tchip">' + s.start + '</div>' : '');
}

function paintBar() {
  return '<div class="glabel">' + t('Quick paint') + '</div><div class="paintbar" id="paintbar">' + visTypes().map(ty => '<button class="pchip ' + (ui.paint === ty.id ? 'on' : '') + '" data-act="paint" data-type="' + ty.id + '"><span class="dot" style="--c:' + ty.color + '"></span>' + U.esc(ty.name) + '</button>').join('') +
    '<button class="pchip ' + (ui.paint === 'erase' ? 'on' : '') + '" data-act="paint" data-type="erase">' + t('Erase') + '</button></div>' +
    '<div class="hint">' + (ui.paint ? (ui.paint === 'erase' ? t('Tap days to clear them. Tap Erase again to stop.') : t('Tap days to add/remove this shift. Tap the chip again to stop.')) : t('Pen mode: tap a day for + Shift / + Event, or pick a shift above to paint days quickly.')) + '</div>';
}

function periodSummary(from, to) {
  let min = 0, n = 0; for (const s of state.shifts) if (s.date >= from && s.date <= to) { min += shiftMin(s); n++; }
  return '<div class="summary"><span>' + t('Entries') + ' <b>' + n + '</b></span><span>' + t('Hours') + ' <b>' + U.fmtHours(min) + '</b></span></div>';
}

function renderMonth() {
  const first = U.monthStart(ui.cursor), gs = startOfWeek(first);
  const idx = indexByDate(), evs = eventsByDate(), td = today(), month = first.slice(0, 7);
  let h = '<div class="mpanel"><div class="mhead">' + weekdayNames('narrow').map((w, i) => { const dow = (i + state.settings.weekStart) % 7; return '<div class="wd' + (dow === 0 || dow === 6 ? ' we' : '') + '">' + w + '</div>'; }).join('') + '</div><div class="mgrid">';
  for (let i = 0; i < 42; i++) {
    const d = U.addDays(gs, i), dow = U.parseYmd(d).getDay();
    const cls = ['cell', d.slice(0, 7) !== month ? 'other' : '', d === td ? 'today' : '', (dow === 0 || dow === 6) ? 'weekend' : '', d === ui.sel ? 'sel' : '', d === ui.flash ? 'flash' : ''].filter(Boolean).join(' ');
    const sh = idx.get(d) || [], ev = evs.get(d) || [];
    const items = sh.map(x => chipHtml(x)).concat(ev.map(eventChip));
    h += '<div class="' + cls + '" data-date="' + d + '"><div class="dnum"><span>' + (+d.slice(8)) + '</span></div><div class="chips">' + items.join('') + '</div>' + (state.dayNotes[d] ? '<span class="notedot"></span>' : '') + '</div>';
  }
  h += '</div></div>' + periodSummary(first, U.monthEnd(first)) + (ui.pen ? paintBar() : '') + pdfRow();
  return h;
}

const pdfRow = () => '<div class="row center exprow"><button class="btn small" data-act="print">PDF</button><button class="btn small" data-act="quickexport" data-fmt="csv">' + (ui.mode !== 'week' ? t('Month → CSV') : 'CSV') + '</button></div>';
function renderList() {
  const first = U.monthStart(ui.cursor), dim = U.daysInMonth(first);
  const idx = indexByDate(), evs = eventsByDate(), td = today(), de = state.settings.lang === 'de';
  let h = '<div class="listwrap"><table class="hlist"><thead><tr><th>' + t('Date') + '</th><th>' + t('Shift') + '</th><th>' + t('Start') + '</th><th>' + t('End') + '</th><th class="num">' + t('Break') + '</th><th class="num">' + t('Worked') + '</th></tr></thead><tbody>';
  let totMin = 0, totBrk = 0, wkMin = 0, wkBrk = 0;
  const wkRow = d => '<tr class="wksum"><td colspan="4">' + t('Week total') + ' · ' + (de ? 'KW ' : 'W') + (+H.isoWeekKey(d).slice(6)) + '</td><td class="num">' + (wkBrk ? wkBrk + 'm' : '–') + '</td><td class="num">' + H.hmm(wkMin) + '</td></tr>';
  for (let i = 1; i <= dim; i++) {
    const d = first.slice(0, 8) + U.pad(i), list = idx.get(d) || [];
    const dow = U.parseYmd(d).getDay(), we = dow === 0 || dow === 6;
    const dateCell = '<span class="ld">' + i + '</span> <span class="lw">' + fmtDate(d, { weekday: 'short' }) + '</span>';
    const cls = (d === td ? ' today' : '') + (we ? ' weekend' : '') + (d === ui.flash ? ' flash' : '');
    const evl = evs.get(d) || [];
    if (!list.length && !evl.length) h += '<tr class="lrow empty' + cls + '" data-date="' + d + '"><td class="ldate">' + dateCell + '</td><td class="dim">–</td><td class="dim">–</td><td class="dim">–</td><td class="num dim">–</td><td class="num dim">–</td></tr>';
    list.forEach((s, j) => {
      const ty = typeById(s.typeId) || { color: '#888', name: '?' };
      const timed = !!(s.start && s.end), min = H.workedMin(s);
      h += '<tr class="lrow' + cls + (j ? ' cont' : '') + '" data-date="' + d + '"><td class="ldate">' + (j ? '' : dateCell) + '</td>' +
        '<td class="lshift"><span class="dot" style="--c:' + ty.color + '"></span><span class="ln">' + U.esc(ty.name) + '</span></td>' +
        '<td>' + (timed ? s.start : '–') + '</td><td>' + (timed ? s.end + (H.isOvernight(s) ? '<sup>+1</sup>' : '') : '–') + '</td>' +
        '<td class="num">' + (timed && s.breakMin ? s.breakMin + 'm' : '–') + '</td>' +
        '<td class="num worked">' + (timed ? H.hmm(min) : '<span class="dim">0:00</span>') + '</td></tr>';
      totMin += min; wkMin += min;
      if (timed) { totBrk += +s.breakMin || 0; wkBrk += +s.breakMin || 0; }
    });
    evl.forEach((e, j) => {
      const cont = list.length || j;
      h += '<tr class="lrow ev' + cls + (cont ? ' cont' : '') + '" data-date="' + d + '"><td class="ldate">' + (cont ? '' : dateCell) + '</td><td class="lshift"><span class="dot ev" style="--c:' + (e.color || '#8e8e93') + '"></span><span class="ln">' + U.esc(e.title || t('Event')) + '</span></td><td>' + (e.allDay || !e.start ? '–' : e.start) + '</td><td>' + (e.allDay || !e.end ? '–' : e.end) + '</td><td class="num dim">–</td><td class="num dim evl">' + t('Event') + '</td></tr>';
    });
    if (state.dayNotes[d]) h += '<tr class="lnote" data-date="' + d + '"><td></td><td colspan="5">' + t('Note') + ': ' + U.esc(state.dayNotes[d]) + '</td></tr>';
    if (dow === 0 || i === dim) { h += wkRow(d); wkMin = 0; wkBrk = 0; }
  }
  h += '</tbody><tfoot><tr class="mtotal"><td colspan="4">' + t('Month total') + '</td><td class="num">' + totBrk + 'm</td><td class="num">' + H.hmm(totMin) + '<div class="dec">' + H.dec(totMin, de) + ' h</div></td></tr></tfoot></table></div>';
  h += '<p class="muted small lhint">+1 = ' + t('ends next day') + ' · ' + t('Events never count as hours.') + ' · ' + t('Tap a row to edit that day.') + '</p>';
  return h + pdfRow();
}

function renderWeek() {
  const ws = startOfWeek(ui.cursor), we = U.addDays(ws, 6), idx = indexByDate(), evs = eventsByDate(), td = today();
  let h = '<div class="week">';
  for (let i = 0; i < 7; i++) {
    const d = U.addDays(ws, i), list = idx.get(d) || [], ev = evs.get(d) || [], min = list.reduce((a, s) => a + shiftMin(s), 0);
    h += '<div class="day' + (d === td ? ' today' : '') + (d === ui.flash ? ' flash' : '') + '" data-date="' + d + '"><div class="dhead"><span>' + fmtDate(d, { weekday: 'long', day: 'numeric', month: 'short' }) + '</span><span class="muted small">' + (min ? U.fmtHours(min) : '') + '</span></div>';
    h += list.length || ev.length ? list.map(s => shiftItem(s)).join('') + ev.map(eventItem).join('') : '<div class="muted small none">' + t('No shifts') + '</div>';
    if (state.dayNotes[d]) h += '<div class="daynote">' + U.esc(state.dayNotes[d]) + '</div>';
    h += '</div>';
  }
  return h + '</div>' + periodSummary(ws, we) + pdfRow();
}

function shiftItem(s) {
  const ty = typeById(s.typeId) || { color: '#888', name: '?' };
  const min = shiftMin(s);
  return '<div class="sitem" data-act="editshift" data-sid="' + s.id + '"><div class="badge" style="--c:' + ty.color + ';--fg:' + U.textColor(ty.color) + '">' + U.esc((ty.abbr || ty.name || '?').slice(0, 3)) + '</div><div class="info"><div class="n">' + U.esc(ty.name) + '</div><div class="s">' + timeLabel(s) + (H.isOvernight(s) ? ' (+1)' : '') + (s.breakMin ? ' · ' + t('Break') + ' ' + s.breakMin + 'm' : '') + (min ? ' · ' + U.fmtHours(min) : '') + (s.note ? '\n' + U.esc(s.note) : '') + '</div></div><span class="chev">' + ICON.right + '</span></div>';
}


/* ---------- v5: icons ---------- */
const svg = (inner, w = 22, sw = 2) => '<svg viewBox="0 0 24 24" width="' + w + '" height="' + w + '" fill="none" stroke="currentColor" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
const ICON = {
  search: svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20"/>', 22, 2.2),
  grid: svg('<rect x="3.5" y="4.5" width="17" height="16" rx="3.5"/><path d="M3.5 9.2h17"/><g fill="currentColor" stroke="none"><circle cx="8" cy="13" r="1.2"/><circle cx="12" cy="13" r="1.2"/><circle cx="16" cy="13" r="1.2"/><circle cx="8" cy="16.8" r="1.2"/><circle cx="12" cy="16.8" r="1.2"/><circle cx="16" cy="16.8" r="1.2"/></g>'),
  left: svg('<path d="M14.5 6l-6 6 6 6"/>', 18, 2.4), right: svg('<path d="M9.5 6l6 6-6 6"/>', 18, 2.4),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 17, 2.4), x: svg('<path d="M6 6l12 12M18 6L6 18"/>', 17, 2.6),
  chart: svg('<path d="M5 20v-7M10 20V6M15 20v-9M20 20V9"/>', 24, 2.4),
  people: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2"/><circle cx="16.6" cy="9" r="2.6"/><path d="M15.6 14.3c2.6-.3 4.5 1.4 4.9 4.4"/>', 24),
  badge: svg('<rect x="3.5" y="5" width="17" height="14" rx="3.5"/><path d="M7.5 10h9M7.5 14h5.5"/>', 24),
  more: svg('<circle cx="12" cy="12" r="8.6"/><g fill="currentColor" stroke="none"><circle cx="8" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="16" cy="12" r="1.3"/></g>', 24),
  cal: d => '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="4" width="17" height="16.5" rx="3.6"/><path d="M3.5 8.6h17"/><text x="12" y="17.7" text-anchor="middle" font-size="8.6" font-weight="700" fill="currentColor" stroke="none" font-family="-apple-system,system-ui,sans-serif">' + d + '</text></svg>',
};
const visTypes = () => state.types.filter(x => !x.hidden);
const EVCOLORS = ['#8e8e93', '#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2', '#64d2ff', '#ffd60a'];
function eventsByDate() { const m = new Map(); for (const e of state.events || []) { if (!m.has(e.date)) m.set(e.date, []); m.get(e.date).push(e); } for (const a of m.values()) a.sort((x, y) => (x.allDay ? '' : x.start || '').localeCompare(y.allDay ? '' : y.start || '')); return m; }
const eventChip = e => '<div class="echip" data-eid="' + e.id + '" style="--c:' + (e.color || '#8e8e93') + '"><span class="cn">' + U.esc(e.title || t('Event')) + '</span></div>';
const evTime = e => e.allDay || !e.start ? t('All day') : e.start + (e.end ? '–' + e.end : '');
function eventItem(e) { return '<div class="sitem" data-act="editevent" data-eid="' + e.id + '"><div class="badge ev" style="--c:' + (e.color || '#8e8e93') + '"></div><div class="info"><div class="n">' + U.esc(e.title || t('Event')) + '</div><div class="s">' + evTime(e) + ' · ' + t('Event') + (e.note ? '\n' + U.esc(e.note) : '') + '</div></div><span class="chev">' + ICON.right + '</span></div>'; }
const sheetHead = (title, right = '') => '<div class="shead"><button class="xbtn" data-act="close" aria-label="' + t('Close') + '">' + ICON.x + '</button><h3>' + title + '</h3>' + (right || '<span class="xbtn ghost"></span>') + '</div>';

/* ---------- v5: header bar, tab bar, pen ---------- */
function calBar() {
  const m = k => '<button data-act="mode" data-mode="' + k + '" class="' + (ui.mode === k ? 'on' : '') + '">' + t({ month: 'Month', week: 'Week', list: 'List' }[k]) + '</button>';
  let sub = '';
  if (ui.mode === 'week') { const ws = startOfWeek(ui.cursor), we = U.addDays(ws, 6); sub = '<div class="subperiod">' + fmtDate(ws, { day: 'numeric', month: 'short' }) + ' – ' + fmtDate(we, { day: 'numeric', month: 'short', year: 'numeric' }) + '</div>'; }
  return '<div class="calbar"><div class="seg">' + m('month') + m('week') + m('list') + '</div><div class="navbtns"><button class="nb" data-act="prev" aria-label="' + t('Previous') + '">' + ICON.left + '</button><button class="nb today" data-act="today">' + t('Today') + '</button><button class="nb" data-act="next" aria-label="' + t('Next') + '">' + ICON.right + '</button></div></div>' + sub + demoBanner();
}
function renderTabbar() {
  const tabs = [['cal', ICON.cal(+today().slice(8)), t('Calendar')], ['stats', ICON.chart, t('Reports')], ['share', ICON.people, t('Sharing')], ['types', ICON.badge, t('Shifts')], ['more', ICON.more, t('More')]];
  $('#tabbar').innerHTML = tabs.map(([k, ic, l]) => '<button data-tab="' + k + '" class="' + (ui.tab === k ? 'active' : '') + '"' + (ui.tab === k ? ' aria-current="page"' : '') + '>' + ic + '<span class="tl">' + l + '</span></button>').join('');
}
function renderFab() {
  const on = ui.tab === 'cal';
  const fab = $('#fab'); fab.hidden = !on; fab.classList.toggle('on', !!ui.pen); fab.setAttribute('aria-pressed', ui.pen ? 'true' : 'false'); fab.setAttribute('aria-label', t('Pen'));
  const hint = $('#penHint'); hint.textContent = t('Use the pen to add shifts'); hint.hidden = !(on && !state.settings.penHintSeen && !ui.pen);
}
let pop = null;
function openPopover(date) { pop = { date, stage: 'root' }; ui.sel = date; document.querySelectorAll('#main .sel').forEach(c => c.classList.remove('sel')); document.querySelector('#main [data-date="' + date + '"]')?.classList.add('sel'); placePopover(); }
function closePopover() { pop = null; ui.sel = null; $('#popover').hidden = true; document.querySelectorAll('#main .sel').forEach(c => c.classList.remove('sel')); }
function placePopover() {
  const el = $('#popover'); if (!pop) { el.hidden = true; return; }
  const cell = document.querySelector('#main [data-date="' + pop.date + '"]'); if (!cell) { closePopover(); return; }
  el.innerHTML = pop.stage === 'root'
    ? '<div class="pop2"><button data-act="popshift">' + ICON.plus + ' ' + t('Shift') + '</button><span class="vdiv"></span><button data-act="popevent">' + ICON.plus + ' ' + t('Event') + '</button></div>'
    : '<div class="poplist"><div class="pophead">' + fmtDate(pop.date, { weekday: 'short', day: 'numeric', month: 'short' }) + '</div>' + visTypes().map(ty => '<button data-act="popadd" data-type="' + ty.id + '"><span class="dot" style="--c:' + ty.color + '"></span><span class="pn">' + U.esc(ty.name) + '</span><span class="pt">' + (ty.allDay ? t('All day') : ty.start + '–' + ty.end) + '</span></button>').join('') + '<button data-act="popnew" class="popnew">' + ICON.plus + ' ' + t('New shift…') + '</button></div>';
  el.hidden = false; el.classList.remove('up');
  const r = cell.getBoundingClientRect(), w = Math.min(pop.stage === 'root' ? 232 : 270, innerWidth - 16);
  el.style.width = w + 'px';
  const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  el.style.left = left + 'px'; el.style.setProperty('--ax', Math.max(18, Math.min(w - 18, r.left + r.width / 2 - left)) + 'px');
  const ph = el.offsetHeight, anchor = r.top + 30;
  if (anchor + 10 + ph > innerHeight - 90 && r.top - ph - 10 > 0) { el.classList.add('up'); el.style.top = (r.top + 4 - ph - 10) + 'px'; }
  else el.style.top = (anchor + 10) + 'px';
}
addEventListener('scroll', () => { if (pop) closePopover(); }, { passive: true });
addEventListener('resize', () => { if (pop) placePopover(); });

/* ---------- v5: new shift (editor) ---------- */
function openNewShift(date) {
  openEditor({
    t, mode: 'new', date, color: PALETTE[(state.types.length * 5) % PALETTE.length], start: '09:00', end: '17:00', breakMin: 30, saveAsType: true,
    onSave: v => {
      const snap = snapshot();
      const ty = { id: U.uid(), name: v.title, abbr: v.abbr, emoji: '', color: v.color, allDay: v.allDay, start: v.allDay ? '' : v.start, end: v.allDay ? '' : v.end, breakMin: v.allDay ? 0 : v.breakMin, rate: 0 };
      if (!v.saveAsType) ty.hidden = true; // one-off: kept out of menus, still shown in calendar, list and exports
      state.types.push(ty);
      addShift(v.date, ty.id, { note: v.note });
      if (!state.settings.penHintSeen) state.settings.penHintSeen = true;
      commit(v.saveAsType ? t('Shift type saved and added') : t('Shift added'), snap);
    },
  });
}

/* ---------- v5: events ---------- */
let evDraft = null;
function openEvent(id, date) {
  const ex = id ? state.events.find(x => x.id === id) : null;
  evDraft = ex ? { ...ex } : { id: U.uid(), date: date || ui.cursor, title: '', allDay: true, start: '09:00', end: '10:00', color: EVCOLORS[1], note: '' };
  const ev = evDraft;
  const r = () => sheetHead(ex ? t('Edit event') : t('New event'), '<button class="hbtn" data-act="saveevent">' + t('Save') + '</button>') +
    '<div class="group"><label class="grow"><span>' + t('Title') + '</span><input id="evTitle" type="text" maxlength="60" autocomplete="off" value="' + U.esc(ev.title) + '" placeholder="' + t('e.g. Dentist') + '"></label><label class="grow"><span>' + t('Date') + '</span><input id="evDate" type="date" value="' + ev.date + '"></label></div>' +
    '<div class="group"><label class="grow"><span>' + t('All day') + '</span><input id="evAll" type="checkbox" class="switch"' + (ev.allDay ? ' checked' : '') + '></label><div id="evTimes"' + (ev.allDay ? ' hidden' : '') + '><label class="grow"><span>' + t('Start') + '</span><input id="evStart" type="time" value="' + (ev.start || '') + '"></label><label class="grow"><span>' + t('End') + '</span><input id="evEnd" type="time" value="' + (ev.end || '') + '"></label></div></div>' +
    '<div class="glabel">' + t('Color') + '</div><div class="group pad"><div class="colors">' + EVCOLORS.map(c => '<button type="button" data-evc="' + c + '" style="--c:' + c + '" class="' + (c === ev.color ? 'on' : '') + '"></button>').join('') + '</div></div>' +
    '<div class="group"><label class="grow"><span>' + t('Note') + '</span><input id="evNote" type="text" maxlength="200" autocomplete="off" value="' + U.esc(ev.note || '') + '" placeholder="' + t('Optional') + '"></label></div>' +
    (ex ? '<button class="ed-del" data-act="delevent" data-eid="' + ev.id + '">' + t('Delete event') + '</button>' : '') +
    '<p class="gnote">' + t('Events show in the calendar, list, search and .ics export, but never count as working hours.') + '</p>';
  r.mount = el => {
    $('#evAll', el).addEventListener('change', e => { $('#evTimes', el).hidden = e.target.checked; });
    el.querySelectorAll('[data-evc]').forEach(b => b.addEventListener('click', () => { ev.color = b.dataset.evc; el.querySelectorAll('[data-evc]').forEach(x => x.classList.toggle('on', x === b)); }));
  };
  openSheet(r);
}
function saveEvent() {
  const ev = evDraft; if (!ev) return;
  ev.title = $('#evTitle').value.trim() || t('Event'); ev.date = $('#evDate').value; ev.allDay = $('#evAll').checked; ev.note = $('#evNote').value.trim();
  if (!ev.date) return alert(t('Please choose a date.'));
  if (!ev.allDay) { ev.start = $('#evStart').value; ev.end = $('#evEnd').value; if (!ev.start) return alert(t('Please enter a start time.')); }
  const snap = snapshot(); const i = state.events.findIndex(x => x.id === ev.id);
  if (i >= 0) state.events[i] = { ...ev }; else state.events.push({ ...ev });
  closeSheet(); commit(t('Event saved'), snap);
}

/* ---------- v5: search ---------- */
function searchHay(date, ...parts) {
  const d = U.parseYmd(date), dd = U.pad(d.getDate()), mm = U.pad(d.getMonth() + 1);
  return [...parts, date, dd + '.' + mm + '.' + d.getFullYear(), d.getDate() + '.' + (d.getMonth() + 1) + '.', dd + '.' + mm + '.', mm + '/' + dd,
    d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })].join(' ').toLowerCase();
}
function searchResults(q) {
  const toks = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!toks.length) return '<p class="gnote center">' + t('Search shifts, events and notes by name, note or date (e.g. "night", "24.12", "December").') + '</p>';
  const items = [];
  for (const s of state.shifts) { const ty = typeById(s.typeId) || { name: '?', color: '#888' }; items.push({ date: s.date, kind: t('Shift'), title: ty.name, sub: timeLabel(s) + (s.note ? ' · ' + s.note : ''), color: ty.color, hay: searchHay(s.date, ty.name, ty.abbr, s.note, s.start, 'shift dienst') }); }
  for (const e of state.events || []) items.push({ date: e.date, kind: t('Event'), title: e.title, sub: evTime(e) + (e.note ? ' · ' + e.note : ''), color: e.color, hay: searchHay(e.date, e.title, e.note, 'event termin') });
  for (const [d, n] of Object.entries(state.dayNotes || {})) items.push({ date: d, kind: t('Note'), title: n, sub: '', color: '#8e8e93', hay: searchHay(d, n, 'note notiz') });
  const hits = items.filter(it => toks.every(k => it.hay.includes(k))).sort((a, b) => a.date.localeCompare(b.date));
  if (!hits.length) return '<p class="gnote center">' + t('No results') + '</p>';
  return '<div class="group">' + hits.slice(0, 80).map(it => '<button class="sres" data-act="gotodate" data-date="' + it.date + '"><span class="dot" style="--c:' + it.color + '"></span><span class="sr-main"><b>' + U.esc(it.title) + '</b><small>' + fmtDate(it.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + it.kind + (it.sub ? ' · ' + U.esc(it.sub) : '') + '</small></span>' + ICON.right + '</button>').join('') + '</div>' + (hits.length > 80 ? '<p class="gnote center">+' + (hits.length - 80) + '</p>' : '');
}
function openSearch() {
  let q = '';
  const r = () => sheetHead(t('Search'), '<button class="hbtn" data-act="close">' + t('Done') + '</button>') + '<div class="searchbox">' + ICON.search + '<input id="sq" type="search" enterkeyhint="search" autocomplete="off" placeholder="' + t('Shifts, events, notes, dates…') + '" value="' + U.esc(q) + '"></div><div id="sres">' + searchResults(q) + '</div>';
  r.mount = el => { const inp = $('#sq', el); inp.addEventListener('input', () => { q = inp.value; $('#sres', el).innerHTML = searchResults(q); }); setTimeout(() => inp.focus(), 60); };
  openSheet(r);
}

/* ---------- v5: month picker ---------- */
function openPicker() {
  let y = +ui.cursor.slice(0, 4);
  const r = () => {
    const curYm = ui.cursor.slice(0, 7), nowYm = today().slice(0, 7);
    const m = k => '<button data-act="mode" data-mode="' + k + '" class="' + (ui.mode === k ? 'on' : '') + '">' + t({ month: 'Month', week: 'Week', list: 'List' }[k]) + '</button>';
    return sheetHead(t('Go to month'), '<button class="hbtn" data-act="close">' + t('Done') + '</button>') +
      '<div class="yearrow"><button class="nb" data-py="-1" aria-label="' + t('Previous') + '">' + ICON.left + '</button><b>' + y + '</b><button class="nb" data-py="1" aria-label="' + t('Next') + '">' + ICON.right + '</button></div>' +
      '<div class="months">' + Array.from({ length: 12 }, (_, i) => { const ym = y + '-' + U.pad(i + 1); return '<button data-act="pickmonth" data-ym="' + ym + '" class="' + (ym === curYm ? 'on' : '') + (ym === nowYm ? ' now' : '') + '">' + new Date(y, i, 1).toLocaleDateString(locale(), { month: 'short' }) + '</button>'; }).join('') + '</div>' +
      '<div class="glabel">' + t('View') + '</div><div class="seg wide">' + m('month') + m('week') + m('list') + '</div>' +
      '<button class="btn wide" style="margin-top:16px" data-act="picktoday">' + t('Today') + '</button>';
  };
  r.mount = el => el.querySelectorAll('[data-py]').forEach(b => b.addEventListener('click', () => { y += +b.dataset.py; refreshSheet(); }));
  openSheet(r);
}
function flashDate(d) { ui.flash = d; render(); setTimeout(() => { ui.flash = null; document.querySelectorAll('#main .flash').forEach(x => x.classList.remove('flash')); }, 2600); }

/* ---------- v5: sharing tab ---------- */
function renderSharing() {
  const s = state.settings, opt = (v, cur, l) => '<option value="' + v + '" ' + (String(v) === String(cur) ? 'selected' : '') + '>' + l + '</option>';
  return '<div class="card"><h2>' + t('Export & share') + '</h2><p class="muted small top0">' + t('Files open the iPhone share sheet: save to Files, AirDrop, Mail or print.') + '</p><label class="f">' + t('Range') + '</label><select id="xScope">' + opt('month', ui.exportScope, t('Month shown in calendar') + ' (' + fmtDate(ui.cursor, { month: 'long', year: 'numeric' }) + ')') + opt('future', ui.exportScope, t('From today on')) + opt('all', ui.exportScope, t('All shifts')) + '</select>' +
    '<div class="btngrid"><button class="btn primary" data-act="export" data-fmt="ics">' + t('Calendar (.ics)') + '</button><button class="btn" data-act="export" data-fmt="csv">CSV</button><button class="btn" data-act="print">PDF</button></div>' +
    '<p class="muted small">' + t('On iPhone: open the .ics file (Files app or share sheet) and choose “Add All” to put the shifts into Apple Calendar. Tip: export only new months – importing the same shifts twice into Apple Calendar can create duplicates.') + '</p></div>' +
    '<div class="card"><h2>' + t('Import') + '</h2><p class="muted small top0">' + t('Import shifts from a .ics calendar file or a CSV (columns: date, type, start, end, break_min, note). Unknown shift names become new shift types. A .json file restores a full backup.') + '</p><button class="btn" data-act="import">' + t('Choose file…') + '</button></div>' +
    '<div class="card"><h2>' + t('Backup') + '</h2><p class="muted small top0">' + t('All data is stored only in this browser on this device. Export a backup regularly (e.g. to iCloud Drive) – deleting Safari website data or the home-screen app deletes your shifts.') + '<br>' + t('Last backup') + ': <b>' + (s.lastBackup ? new Date(s.lastBackup).toLocaleString(locale()) : t('never')) + '</b></p><div class="btngrid two"><button class="btn primary" data-act="backup">' + t('Export backup (.json)') + '</button><button class="btn" data-act="import">' + t('Restore backup…') + '</button></div></div>';
}

/* ---------- day sheet ---------- */
function openDay(date) {
  const r = () => {
    const list = state.shifts.filter(s => s.date === date).sort(sortShifts), evs = eventsByDate().get(date) || [];
    const min = list.reduce((a, s) => a + shiftMin(s), 0);
    return sheetHead(fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' }), '<button class="hbtn" data-act="close">' + t('Done') + '</button>') +
      '<p class="sub center">' + fmtDate(date, { year: 'numeric' }) + (min ? ' · ' + t('Worked') + ' ' + U.fmtHours(min) : '') + '</p>' +
      (list.length || evs.length ? '<div class="group">' + list.map(shiftItem).join('') + evs.map(eventItem).join('') + '</div>' : '<div class="empty">' + t('Nothing planned') + '</div>') +
      '<div class="btngrid two"><button class="btn primary" data-act="newshift" data-date="' + date + '">' + ICON.plus + ' ' + t('Shift') + '</button><button class="btn" data-act="newevent" data-date="' + date + '">' + ICON.plus + ' ' + t('Event') + '</button></div>' +
      '<div class="glabel">' + t('Quick add') + '</div><div class="paintbar">' + visTypes().map(ty => '<button class="pchip" data-act="addtype" data-type="' + ty.id + '" data-date="' + date + '"><span class="dot" style="--c:' + ty.color + '"></span>' + U.esc(ty.name) + '</button>').join('') + '</div>' +
      '<div class="glabel">' + t('Day note') + '</div><textarea id="dayNote" placeholder="' + t('e.g. team meeting, swap with Anna…') + '">' + U.esc(state.dayNotes[date] || '') + '</textarea>';
  };
  r.mount = el => { const ta = $('#dayNote', el); ta.addEventListener('change', () => { const v = ta.value.trim(); if (v) state.dayNotes[date] = v; else delete state.dayNotes[date]; save(); render(); }); };
  openSheet(r);
}

/* ---------- shift editor ---------- */
function openShift(id) {
  const s = state.shifts.find(x => x.id === id); if (!s) return;
  const ty = typeById(s.typeId) || { name: '?', abbr: '?', color: '#888' };
  const timed = !!(s.start && s.end);
  openEditor({
    t, mode: 'edit', date: s.date, title: ty.name, abbr: ty.abbr, color: ty.color, start: timed ? s.start : (ty.start || '09:00'), end: timed ? s.end : (ty.end || '17:00'), breakMin: timed ? s.breakMin : 0, note: s.note, allDay: !timed, typeId: s.typeId,
    types: state.types.filter(x => !x.hidden || x.id === s.typeId),
    onSave: v => { const snap = snapshot(); Object.assign(s, { typeId: v.typeId, date: v.date, start: v.allDay ? '' : v.start, end: v.allDay ? '' : v.end, breakMin: v.allDay ? 0 : v.breakMin, note: v.note }); commit(t('Saved'), snap); },
    onDelete: () => { const snap = snapshot(); state.shifts = state.shifts.filter(x => x !== s); commit(t('Shift deleted'), snap); },
    onCopy: (d, v) => { const snap = snapshot(); state.shifts.push({ id: U.uid(), date: d, typeId: v.typeId, start: v.allDay ? '' : v.start, end: v.allDay ? '' : v.end, breakMin: v.allDay ? 0 : v.breakMin, note: v.note }); commit(t('Copied to') + ' ' + fmtDate(d, { day: 'numeric', month: 'short' }), snap); },
  });
}


/* ---------- types ---------- */
function renderTypes() {
  const vt = visTypes(), up = svg('<path d="M6 15l6-6 6 6"/>', 18, 2.4), dn = svg('<path d="M6 9l6 6 6-6"/>', 18, 2.4);
  let h = '<div class="glabel">' + t('Shift types') + '</div><div class="group">' + vt.map((ty, i) => '<div class="sitem" data-act="edittype" data-tid="' + ty.id + '"><div class="badge" style="--c:' + ty.color + ';--fg:' + U.textColor(ty.color) + '">' + U.esc((ty.abbr || ty.name || '').slice(0, 3)) + '</div><div class="info"><div class="n">' + U.esc(ty.name) + '</div><div class="s">' + (ty.allDay ? t('All day') : ty.start + '–' + ty.end + (ty.breakMin ? ' · ' + t('Break') + ' ' + ty.breakMin + 'm' : '') + ' · ' + U.fmtHours(U.durationMin(ty.start, ty.end, ty.breakMin))) + (ty.rate ? ' · ' + money(+ty.rate) + '/h' : '') + '</div></div>' +
    '<span class="mv"><button class="ibtn" aria-label="up" data-act="movetype" data-tid="' + ty.id + '" data-dir="-1" ' + (i === 0 ? 'disabled' : '') + '>' + up + '</button><button class="ibtn" aria-label="down" data-act="movetype" data-tid="' + ty.id + '" data-dir="1" ' + (i === vt.length - 1 ? 'disabled' : '') + '>' + dn + '</button></span></div>').join('') + '</div>';
  h += '<button class="btn primary wide" data-act="newtype">' + ICON.plus + ' ' + t('New shift type') + '</button>';
  const oneOff = state.types.length - vt.length;
  if (oneOff) h += '<p class="gnote">' + t('One-off shifts (not saved as types)') + ': ' + oneOff + '</p>';
  h += '<div class="card"><h2>' + t('Rotations') + '</h2><p class="muted small top0">' + t('Define a repeating pattern (e.g. 2 early, 2 late, 3 off) and fill your calendar for months in advance.') + '</p>' +
    (state.rotations.length ? '<div class="group inset">' + state.rotations.map(r => '<div class="sitem"><div class="info"><div class="n">' + U.esc(r.name) + '</div><div class="s">' + r.pattern.map(p => (typeById(p) || {}).abbr || '–').join(' ') + ' (' + r.pattern.length + ' ' + t('days') + ')</div></div><button class="btn small" data-act="rotation" data-rid="' + r.id + '">' + t('Apply') + '</button><button class="ibtn" aria-label="delete" data-act="delrotation" data-rid="' + r.id + '">' + ICON.x + '</button></div>').join('') + '</div>' : '') +
    '<button class="btn wide" data-act="rotation">' + ICON.plus + ' ' + t('New rotation') + '</button></div>';
  return h;
}

function openType(id) {
  const ex = id ? typeById(id) : null;
  const ty = ex ? { ...ex } : { id: U.uid(), name: '', abbr: '', emoji: '⭐', color: PALETTE[(state.types.length * 5) % PALETTE.length], allDay: false, start: '09:00', end: '17:00', breakMin: 30, rate: 0 };
  const r = () => sheetHead(ex ? t('Edit shift type') : t('New shift type'), '<button class="hbtn" data-act="savetype" data-tid="' + ty.id + '">' + t('Save') + '</button>') +
    '<div class="two"><div><label class="f">' + t('Name') + '</label><input type="text" id="tName" maxlength="30" value="' + U.esc(ty.name) + '" placeholder="' + t('e.g. Early') + '"></div><div><label class="f">' + t('Short label') + '</label><input type="text" id="tAbbr" maxlength="4" value="' + U.esc(ty.abbr) + '" placeholder="E"></div></div>' +
    '<label class="f"><input type="checkbox" id="tAll" ' + (ty.allDay ? 'checked' : '') + '> ' + t('All-day entry (day off, vacation, sick…)') + '</label>' +
    '<div class="three" id="tTimes"><div><label class="f">' + t('Start') + '</label><input type="time" id="tStart" value="' + (ty.start || '') + '"></div><div><label class="f">' + t('End') + '</label><input type="time" id="tEnd" value="' + (ty.end || '') + '"></div><div><label class="f">' + t('Break (min)') + '</label><input type="number" id="tBreak" min="0" step="5" value="' + (ty.breakMin || 0) + '"></div></div>' +
    '<label class="f">' + t('Hourly rate (optional, for pay stats)') + '</label><input type="number" id="tRate" min="0" step="0.01" value="' + (ty.rate || '') + '">' +
    '<label class="f">' + t('Color') + '</label><div class="colors">' + COLORS.map(c => '<button type="button" data-color="' + c + '" style="--c:' + c + '" class="' + (c === ty.color ? 'on' : '') + '"></button>').join('') + '<input type="color" id="tColor" value="' + ty.color + '" style="width:44px;height:30px;padding:0;border:0;background:none"></div>' +
    '<label class="f">' + t('Icon') + '</label><input type="text" id="tEmoji" maxlength="8" value="' + U.esc(ty.emoji || '') + '" style="width:80px;text-align:center;font-size:1.3rem"><div class="emojis">' + EMOJIS.map(e => '<button type="button" data-emoji="' + e + '" class="' + (e === ty.emoji ? 'on' : '') + '">' + e + '</button>').join('') + '</div>' +
    '<div class="actions">' + (ex ? '<button class="btn danger" data-act="deltype" data-tid="' + ty.id + '">' + t('Delete') + '</button><span style="flex:1"></span>' : '') + '<button class="btn" data-act="close">' + t('Cancel') + '</button><button class="btn primary" data-act="savetype" data-tid="' + ty.id + '">' + t('Save') + '</button></div>';
  r.mount = el => {
    const syncAll = () => { $('#tTimes', el).style.display = $('#tAll', el).checked ? 'none' : ''; };
    $('#tAll', el).addEventListener('change', syncAll); syncAll();
    el.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => { el.querySelectorAll('[data-color]').forEach(x => x.classList.remove('on')); b.classList.add('on'); $('#tColor', el).value = b.dataset.color; }));
    el.querySelectorAll('[data-emoji]').forEach(b => b.addEventListener('click', () => { el.querySelectorAll('[data-emoji]').forEach(x => x.classList.remove('on')); b.classList.add('on'); $('#tEmoji', el).value = b.dataset.emoji; }));
    $('#tName', el).addEventListener('input', e => { if (!ex && !$('#tAbbr', el).dataset.touched) $('#tAbbr', el).value = e.target.value.slice(0, 1).toUpperCase(); });
    $('#tAbbr', el).addEventListener('input', e => { e.target.dataset.touched = '1'; });
  };
  openSheet(r);
}

function saveType(id) {
  const name = $('#tName').value.trim(); if (!name) { alert(t('Please enter a name.')); return; }
  const allDay = $('#tAll').checked, start = $('#tStart').value, end = $('#tEnd').value;
  if (!allDay && (!start || !end)) { alert(t('Please enter start and end time (or mark as all-day).')); return; }
  const ty = { id, name, abbr: $('#tAbbr').value.trim() || name.slice(0, 1).toUpperCase(), emoji: $('#tEmoji').value.trim(), color: $('#tColor').value, allDay, start: allDay ? '' : start, end: allDay ? '' : end, breakMin: allDay ? 0 : Math.max(0, parseInt($('#tBreak').value, 10) || 0), rate: Math.max(0, parseFloat($('#tRate').value) || 0) };
  const i = state.types.findIndex(x => x.id === id);
  if (i >= 0) {
    const old = state.types[i];
    const changedTimes = old.start !== ty.start || old.end !== ty.end || old.breakMin !== ty.breakMin;
    state.types[i] = ty;
    if (changedTimes) {
      const fut = state.shifts.filter(s => s.typeId === id && s.date >= today() && s.start === old.start && s.end === old.end);
      if (fut.length && confirm(t('Update times of upcoming shifts of this type?') + ' (' + fut.length + ')')) fut.forEach(s => { s.start = ty.start; s.end = ty.end; s.breakMin = ty.breakMin; });
    }
  } else state.types.push(ty);
  closeSheet(); commit(t('Saved'));
}

/* ---------- rotations ---------- */
function openRotation(rid) {
  const ex = rid ? state.rotations.find(r => r.id === rid) : null;
  const rot = { id: ex?.id || U.uid(), name: ex?.name || '', pattern: ex ? [...ex.pattern] : [] };
  let from = today(), until = U.addDays(today(), 7 * 13 - 1);
  const pat = () => rot.pattern.length ? rot.pattern.map(p => { const ty = typeById(p); return ty ? '<span style="--c:' + ty.color + ';--fg:' + U.textColor(ty.color) + '">' + (ty.emoji || '') + U.esc(ty.abbr) + '</span>' : '<span style="--c:var(--card2);--fg:var(--muted)">' + t('off') + '</span>'; }).join('') : '<span class="muted small" style="background:none">' + t('Tap shifts below to build the pattern, one entry per day.') + '</span>';
  const r = () => sheetHead(ex ? t('Apply rotation') : t('New rotation')) +
    '<label class="f">' + t('Name') + '</label><input type="text" id="rName" value="' + U.esc(rot.name) + '" placeholder="' + t('e.g. 2-2-3') + '">' +
    '<label class="f">' + t('Pattern') + ' (' + rot.pattern.length + ' ' + t('days') + ')</label><div class="pattern" id="rPat">' + pat() + '</div>' +
    '<div class="paintbar">' + visTypes().map(ty => '<button class="pchip" data-rp="' + ty.id + '"><span class="dot" style="--c:' + ty.color + '"></span>' + (ty.emoji || '') + ' ' + U.esc(ty.abbr) + '</button>').join('') + '<button class="pchip" data-rp="">' + t('off') + '</button><button class="pchip" data-rp="back">⌫</button></div>' +
    '<div class="two"><div><label class="f">' + t('From') + '</label><input type="date" id="rFrom" value="' + from + '"></div><div><label class="f">' + t('Until') + '</label><input type="date" id="rUntil" value="' + until + '"></div></div>' +
    '<label class="f"><input type="checkbox" id="rReplace" checked> ' + t('Replace existing shifts in this range') + '</label>' +
    '<div class="actions"><button class="btn" data-act="close">' + t('Cancel') + '</button><button class="btn" id="rSave">' + t('Save pattern') + '</button><button class="btn primary" id="rApply">' + t('Apply') + '</button></div>';
  r.mount = el => {
    el.querySelectorAll('[data-rp]').forEach(b => b.addEventListener('click', () => { rot.name = $('#rName').value; from = $('#rFrom').value; until = $('#rUntil').value; if (b.dataset.rp === 'back') rot.pattern.pop(); else rot.pattern.push(b.dataset.rp || null); refreshSheet(); }));
    const persist = () => { rot.name = $('#rName').value.trim() || rot.pattern.map(p => (typeById(p) || {}).abbr || '-').join(''); const i = state.rotations.findIndex(x => x.id === rot.id); if (i >= 0) state.rotations[i] = rot; else state.rotations.push(rot); };
    $('#rSave', el).addEventListener('click', () => { if (!rot.pattern.length) return alert(t('Pattern is empty.')); persist(); closeSheet(); commit(t('Saved')); });
    $('#rApply', el).addEventListener('click', () => {
      if (!rot.pattern.length) return alert(t('Pattern is empty.'));
      const f = $('#rFrom').value, u = $('#rUntil').value; if (!f || !u || u < f) return alert(t('Check the date range.'));
      const days = Math.round((U.parseYmd(u) - U.parseYmd(f)) / 864e5) + 1; if (days > 1100) return alert(t('Maximum is 3 years.'));
      const snap = snapshot(); persist();
      if ($('#rReplace').checked) state.shifts = state.shifts.filter(s => s.date < f || s.date > u);
      let n = 0; for (let i = 0; i < days; i++) { const p = rot.pattern[i % rot.pattern.length]; if (p && addShift(U.addDays(f, i), p)) n++; }
      closeSheet(); ui.tab = 'cal'; ui.cursor = f; commit(n + ' ' + t('shifts added'), snap);
    });
  };
  openSheet(r);
}

/* ---------- stats ---------- */
function statsRange() {
  if (ui.statsMode === 'month') return [U.monthStart(ui.statsCursor), U.monthEnd(ui.statsCursor), fmtDate(ui.statsCursor, { month: 'long', year: 'numeric' })];
  if (ui.statsMode === 'year') { const y = ui.statsCursor.slice(0, 4); return [y + '-01-01', y + '-12-31', y]; }
  return [ui.statsFrom, ui.statsTo, ''];
}
function renderStats() {
  const [from, to, label] = statsRange();
  const rows = new Map(state.types.map(ty => [ty.id, { ty, n: 0, min: 0, pay: 0 }]));
  for (const s of state.shifts) if (s.date >= from && s.date <= to) { const r = rows.get(s.typeId); if (!r) continue; const m = shiftMin(s); r.n++; r.min += m; r.pay += m / 60 * (+r.ty.rate || 0); }
  const list = [...rows.values()].filter(r => !r.ty.hidden || r.n), tot = list.reduce((a, r) => ({ n: a.n + r.n, min: a.min + r.min, pay: a.pay + r.pay }), { n: 0, min: 0, pay: 0 });
  const maxMin = Math.max(1, ...list.map(r => r.min || r.n)); const anyPay = list.some(r => r.ty.rate);
  let h = '<div class="card"><div class="row spread"><div class="seg"><button data-act="smode" data-m="month" class="' + (ui.statsMode === 'month' ? 'on' : '') + '">' + t('Month') + '</button><button data-act="smode" data-m="year" class="' + (ui.statsMode === 'year' ? 'on' : '') + '">' + t('Year') + '</button><button data-act="smode" data-m="custom" class="' + (ui.statsMode === 'custom' ? 'on' : '') + '">' + t('Custom') + '</button></div>';
  h += ui.statsMode !== 'custom' ? '<div class="row nowrap"><button class="nb" data-act="sprev" aria-label="' + t('Previous') + '">' + ICON.left + '</button><b class="plabel">' + label + '</b><button class="nb" data-act="snext" aria-label="' + t('Next') + '">' + ICON.right + '</button></div>' : '';
  h += '</div>' + (ui.statsMode === 'custom' ? '<div class="two"><div><label class="f">' + t('From') + '</label><input type="date" id="sFrom" value="' + from + '"></div><div><label class="f">' + t('Until') + '</label><input type="date" id="sTo" value="' + to + '"></div></div>' : '') + '</div>';
  let brk = 0; for (const s of state.shifts) if (s.date >= from && s.date <= to && s.start && s.end) brk += +s.breakMin || 0;
  h += '<div class="tiles"><div><small>' + t('Worked') + '</small><b>' + H.hmm(tot.min) + '</b><span>' + H.dec(tot.min, state.settings.lang === 'de') + ' h</span></div><div><small>' + t('Entries') + '</small><b>' + tot.n + '</b><span>' + t('shifts') + '</span></div><div><small>' + t('Break') + '</small><b>' + brk + '</b><span>min</span></div></div>';
  h += '<div class="card"><table class="stats"><thead><tr><th>' + t('Type') + '</th><th>' + t('Count') + '</th><th>' + t('Hours') + '</th>' + (anyPay ? '<th>' + t('Pay') + '</th>' : '') + '</tr></thead><tbody>';
  h += list.map(r => '<tr><td><span class="dot" style="--c:' + r.ty.color + '"></span> ' + U.esc(r.ty.name) + '<div class="bar" style="--c:' + r.ty.color + ';width:' + Math.round((r.min || r.n) / maxMin * 100) + '%"></div></td><td>' + r.n + '</td><td>' + (r.ty.allDay ? '–' : U.hoursDec(r.min).toFixed(2)) + '</td>' + (anyPay ? '<td>' + (r.ty.rate ? money(r.pay) : '–') + '</td>' : '') + '</tr>').join('');
  h += '</tbody><tfoot><tr><td>' + t('Total') + '</td><td>' + tot.n + '</td><td>' + U.hoursDec(tot.min).toFixed(2) + '</td>' + (anyPay ? '<td>' + money(tot.pay) + '</td>' : '') + '</tr></tfoot></table></div>';
  const target = +state.settings.targetHours || 0;
  if (target && ui.statsMode !== 'custom') {
    const tgt = ui.statsMode === 'year' ? target * 12 : target, diff = U.hoursDec(tot.min) - tgt;
    h += '<div class="card"><h2>' + t('Target vs. worked') + '</h2><div class="summary" style="justify-content:flex-start"><span>' + t('Target') + ': <b>' + tgt.toFixed(2) + ' h</b></span><span>' + t('Worked') + ': <b>' + U.hoursDec(tot.min).toFixed(2) + ' h</b></span><span>' + (diff >= 0 ? t('Overtime') : t('Missing')) + ': <b>' + Math.abs(diff).toFixed(2) + ' h</b></span></div></div>';
  } else h += '<p class="muted small">' + t('Tip: set monthly target hours in More → Settings to see overtime.') + '</p>';
  h += '<div class="card"><h2>' + (ui.statsMode === 'month' ? t('Month report') : t('Export this range')) + '</h2><p class="muted small top0">' + (ui.statsMode === 'month' ? t('Every day with times, breaks, week totals and the month total.') : U.esc(label || (from + ' – ' + to))) + '</p><div class="btngrid">' + (ui.statsMode === 'month' ? '<button class="btn primary" data-act="reportpdf">PDF</button>' : '') + '<button class="btn" data-act="exportrange" data-fmt="csv">CSV</button><button class="btn" data-act="exportrange" data-fmt="ics">.ics</button></div></div>';
  return h;
}


/* ---------- demo data ---------- */
function monthHasShifts(cursor = ui.cursor) { const f = U.monthStart(cursor), e = U.monthEnd(cursor); return state.shifts.some(s => s.date >= f && s.date <= e); }
function demoBanner() {
  if (monthHasShifts()) return '';
  return '<div class="demobar"><div><b>' + t('No shifts in this month yet') + '</b><div class="muted small">' + t('Load example shifts to see how the list, hours and exports look.') + '</div></div><button class="btn primary" data-act="loaddemo">' + t('Load demo') + '</button></div>';
}
function findType(names, pred) { return state.types.find(ty => names.includes((ty.name || '').toLowerCase())) || state.types.find(pred); }
function loadDemo() {
  const f = U.monthStart(ui.cursor), dim = U.daysInMonth(f);
  const existing = state.shifts.filter(s => s.date >= f && s.date <= U.monthEnd(f));
  if (existing.length && !confirm(t('This month already has shifts. Add the demo shifts to it? Your existing shifts stay unchanged.'))) return;
  const morning = findType(['early', 'früh'], ty => !ty.allDay && ty.start && ty.start < '11:00');
  const afternoon = findType(['late', 'spät'], ty => !ty.allDay && ty.start >= '12:00' && ty.start < '19:00');
  const night = findType(['night', 'nacht'], ty => !ty.allDay && ty.start >= '19:00');
  const off = findType(['day off', 'frei'], ty => ty.allDay);
  const split = findType(['split', 'teildienst'], () => false);
  const mk = (d, ty, start, end, brk) => ({ id: U.uid(), date: f.slice(0, 8) + U.pad(d), typeId: ty.id, start: start ?? ty.start, end: end ?? ty.end, breakMin: brk, note: '', demo: true });
  const add = [];
  // 5 days on / 2 off: 2 mornings, 2 afternoons, 1 night, 2 days off; one split shift in the middle of the month
  const pattern = ['M', 'M', 'A', 'A', 'N', 'O', 'O'];
  const firstDow = U.parseYmd(f).getDay();
  const offset = (firstDow + 6) % 7; // start pattern on Monday
  for (let d = 1; d <= dim; d++) {
    const k = pattern[(d - 1 + offset) % 7];
    if (existing.some(s => s.date === f.slice(0, 8) + U.pad(d))) continue; // never touch days that already have shifts
    if (k === 'M' && morning) add.push(mk(d, morning, '07:00', '15:00', 30));
    else if (k === 'A' && afternoon) add.push(mk(d, afternoon, '14:00', '22:00', 30));
    else if (k === 'N' && night) add.push(mk(d, night, '22:00', '06:00', 45));
    else if (k === 'O' && off) add.push(mk(d, off, '', '', 0));
  }
  if (split) { const mid = Math.min(dim, 15); const i = add.findIndex(s => s.date === f.slice(0, 8) + U.pad(mid) && s.typeId !== off?.id); if (i >= 0) add[i] = mk(mid, split, '10:00', '14:00', 0); else if (!existing.some(s => s.date === f.slice(0, 8) + U.pad(mid))) add.push(mk(mid, split, '10:00', '14:00', 0)); }
  if (!add.length) return toast(t('Nothing to add'));
  const snap = snapshot();
  state.shifts.push(...add);
  commit(t('Demo loaded') + ': ' + add.length, snap);
}
function removeDemo() {
  const n = state.shifts.filter(s => s.demo).length;
  if (!n) return toast(t('No demo data'));
  if (!confirm(t('Remove the demo shifts? Your own shifts stay unchanged.') + ' (' + n + ')')) return;
  const snap = snapshot();
  state.shifts = state.shifts.filter(s => !s.demo);
  commit(t('Demo data removed'), snap);
}
/* ---------- more ---------- */
function renderMore() {
  const s = state.settings, opt = (v, cur, l) => '<option value="' + v + '" ' + (String(v) === String(cur) ? 'selected' : '') + '>' + l + '</option>';
  const row = (label, ctl) => '<label class="grow"><span>' + label + '</span>' + ctl + '</label>';
  return '<div class="card"><h2>' + t('Demo data') + '</h2><p class="muted small top0">' + t('Fills the month shown in the calendar with example shifts (marked as demo). Your own shifts are never deleted.') + ' (' + fmtDate(ui.cursor, { month: 'long', year: 'numeric' }) + ')</p><div class="btngrid two"><button class="btn primary" data-act="loaddemo">' + t('Load demo') + '</button>' + (state.shifts.some(x => x.demo) ? '<button class="btn danger" data-act="removedemo">' + t('Remove demo data') + '</button>' : '') + '</div></div>' +
    '<div class="glabel">' + t('Settings') + '</div><div class="group">' +
    row(t('Appearance'), '<select data-set="theme">' + opt('system', s.theme, t('System')) + opt('light', s.theme, t('Light')) + opt('dark', s.theme, t('Dark')) + '</select>') +
    row(t('Language'), '<select data-set="lang">' + opt('en', s.lang, 'English') + opt('de', s.lang, 'Deutsch') + '</select>') +
    row(t('Week starts on'), '<select data-set="weekStart">' + opt(0, s.weekStart, t('Sunday')) + opt(1, s.weekStart, t('Monday')) + '</select>') +
    row(t('Default calendar view'), '<select data-set="defaultMode">' + opt('list', s.defaultMode || 'list', t('List')) + opt('month', s.defaultMode || 'list', t('Month')) + opt('week', s.defaultMode || 'list', t('Week')) + '</select>') +
    row(t('Time zone for .ics'), '<select data-set="tz">' + ['Europe/Vienna', 'Europe/Berlin', 'Europe/Zurich', 'Europe/Rome', 'Europe/Paris', 'Europe/Amsterdam'].map(z => opt(z, s.tz, z)).join('') + opt('floating', s.tz, t('Floating (device local time)')) + '</select>') +
    row(t('Monthly target hours'), '<input type="number" min="0" step="0.5" inputmode="decimal" data-set="targetHours" value="' + (s.targetHours || '') + '" placeholder="0">') +
    row(t('Currency'), '<input type="text" maxlength="4" data-set="currency" value="' + U.esc(s.currency) + '">') +
    '</div>' +
    '<div class="glabel">' + t('Danger zone') + '</div><div class="group"><button class="grow danger" data-act="wipeshifts">' + t('Delete all shifts') + '</button><button class="grow danger" data-act="wipeall">' + t('Reset everything') + '</button></div>' +
    '<p class="gnote center">ShiftBoard 1.0 · ' + t('Free & open source (MIT). Works offline. No account, no tracking.') + '<br>' + t('Independent project, not affiliated with any commercial shift app.') + '</p>';
}

/* ---------- export / import ---------- */
function shiftsForScope(scope) {
  const sorted = [...state.shifts].sort((a, b) => a.date.localeCompare(b.date) || sortShifts(a, b));
  if (scope === 'month') { const f = U.monthStart(ui.cursor), e = U.monthEnd(ui.cursor); return [sorted.filter(s => s.date >= f && s.date <= e), ui.cursor.slice(0, 7)]; }
  if (scope === 'future') return [sorted.filter(s => s.date >= today()), 'from-' + today()];
  if (Array.isArray(scope)) return [sorted.filter(s => s.date >= scope[0] && s.date <= scope[1]), scope[0] + '_' + scope[1]];
  return [sorted, 'all'];
}
export function csvFor(list, monthScope = false) {
  const de = state.settings.lang === 'de';
  const L = de
    ? { head: ['Datum', 'Wochentag', 'Dienst', 'Beginn', 'Ende', 'Pause (Min.)', 'Gearbeitet (Dezimal)', 'Gearbeitet (h:mm)', 'Notiz'], day: 'Tagessumme', week: 'Wochensumme', grand: 'Gesamtsumme', month: 'Monatssumme', off: '0 h (ganztägig/frei)', shifts: 'Dienste', brk: 'Pause gesamt (Min.)' }
    : { head: ['Date', 'Weekday', 'Shift', 'Start', 'End', 'Break (min)', 'Worked (decimal)', 'Worked (h:mm)', 'Note'], day: 'Daily total', week: 'Week total', grand: 'Grand total', month: 'Month total', off: '0 h (all-day/off)', shifts: 'shifts', brk: 'Total break (min)' };
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date) || sortShifts(a, b));
  const rows = [L.head];
  const zero = () => ({ n: 0, min: 0, brk: 0 });
  const add = (acc, s) => { acc.n++; acc.min += H.workedMin(s); acc.brk += s.start && s.end ? (+s.breakMin || 0) : 0; };
  const totalRow = (label, info, acc) => [label, info, acc.n + ' ' + L.shifts, '', '', acc.brk, H.dec(acc.min, de), H.hmm(acc.min), L.brk + ': ' + acc.brk];
  let day = null, dayAcc = zero(), wk = null, wkAcc = zero(), wkNo = '', grand = zero();
  const flushDay = () => { if (day) rows.push(totalRow(L.day, day, dayAcc)); };
  const flushWeek = () => { if (wk) rows.push(totalRow(L.week, (de ? 'KW ' : 'W') + wkNo + ' (' + wk + ')', wkAcc)); };
  for (const s of sorted) {
    const k = H.isoWeekKey(s.date);
    if (day && s.date !== day) flushDay();
    if (wk && k !== wk) flushWeek();
    if (s.date !== day) { day = s.date; dayAcc = zero(); }
    if (k !== wk) { wk = k; wkNo = String(+k.slice(6)); wkAcc = zero(); }
    const ty = typeById(s.typeId) || { name: '' };
    const timed = !!(s.start && s.end);
    const note = [s.note || '', timed ? '' : L.off].filter(Boolean).join(' · ');
    rows.push([s.date, U.parseYmd(s.date).toLocaleDateString(locale(), { weekday: 'short' }), ty.name, timed ? s.start : '', timed ? H.endLabel(s) : '', timed ? (+s.breakMin || 0) : 0, H.dec(H.workedMin(s), de), H.hmm(H.workedMin(s)), note]);
    add(dayAcc, s); add(wkAcc, s); add(grand, s);
  }
  flushDay(); flushWeek();
  const months = new Set(sorted.map(s => s.date.slice(0, 7)));
  rows.push(totalRow(monthScope || months.size === 1 ? L.month : L.grand, months.size === 1 ? [...months][0] : '', grand));
  return toCSV(rows, de ? ';' : ',');
}
async function deliver(name, text, mime) {
  const file = new File([text], name, { type: mime });
  const coarse = matchMedia('(pointer:coarse)').matches;
  if (coarse && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
function eventsForScope(scope) {
  const ev = [...(state.events || [])].sort((a, b) => a.date.localeCompare(b.date));
  if (scope === 'month') { const f = U.monthStart(ui.cursor), e = U.monthEnd(ui.cursor); return ev.filter(x => x.date >= f && x.date <= e); }
  if (scope === 'future') return ev.filter(x => x.date >= today());
  if (Array.isArray(scope)) return ev.filter(x => x.date >= scope[0] && x.date <= scope[1]);
  return ev;
}
function doExport(fmt, scope) {
  const [list, tag] = shiftsForScope(scope);
  const evs = fmt === 'ics' ? eventsForScope(scope) : [];
  if (!list.length && !evs.length) { toast(t('No shifts in this range.')); return; }
  if (fmt === 'ics') deliver('shifts-' + tag + '.ics', buildICS(list, state.types, { tz: state.settings.tz, calName: 'Shifts' }, evs), 'text/calendar');
  else deliver('shifts-' + tag + '.csv', csvFor(list, scope === 'month'), 'text/csv');
}
async function exportPDF(opts = {}) {
  try {
    const mode = opts.mode || (ui.mode === 'week' ? 'week' : ui.mode === 'list' ? 'list' : 'month');
    const { blob, name } = buildPDF({ mode, cursor: opts.cursor || ui.cursor, state, U, t, fmtDate, shiftMin, startOfWeek, money, locale: locale() });
    await deliver(name, blob, 'application/pdf');
  } catch (err) {
    console.error('PDF export failed', err);
    alert(t('PDF export failed') + ': ' + err.message);
    try { window.print(); } catch (_) {}
  }
}
function doBackup() {
  deliver('shiftboard-backup-' + today() + '.json', JSON.stringify(backupObject(), null, 1), 'application/json');
  state.settings.lastBackup = Date.now(); state.settings.changesSinceBackup = 0; save(false); render();
}
function findOrCreateType(name, start, end, breakMin) {
  const clean = String(name || '').replace(/^[^\p{L}\p{N}]+/u, '').trim() || 'Imported';
  let ty = state.types.find(x => x.name.toLowerCase() === clean.toLowerCase() || (x.abbr || '').toLowerCase() === clean.toLowerCase());
  if (!ty) {
    const allDay = !(start && end);
    ty = { id: U.uid(), name: clean, abbr: clean.slice(0, 2).toUpperCase(), emoji: '', color: COLORS[(state.types.length * 5) % 13], allDay, start: allDay ? '' : start, end: allDay ? '' : end, breakMin: breakMin || 0, rate: 0 };
    state.types.push(ty);
  }
  return ty;
}
function addImported(items) {
  let added = 0, skipped = 0;
  const key = s => s.date + '|' + s.typeId + '|' + (s.start || '');
  const existing = new Set(state.shifts.map(key)); const ids = new Set(state.shifts.map(s => s.id));
  for (const it of items) {
    if (!it.date) { skipped++; continue; }
    const ty = findOrCreateType(it.type, it.start, it.end, it.breakMin);
    const s = { id: it.id && !ids.has(it.id) ? it.id : U.uid(), date: it.date, typeId: ty.id, start: it.start && it.end ? it.start : '', end: it.start && it.end ? it.end : '', breakMin: +it.breakMin || 0, note: it.note || '' };
    if (existing.has(key(s))) { skipped++; continue; }
    existing.add(key(s)); ids.add(s.id); state.shifts.push(s); added++;
  }
  return [added, skipped];
}
export function importText(name, text) {
  const snap = snapshot(); const lower = name.toLowerCase();
  if (lower.endsWith('.json') || text.trim().startsWith('{')) {
    const d = validateBackup(JSON.parse(text));
    if (!confirm(t('Restore this backup? It replaces all current data.') + ' (' + d.shifts.length + ' ' + t('shifts') + ')')) return;
    replaceAll(d); render(); toast(t('Backup restored'), snap); return;
  }
  let items, evAdded = 0;
  if (lower.endsWith('.ics') || text.includes('BEGIN:VCALENDAR')) {
    const parsed = parseICS(text), isEv = e => /@shiftboard-event$/.test(e.uid || '');
    const known = new Set((state.events || []).map(x => x.id));
    for (const e of parsed.filter(isEv)) { const id = e.uid.replace(/@shiftboard-event$/, ''); if (known.has(id)) continue; known.add(id); state.events.push({ id, date: e.date, title: e.summary || t('Event'), allDay: !e.start, start: e.start || '', end: e.end || '', color: '#8e8e93', note: e.note || '' }); evAdded++; }
    items = parsed.filter(e => !isEv(e)).map(e => ({ id: /@shiftboard$/.test(e.uid) ? e.uid.replace(/@shiftboard$/, '') : '', date: e.date, type: e.type || e.summary, start: e.start, end: e.end, breakMin: e.breakMin, note: e.note }));
  } else {
    const rows = parseCSV(text); if (!rows.length) throw new Error('Empty file');
    const head = rows[0].map(h => h.trim().toLowerCase());
    const col = (...n) => head.findIndex(h => n.includes(h));
    const ci = { date: col('date', 'datum'), type: col('type', 'shift', 'name', 'typ', 'schicht', 'dienst'), start: col('start', 'begin', 'beginn', 'von'), end: col('end', 'ende', 'bis'), brk: col('break_min', 'break', 'pause'), note: col('note', 'notes', 'notiz', 'bemerkung') };
    if (ci.date < 0 || ci.type < 0) throw new Error(t('CSV needs at least the columns "date" and "type".'));
    const totalLabels = new Set(['daily total', 'week total', 'grand total', 'month total', 'tagessumme', 'wochensumme', 'gesamtsumme', 'monatssumme']);
    items = rows.slice(1).filter(r => !totalLabels.has(String(r[ci.date] || '').trim().toLowerCase())).map(r => ({ date: U.normDate(r[ci.date]), type: (r[ci.type] || '').trim(), start: ci.start >= 0 ? U.normTime(r[ci.start]) : '', end: ci.end >= 0 ? U.normTime(String(r[ci.end] || '').replace(/\s*\+1\s*$/, '')) : '', breakMin: ci.brk >= 0 ? parseInt(r[ci.brk], 10) || 0 : 0, note: ci.note >= 0 ? (r[ci.note] || '').trim() : '' }));
  }
  const [a, s] = addImported(items);
  commit(t('Imported') + ': ' + a + (evAdded ? ' + ' + evAdded + ' ' + t('events') : '') + (s ? ' · ' + t('skipped') + ': ' + s : ''), snap);
}
$('#fileInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { importText(f.name, await f.text()); } catch (err) { alert(t('Import failed') + ': ' + err.message); }
});

/* ---------- events ---------- */
function onDayTap(date) {
  if (!ui.paint) return ui.pen ? openPopover(date) : openDay(date);
  const snap = snapshot();
  if (ui.paint === 'erase') { const before = state.shifts.length; state.shifts = state.shifts.filter(s => s.date !== date); if (before !== state.shifts.length) commit(t('Day cleared'), snap); return; }
  const ex = state.shifts.find(s => s.date === date && s.typeId === ui.paint);
  if (ex) state.shifts = state.shifts.filter(s => s !== ex); else addShift(date, ui.paint);
  commit();
}
const actions = {
  loaddemo: () => loadDemo(),
  removedemo: () => removeDemo(),
  undo: el => { const tEl = $('#toast'); if (tEl._snap) { restore(tEl._snap); tEl.hidden = true; render(); refreshSheet(); } },
  today: () => { ui.cursor = today(); render(); },
  mode: el => { ui.mode = el.dataset.mode; state.settings.lastMode = ui.mode; save(false); render(); refreshSheet(); },
  pen: () => { ui.pen = !ui.pen; if (!ui.pen) ui.paint = null; closePopover(); if (ui.pen && !state.settings.penHintSeen) { state.settings.penHintSeen = true; save(false); } render(); },
  search: () => { closePopover(); openSearch(); },
  picker: () => { closePopover(); openPicker(); },
  pickmonth: el => { ui.cursor = el.dataset.ym + '-01'; closeSheet(); render(); },
  picktoday: () => { ui.cursor = today(); closeSheet(); render(); },
  gotodate: el => { const d = el.dataset.date; ui.cursor = d; ui.tab = 'cal'; closeSheet(); flashDate(d); const f = document.querySelector('#main .flash'); if (f) f.scrollIntoView({ block: 'center' }); },
  popshift: () => { if (!pop) return; pop.stage = 'list'; placePopover(); },
  popevent: () => { const d = pop?.date; closePopover(); if (d) openEvent(null, d); },
  popadd: el => { const d = pop?.date; if (!d) return; const snap = snapshot(); addShift(d, el.dataset.type); closePopover(); commit(t('Shift added'), snap); },
  popnew: () => { const d = pop?.date; closePopover(); if (d) openNewShift(d); },
  newshift: el => openNewShift(el.dataset.date),
  newevent: el => openEvent(null, el.dataset.date),
  editevent: el => openEvent(el.dataset.eid),
  saveevent: () => saveEvent(),
  delevent: el => { if (!confirm(t('Delete this event?'))) return; const snap = snapshot(); state.events = state.events.filter(x => x.id !== el.dataset.eid); closeSheet(); commit(t('Event deleted'), snap); },
  reportpdf: () => exportPDF({ mode: 'list', cursor: ui.statsCursor }),
  prev: () => shiftPeriod(-1), next: () => shiftPeriod(1),
  paint: el => { ui.paint = ui.paint === el.dataset.type ? null : el.dataset.type; const sl = $('#paintbar')?.scrollLeft; render(); if ($('#paintbar')) $('#paintbar').scrollLeft = sl; },
  print: () => exportPDF(),
  quickexport: el => doExport(el.dataset.fmt, 'month'),
  export: el => doExport(el.dataset.fmt, $('#xScope').value),
  exportrange: el => { const [f, e] = statsRange(); doExport(el.dataset.fmt, [f, e]); },
  backup: () => doBackup(),
  snooze: () => { state.settings.snoozeUntil = Date.now() + 3 * 864e5; save(false); render(); },
  import: () => $('#fileInput').click(),
  close: () => closeSheet(),
  addtype: el => { addShift(el.dataset.date, el.dataset.type); commit(); },
  editshift: el => openShift(el.dataset.sid),
  opendayof: el => openDay(el.dataset.date),
  edittype: (el, e) => { if (e.target.closest('[data-act=movetype]')) return; openType(el.dataset.tid); },
  newtype: () => openType(null),
  savetype: el => saveType(el.dataset.tid),
  movetype: el => { const vt = visTypes(), k = vt.findIndex(x => x.id === el.dataset.tid), o = vt[k + (+el.dataset.dir)]; if (k < 0 || !o) return; const i = state.types.indexOf(vt[k]), j = state.types.indexOf(o); [state.types[i], state.types[j]] = [state.types[j], state.types[i]]; commit(); },
  deltype: el => {
    const id = el.dataset.tid, n = state.shifts.filter(s => s.typeId === id).length;
    if (!confirm(t('Delete this shift type?') + (n ? ' ' + t('This also deletes its shifts') + ': ' + n : ''))) return;
    const snap = snapshot(); state.types = state.types.filter(x => x.id !== id); state.shifts = state.shifts.filter(s => s.typeId !== id);
    state.rotations.forEach(r => { r.pattern = r.pattern.map(p => p === id ? null : p); }); if (ui.paint === id) ui.paint = null;
    closeSheet(); commit(t('Shift type deleted'), snap);
  },
  rotation: el => openRotation(el.dataset.rid),
  delrotation: el => { const snap = snapshot(); state.rotations = state.rotations.filter(r => r.id !== el.dataset.rid); commit(t('Deleted'), snap); },
  smode: el => { ui.statsMode = el.dataset.m; render(); },
  sprev: () => { ui.statsCursor = ui.statsMode === 'year' ? U.addMonths(ui.statsCursor, -12) : U.addMonths(ui.statsCursor, -1); render(); },
  snext: () => { ui.statsCursor = ui.statsMode === 'year' ? U.addMonths(ui.statsCursor, 12) : U.addMonths(ui.statsCursor, 1); render(); },
  wipeshifts: () => { if (!confirm(t('Delete ALL shifts? Shift types are kept.'))) return; const snap = snapshot(); state.shifts = []; state.dayNotes = {}; commit(t('All shifts deleted'), snap); },
  wipeall: () => { if (!confirm(t('Reset everything to the initial state? Export a backup first!'))) return; const snap = snapshot(); replaceAll({ types: defaultTypes(), shifts: [] }); render(); toast(t('Reset done'), snap); },
};
function shiftPeriod(dir) { ui.cursor = ui.mode === 'week' ? U.addDays(ui.cursor, 7 * dir) : U.addMonths(ui.cursor, dir); render(); }

document.addEventListener('click', e => {
  if (e.target.closest('.editor')) return;
  if (pop && !e.target.closest('#popover')) { const was = pop.date; closePopover(); const c = e.target.closest('#main [data-date]'); if (c && c.dataset.date === was) return; }
  const lr = e.target.closest('.hlist tr[data-date]'); if (lr) { if (ui.pen && !ui.paint) openPopover(lr.dataset.date); else openDay(lr.dataset.date); return; }
  const tab = e.target.closest('#tabbar button'); if (tab) { ui.tab = tab.dataset.tab; closePopover(); closeSheet(); render(); window.scrollTo(0, 0); return; }
  const a = e.target.closest('[data-act]');
  if (a && actions[a.dataset.act]) { e.preventDefault(); actions[a.dataset.act](a, e); return; }
  const cell = e.target.closest('#main [data-date]'); if (cell) onDayTap(cell.dataset.date);
});
document.addEventListener('change', e => {
  const k = e.target.dataset?.set;
  if (k) { let v = e.target.value; if (k === 'weekStart') v = +v; if (k === 'defaultMode') { state.settings.lastMode = null; ui.mode = v; } if (k === 'targetHours') v = Math.max(0, parseFloat(v) || 0); state.settings[k] = v; save(false); render(); return; }
  if (e.target.id === 'xScope') ui.exportScope = e.target.value;
  if (e.target.id === 'sFrom' || e.target.id === 'sTo') { ui.statsFrom = $('#sFrom').value; ui.statsTo = $('#sTo').value; render(); }
});
// drag & drop (desktop): move shifts between days
document.addEventListener('dragstart', e => { const c = e.target.closest?.('.chip[data-sid]'); if (c) { e.dataTransfer.setData('text/plain', c.dataset.sid); e.dataTransfer.effectAllowed = 'move'; } });
document.addEventListener('dragover', e => { const c = e.target.closest?.('.cell[data-date]'); if (c) { e.preventDefault(); c.classList.add('drop'); } });
document.addEventListener('dragleave', e => { e.target.closest?.('.cell')?.classList.remove('drop'); });
document.addEventListener('drop', e => {
  const c = e.target.closest?.('.cell[data-date]'); if (!c) return; e.preventDefault(); c.classList.remove('drop');
  const s = state.shifts.find(x => x.id === e.dataTransfer.getData('text/plain')); if (!s || s.date === c.dataset.date) return;
  const snap = snapshot(); s.date = c.dataset.date; commit(t('Shift moved'), snap);
});
// swipe to change period
let tx = null, ty0 = null;
$('#main').addEventListener('touchstart', e => { if (ui.tab !== 'cal' || e.touches.length !== 1) return; tx = e.touches[0].clientX; ty0 = e.touches[0].clientY; }, { passive: true });
$('#main').addEventListener('touchend', e => {
  if (tx === null) return; const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty0; tx = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && !e.target.closest('.paintbar') && !e.target.closest('.calbar')) shiftPeriod(dx < 0 ? 1 : -1);
}, { passive: true });

ui.mode = MODES.includes(state.settings.lastMode) ? state.settings.lastMode : MODES.includes(state.settings.defaultMode) ? state.settings.defaultMode : 'list';
render();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW registration failed', err));
window.__shiftboard = { state, importText, csvFor, buildICS, parseICS, ui, render };
