import { state, save, snapshot, restore, replaceAll, backupObject, validateBackup, defaultTypes } from './store.js';
import { t, applyStaticI18n } from './i18n.js';
import * as U from './util.js';
import { buildICS, parseICS } from './ics.js';
import { toCSV, parseCSV } from './csv.js';
import * as H from './hours.js';
import { buildPDF } from './pdf.js';

const $ = (s, r = document) => r.querySelector(s);
const today = () => U.ymd(new Date());
const MODES = ['month', 'week', 'list'];
const ui = { tab: 'cal', mode: 'month', cursor: today(), paint: null, statsMode: 'month', statsCursor: today(), statsFrom: U.monthStart(today()), statsTo: U.monthEnd(today()), exportScope: 'month' };
const COLORS = ['#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef', '#ec4899', '#64748b', '#78716c', '#111827'];
const EMOJIS = ['🌅', '☀️', '🌇', '🌙', '🌃', '⭐', '✂️', '🍽️', '🍷', '🍸', '☕', '🛎️', '🏨', '🧑‍🍳', '📋', '📚', '🎓', '🏥', '🚑', '🚒', '🚌', '✈️', '🏭', '🛒', '💼', '📞', '🏠', '😴', '🌴', '🏖️', '🤒', '🎉', '🎂', '👶', '🏋️', '⚽', '🎯', '❗', '🔁', '💤'];
const typeById = id => state.types.find(x => x.id === id);
const locale = () => (state.settings.lang === 'de' ? 'de-AT' : 'en-GB');
const shiftMin = s => U.durationMin(s.start, s.end, s.breakMin);
const fmtDate = (d, o) => U.parseYmd(d).toLocaleDateString(locale(), o);
const money = v => (state.settings.currency || '€') + ' ' + v.toFixed(2);

function indexByDate() { const m = new Map(); for (const s of state.shifts) { if (!m.has(s.date)) m.set(s.date, []); m.get(s.date).push(s); } for (const a of m.values()) a.sort(sortShifts); return m; }
const sortShifts = (a, b) => (a.start || '').localeCompare(b.start || '') || state.types.indexOf(typeById(a.typeId)) - state.types.indexOf(typeById(b.typeId));
function startOfWeek(d) { const x = U.parseYmd(d); const diff = (x.getDay() - state.settings.weekStart + 7) % 7; return U.addDays(d, -diff); }
function weekdayNames() { const a = []; for (let i = 0; i < 7; i++) a.push(new Date(2024, 0, 1 + ((i + state.settings.weekStart - 1 + 7) % 7)).toLocaleDateString(locale(), { weekday: 'short' })); return a; }
function timeLabel(s) { return s.start && s.end ? s.start + '–' + s.end : t('All day'); }

/* ---------- theme ---------- */
const mq = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const th = state.settings.theme === 'system' ? (mq.matches ? 'dark' : 'light') : state.settings.theme;
  document.documentElement.dataset.theme = th;
  document.documentElement.lang = state.settings.lang;
  $('meta[name=theme-color]').setAttribute('content', th === 'dark' ? '#0b1020' : '#f4f5fb');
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
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetRender) closeSheet(); });

/* ---------- data ops ---------- */
function addShift(date, typeId, extra = {}) {
  const ty = typeById(typeId); if (!ty) return null;
  const s = { id: U.uid(), date, typeId, start: ty.allDay ? '' : ty.start, end: ty.allDay ? '' : ty.end, breakMin: ty.allDay ? 0 : (+ty.breakMin || 0), note: '', ...extra };
  state.shifts.push(s); return s;
}
function commit(msg, snap) { save(); render(); if (sheetRender) refreshSheet(); if (msg) toast(msg, snap); }

/* ---------- render ---------- */
function render() {
  applyTheme(); applyStaticI18n();
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === ui.tab));
  renderBanner();
  const main = $('#main');
  if (ui.tab === 'cal') main.innerHTML = ui.mode === 'month' ? renderMonth() : ui.mode === 'week' ? renderWeek() : renderList();
  else if (ui.tab === 'stats') main.innerHTML = renderStats();
  else if (ui.tab === 'types') main.innerHTML = renderTypes();
  else main.innerHTML = renderMore();
  $('#title').textContent = { cal: 'ShiftBoard', stats: t('Stats'), types: t('Shift types'), more: t('More') }[ui.tab];
  $('#topActions').innerHTML = ui.tab === 'cal' ? '<button class="btn small" data-act="today">' + t('Today') + '</button><div class="seg"><button data-act="mode" data-mode="month" class="' + (ui.mode === 'month' ? 'on' : '') + '">' + t('Month') + '</button><button data-act="mode" data-mode="week" class="' + (ui.mode === 'week' ? 'on' : '') + '">' + t('Week') + '</button><button data-act="mode" data-mode="list" class="' + (ui.mode === 'list' ? 'on' : '') + '">' + t('List') + '</button></div>' : '';
}

function renderBanner() {
  const s = state.settings, now = Date.now();
  const ch = s.changesSinceBackup || 0;
  const need = state.shifts.length > 0 && now > (s.snoozeUntil || 0) && (s.lastBackup ? (ch > 0 && now - s.lastBackup > 14 * 864e5) : ch >= 15);
  $('#banner').innerHTML = need ? '<div class="banner"><span>💾 ' + t('Your shifts are stored only on this device. Export a backup now and then.') + '</span><span class="row"><button class="btn small" data-act="snooze">' + t('Later') + '</button><button class="btn small primary" data-act="backup">' + t('Backup') + '</button></span></div>' : '';
}

function chipHtml(s, withTime) {
  const ty = typeById(s.typeId) || { color: '#888', name: '?', abbr: '?' };
  return '<div class="chip" draggable="true" data-sid="' + s.id + '" style="--c:' + ty.color + ';color:' + U.textColor(ty.color) + '">' + (ty.emoji ? '<span>' + ty.emoji + '</span>' : '') + '<span class="ab">' + U.esc(ty.abbr || ty.name) + '</span>' + (s.start ? '<span class="ptime">' + s.start + '–' + s.end + '</span>' : '') + '</div>';
}

function paintBar() {
  return '<div class="paintbar" id="paintbar">' + state.types.map(ty => '<button class="pchip ' + (ui.paint === ty.id ? 'on' : '') + '" data-act="paint" data-type="' + ty.id + '"><span class="dot" style="--c:' + ty.color + '"></span>' + (ty.emoji || '') + ' ' + U.esc(ty.name) + '</button>').join('') +
    '<button class="pchip ' + (ui.paint === 'erase' ? 'on' : '') + '" data-act="paint" data-type="erase">🧽 ' + t('Erase') + '</button></div>' +
    '<div class="hint">' + (ui.paint ? (ui.paint === 'erase' ? t('Tap days to clear them. Tap Erase again to stop.') : t('Tap days to add/remove this shift. Tap the chip again to stop.')) : t('Pick a shift above, then tap days to fill your schedule quickly. Or tap a day for details.')) + '</div>';
}

function periodSummary(from, to) {
  let min = 0, n = 0; for (const s of state.shifts) if (s.date >= from && s.date <= to) { min += shiftMin(s); n++; }
  return '<div class="summary"><span>' + t('Entries') + ': <b>' + n + '</b></span><span>' + t('Hours') + ': <b>' + U.fmtHours(min) + '</b></span></div>';
}

function renderMonth() {
  const first = U.monthStart(ui.cursor), dim = U.daysInMonth(first), gs = startOfWeek(first);
  const lead = Math.round((U.parseYmd(first) - U.parseYmd(gs)) / 864e5), rows = Math.ceil((lead + dim) / 7);
  const idx = indexByDate(), td = today(), month = first.slice(0, 7);
  let h = '<div class="calnav"><button class="btn icon" data-act="prev" aria-label="previous">‹</button><div class="period">' + fmtDate(first, { month: 'long', year: 'numeric' }) + '</div><button class="btn icon" data-act="next" aria-label="next">›</button></div>' + demoBanner();
  h += '<div class="grid">' + weekdayNames().map(w => '<div class="wd">' + w + '</div>').join('');
  for (let i = 0; i < rows * 7; i++) {
    const d = U.addDays(gs, i), dow = U.parseYmd(d).getDay();
    const cls = ['cell', d.slice(0, 7) !== month ? 'other' : '', d === td ? 'today' : '', (dow === 0 || dow === 6) ? 'weekend' : ''].join(' ');
    h += '<div class="' + cls + '" data-date="' + d + '"><div class="dnum">' + (+d.slice(8)) + '</div><div class="chips">' + (idx.get(d) || []).map(s => chipHtml(s)).join('') + '</div>' + (state.dayNotes[d] ? '<span class="notedot"></span>' : '') + '</div>';
  }
  h += '</div>' + periodSummary(first, U.monthEnd(first)) + paintBar() + pdfRow();
  return h;
}

const pdfRow = () => '<div class="row" style="justify-content:center;margin-top:6px"><button class="btn small" data-act="print">🖨️ ' + t('Print / PDF') + '</button>' + (ui.mode !== 'week' ? '<button class="btn small" data-act="quickexport" data-fmt="csv">📄 ' + t('Month → CSV') + '</button>' : '<button class="btn small" data-act="quickexport" data-fmt="csv">📄 CSV</button>') + '</div>';
function renderList() {
  const first = U.monthStart(ui.cursor), dim = U.daysInMonth(first);
  const idx = indexByDate(), td = today(), de = state.settings.lang === 'de';
  let h = '<div class="calnav"><button class="btn icon" data-act="prev" aria-label="previous">‹</button><div class="period">' + fmtDate(first, { month: 'long', year: 'numeric' }) + '</div><button class="btn icon" data-act="next" aria-label="next">›</button></div>' + demoBanner();
  h += '<div class="listwrap"><table class="hlist"><thead><tr><th>' + t('Date') + '</th><th>' + t('Shift') + '</th><th>' + t('Start') + '</th><th>' + t('End') + '</th><th class="num">' + t('Break') + '</th><th class="num">' + t('Worked') + '</th></tr></thead><tbody>';
  let totMin = 0, totBrk = 0, wkMin = 0, wkBrk = 0;
  const wkRow = d => '<tr class="wksum"><td colspan="4">' + t('Week total') + ' · ' + (de ? 'KW ' : 'W') + (+H.isoWeekKey(d).slice(6)) + '</td><td class="num">' + (wkBrk ? wkBrk + 'm' : '–') + '</td><td class="num">' + H.hmm(wkMin) + '</td></tr>';
  for (let i = 1; i <= dim; i++) {
    const d = first.slice(0, 8) + U.pad(i), list = idx.get(d) || [];
    const dow = U.parseYmd(d).getDay(), we = dow === 0 || dow === 6;
    const dateCell = '<span class="ld">' + i + '</span> <span class="lw">' + fmtDate(d, { weekday: 'short' }) + '</span>';
    const cls = (d === td ? ' today' : '') + (we ? ' weekend' : '');
    if (!list.length) h += '<tr class="lrow empty' + cls + '" data-date="' + d + '"><td class="ldate">' + dateCell + '</td><td class="dim">–</td><td class="dim">–</td><td class="dim">–</td><td class="num dim">–</td><td class="num dim">–</td></tr>';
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
    if (state.dayNotes[d]) h += '<tr class="lnote" data-date="' + d + '"><td></td><td colspan="5">📝 ' + U.esc(state.dayNotes[d]) + '</td></tr>';
    if (dow === 0 || i === dim) { h += wkRow(d); wkMin = 0; wkBrk = 0; }
  }
  h += '</tbody><tfoot><tr class="mtotal"><td colspan="4">' + t('Month total') + '</td><td class="num">' + totBrk + 'm</td><td class="num">' + H.hmm(totMin) + '<div class="dec">' + H.dec(totMin, de) + ' h</div></td></tr></tfoot></table></div>';
  h += '<p class="muted small lhint">+1 = ' + t('ends next day') + ' · ' + t('Tap a row to edit that day.') + '</p>';
  return h + pdfRow();
}

function renderWeek() {
  const ws = startOfWeek(ui.cursor), we = U.addDays(ws, 6), idx = indexByDate(), td = today();
  let h = '<div class="calnav"><button class="btn icon" data-act="prev">‹</button><div class="period">' + fmtDate(ws, { day: 'numeric', month: 'short' }) + ' – ' + fmtDate(we, { day: 'numeric', month: 'short', year: 'numeric' }) + '</div><button class="btn icon" data-act="next">›</button></div>' + demoBanner() + '<div class="week">';
  for (let i = 0; i < 7; i++) {
    const d = U.addDays(ws, i), list = idx.get(d) || [], min = list.reduce((a, s) => a + shiftMin(s), 0);
    h += '<div class="day ' + (d === td ? 'today' : '') + '" data-date="' + d + '"><div class="dhead"><span>' + fmtDate(d, { weekday: 'long', day: 'numeric', month: 'short' }) + '</span><span class="muted small">' + (min ? U.fmtHours(min) : '') + '</span></div>';
    h += list.length ? list.map(s => shiftItem(s)).join('') : '<div class="muted small">' + t('No shifts') + '</div>';
    if (state.dayNotes[d]) h += '<div class="daynote">📝 ' + U.esc(state.dayNotes[d]) + '</div>';
    h += '</div>';
  }
  return h + '</div>' + periodSummary(ws, we) + pdfRow();
}

function shiftItem(s) {
  const ty = typeById(s.typeId) || { color: '#888', name: '?' };
  const min = shiftMin(s);
  return '<div class="sitem" data-act="editshift" data-sid="' + s.id + '"><div class="badge" style="--c:' + ty.color + '">' + (ty.emoji || U.esc((ty.abbr || '?')[0])) + '</div><div class="info"><div class="n">' + U.esc(ty.name) + '</div><div class="s">' + timeLabel(s) + (s.breakMin ? ' · ' + t('Break') + ' ' + s.breakMin + 'm' : '') + (min ? ' · ' + U.fmtHours(min) : '') + (s.note ? '\n📝 ' + U.esc(s.note) : '') + '</div></div><span class="muted">›</span></div>';
}

/* ---------- day sheet ---------- */
function openDay(date) {
  const r = () => {
    const list = state.shifts.filter(s => s.date === date).sort(sortShifts);
    return '<h3>' + fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + '</h3>' +
      (list.length ? list.map(shiftItem).join('') : '<div class="empty">' + t('No shifts') + '</div>') +
      '<label class="f">' + t('Add shift') + '</label><div class="paintbar" style="padding-top:2px">' + state.types.map(ty => '<button class="pchip" data-act="addtype" data-type="' + ty.id + '" data-date="' + date + '"><span class="dot" style="--c:' + ty.color + '"></span>' + (ty.emoji || '') + ' ' + U.esc(ty.name) + '</button>').join('') + '</div>' +
      '<label class="f">' + t('Day note') + '</label><textarea id="dayNote" placeholder="' + t('e.g. team meeting, swap with Anna…') + '">' + U.esc(state.dayNotes[date] || '') + '</textarea>' +
      '<div class="actions"><button class="btn primary" data-act="close">' + t('Done') + '</button></div>';
  };
  r.mount = el => { const ta = $('#dayNote', el); ta.addEventListener('change', () => { const v = ta.value.trim(); if (v) state.dayNotes[date] = v; else delete state.dayNotes[date]; save(); render(); }); };
  openSheet(r);
}

/* ---------- shift editor ---------- */
function openShift(id) {
  const s = state.shifts.find(x => x.id === id); if (!s) return;
  const r = () => '<h3>' + t('Edit shift') + '</h3>' +
    '<label class="f">' + t('Type') + '</label><select id="eType">' + state.types.map(ty => '<option value="' + ty.id + '" ' + (ty.id === s.typeId ? 'selected' : '') + '>' + (ty.emoji || '') + ' ' + U.esc(ty.name) + '</option>').join('') + '</select>' +
    '<label class="f">' + t('Date (change to move)') + '</label><input type="date" id="eDate" value="' + s.date + '">' +
    '<div class="three"><div><label class="f">' + t('Start') + '</label><input type="time" id="eStart" value="' + (s.start || '') + '"></div><div><label class="f">' + t('End') + '</label><input type="time" id="eEnd" value="' + (s.end || '') + '"></div><div><label class="f">' + t('Break (min)') + '</label><input type="number" min="0" step="5" id="eBreak" value="' + (s.breakMin || 0) + '"></div></div>' +
    '<div class="muted small" style="margin-top:6px">' + t('Leave start/end empty for an all-day entry. End before start = overnight shift.') + '</div>' +
    '<label class="f">' + t('Note') + '</label><textarea id="eNote">' + U.esc(s.note || '') + '</textarea>' +
    '<label class="f">' + t('Copy to date') + '</label><div class="row"><input type="date" id="eCopy" style="flex:1"><button class="btn" data-act="copyshift" data-sid="' + s.id + '">' + t('Copy') + '</button></div>' +
    '<div class="actions"><button class="btn danger" data-act="delshift" data-sid="' + s.id + '">' + t('Delete') + '</button><span style="flex:1"></span><button class="btn" data-act="opendayof" data-date="' + s.date + '">' + t('Cancel') + '</button><button class="btn primary" data-act="saveshift" data-sid="' + s.id + '">' + t('Save') + '</button></div>';
  r.mount = el => { $('#eType', el).addEventListener('change', e => { const ty = typeById(e.target.value); if (ty) { $('#eStart').value = ty.allDay ? '' : ty.start; $('#eEnd').value = ty.allDay ? '' : ty.end; $('#eBreak').value = ty.allDay ? 0 : ty.breakMin || 0; } }); };
  openSheet(r);
}
function readShiftForm() {
  const start = $('#eStart').value, end = $('#eEnd').value;
  return { typeId: $('#eType').value, date: $('#eDate').value, start: start && end ? start : '', end: start && end ? end : '', breakMin: Math.max(0, parseInt($('#eBreak').value, 10) || 0), note: $('#eNote').value.trim() };
}

/* ---------- types ---------- */
function renderTypes() {
  let h = '<div class="typelist">' + state.types.map((ty, i) => '<div class="sitem" data-act="edittype" data-tid="' + ty.id + '"><div class="badge" style="--c:' + ty.color + '">' + (ty.emoji || U.esc(ty.abbr || '')) + '</div><div class="info"><div class="n">' + U.esc(ty.name) + ' <span class="muted small">(' + U.esc(ty.abbr || '') + ')</span></div><div class="s">' + (ty.allDay ? t('All day') : ty.start + '–' + ty.end + (ty.breakMin ? ' · ' + t('Break') + ' ' + ty.breakMin + 'm' : '') + ' · ' + U.fmtHours(U.durationMin(ty.start, ty.end, ty.breakMin))) + (ty.rate ? ' · ' + money(+ty.rate) + '/h' : '') + '</div></div>' +
    '<button class="btn small icon" data-act="movetype" data-tid="' + ty.id + '" data-dir="-1" ' + (i === 0 ? 'disabled' : '') + '>↑</button><button class="btn small icon" data-act="movetype" data-tid="' + ty.id + '" data-dir="1" ' + (i === state.types.length - 1 ? 'disabled' : '') + '>↓</button></div>').join('') + '</div>';
  h += '<button class="btn primary" style="width:100%;margin:6px 0 16px" data-act="newtype">＋ ' + t('New shift type') + '</button>';
  h += '<div class="card"><h2>🔁 ' + t('Rotations') + '</h2><p class="muted small" style="margin-top:0">' + t('Define a repeating pattern (e.g. 2 early, 2 late, 3 off) and fill your calendar for months in advance.') + '</p>' +
    (state.rotations.length ? state.rotations.map(r => '<div class="sitem"><div class="info"><div class="n">' + U.esc(r.name) + '</div><div class="s">' + r.pattern.map(p => (typeById(p) || {}).abbr || '–').join(' ') + ' (' + r.pattern.length + ' ' + t('days') + ')</div></div><button class="btn small" data-act="rotation" data-rid="' + r.id + '">' + t('Apply') + '</button><button class="btn small icon" data-act="delrotation" data-rid="' + r.id + '">✕</button></div>').join('') : '') +
    '<button class="btn" style="width:100%" data-act="rotation">＋ ' + t('New rotation') + '</button></div>';
  return h;
}

function openType(id) {
  const ex = id ? typeById(id) : null;
  const ty = ex ? { ...ex } : { id: U.uid(), name: '', abbr: '', emoji: '⭐', color: COLORS[(state.types.length * 5) % 13], allDay: false, start: '09:00', end: '17:00', breakMin: 30, rate: 0 };
  const r = () => '<h3>' + (ex ? t('Edit shift type') : t('New shift type')) + '</h3>' +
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
  const r = () => '<h3>🔁 ' + (ex ? t('Apply rotation') : t('New rotation')) + '</h3>' +
    '<label class="f">' + t('Name') + '</label><input type="text" id="rName" value="' + U.esc(rot.name) + '" placeholder="' + t('e.g. 2-2-3') + '">' +
    '<label class="f">' + t('Pattern') + ' (' + rot.pattern.length + ' ' + t('days') + ')</label><div class="pattern" id="rPat">' + pat() + '</div>' +
    '<div class="paintbar">' + state.types.map(ty => '<button class="pchip" data-rp="' + ty.id + '"><span class="dot" style="--c:' + ty.color + '"></span>' + (ty.emoji || '') + ' ' + U.esc(ty.abbr) + '</button>').join('') + '<button class="pchip" data-rp="">' + t('off') + '</button><button class="pchip" data-rp="back">⌫</button></div>' +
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
  const list = [...rows.values()], tot = list.reduce((a, r) => ({ n: a.n + r.n, min: a.min + r.min, pay: a.pay + r.pay }), { n: 0, min: 0, pay: 0 });
  const maxMin = Math.max(1, ...list.map(r => r.min || r.n)); const anyPay = list.some(r => r.ty.rate);
  let h = '<div class="card"><div class="row spread"><div class="seg"><button data-act="smode" data-m="month" class="' + (ui.statsMode === 'month' ? 'on' : '') + '">' + t('Month') + '</button><button data-act="smode" data-m="year" class="' + (ui.statsMode === 'year' ? 'on' : '') + '">' + t('Year') + '</button><button data-act="smode" data-m="custom" class="' + (ui.statsMode === 'custom' ? 'on' : '') + '">' + t('Custom') + '</button></div>';
  h += ui.statsMode !== 'custom' ? '<div class="row"><button class="btn small icon" data-act="sprev">‹</button><b style="text-transform:capitalize">' + label + '</b><button class="btn small icon" data-act="snext">›</button></div>' : '';
  h += '</div>' + (ui.statsMode === 'custom' ? '<div class="two"><div><label class="f">' + t('From') + '</label><input type="date" id="sFrom" value="' + from + '"></div><div><label class="f">' + t('Until') + '</label><input type="date" id="sTo" value="' + to + '"></div></div>' : '') + '</div>';
  h += '<div class="card"><table class="stats"><thead><tr><th>' + t('Type') + '</th><th>' + t('Count') + '</th><th>' + t('Hours') + '</th>' + (anyPay ? '<th>' + t('Pay') + '</th>' : '') + '</tr></thead><tbody>';
  h += list.map(r => '<tr><td>' + (r.ty.emoji || '') + ' ' + U.esc(r.ty.name) + '<div class="bar" style="--c:' + r.ty.color + ';width:' + Math.round((r.min || r.n) / maxMin * 100) + '%"></div></td><td>' + r.n + '</td><td>' + (r.ty.allDay ? '–' : U.hoursDec(r.min).toFixed(2)) + '</td>' + (anyPay ? '<td>' + (r.ty.rate ? money(r.pay) : '–') + '</td>' : '') + '</tr>').join('');
  h += '</tbody><tfoot><tr><td>' + t('Total') + '</td><td>' + tot.n + '</td><td>' + U.hoursDec(tot.min).toFixed(2) + '</td>' + (anyPay ? '<td>' + money(tot.pay) + '</td>' : '') + '</tr></tfoot></table></div>';
  const target = +state.settings.targetHours || 0;
  if (target && ui.statsMode !== 'custom') {
    const tgt = ui.statsMode === 'year' ? target * 12 : target, diff = U.hoursDec(tot.min) - tgt;
    h += '<div class="card"><h2>⏱️ ' + t('Target vs. worked') + '</h2><div class="summary" style="justify-content:flex-start"><span>' + t('Target') + ': <b>' + tgt.toFixed(2) + ' h</b></span><span>' + t('Worked') + ': <b>' + U.hoursDec(tot.min).toFixed(2) + ' h</b></span><span>' + (diff >= 0 ? t('Overtime') : t('Missing')) + ': <b>' + Math.abs(diff).toFixed(2) + ' h</b></span></div></div>';
  } else h += '<p class="muted small">' + t('Tip: set monthly target hours in More → Settings to see overtime.') + '</p>';
  h += '<div class="row"><button class="btn small" data-act="exportrange" data-fmt="csv">⬇️ CSV</button><button class="btn small" data-act="exportrange" data-fmt="ics">📆 .ics</button></div>';
  return h;
}


/* ---------- demo data ---------- */
function monthHasShifts(cursor = ui.cursor) { const f = U.monthStart(cursor), e = U.monthEnd(cursor); return state.shifts.some(s => s.date >= f && s.date <= e); }
function demoBanner() {
  if (monthHasShifts()) return '';
  return '<div class="demobar"><div><b>👋 ' + t('No shifts in this month yet') + '</b><div class="muted small">' + t('Load example shifts to see how the list, hours and exports look.') + '</div></div><button class="btn primary" data-act="loaddemo">✨ ' + t('Load demo') + '</button></div>';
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
  return '<div class="card"><h2>✨ ' + t('Demo data') + '</h2><p class="muted small" style="margin-top:0">' + t('Fills the month shown in the calendar with example shifts (marked as demo). Your own shifts are never deleted.') + ' (' + fmtDate(ui.cursor, { month: 'long', year: 'numeric' }) + ')</p><div class="row"><button class="btn primary" data-act="loaddemo">✨ ' + t('Load demo') + '</button>' + (state.shifts.some(s => s.demo) ? '<button class="btn danger" data-act="removedemo">🧹 ' + t('Remove demo data') + '</button>' : '') + '</div></div>' +
    '<div class="card"><h2>📤 ' + t('Export') + '</h2><label class="f">' + t('Range') + '</label><select id="xScope">' + opt('month', ui.exportScope, t('Month shown in calendar') + ' (' + fmtDate(ui.cursor, { month: 'long', year: 'numeric' }) + ')') + opt('future', ui.exportScope, t('From today on')) + opt('all', ui.exportScope, t('All shifts')) + '</select>' +
    '<div class="row" style="margin-top:10px"><button class="btn primary" data-act="export" data-fmt="ics">📆 ' + t('Calendar (.ics)') + '</button><button class="btn" data-act="export" data-fmt="csv">📄 CSV</button><button class="btn" data-act="print">🖨️ PDF</button></div>' +
    '<p class="muted small">' + t('On iPhone: open the .ics file (Files app or share sheet) and choose “Add All” to put the shifts into Apple Calendar. Tip: export only new months – importing the same shifts twice into Apple Calendar can create duplicates.') + '</p></div>' +
    '<div class="card"><h2>📥 ' + t('Import') + '</h2><p class="muted small" style="margin-top:0">' + t('Import shifts from a .ics calendar file or a CSV (columns: date, type, start, end, break_min, note). Unknown shift names become new shift types. A .json file restores a full backup.') + '</p><button class="btn" data-act="import">' + t('Choose file…') + '</button></div>' +
    '<div class="card"><h2>💾 ' + t('Backup') + '</h2><p class="muted small" style="margin-top:0">' + t('All data is stored only in this browser on this device. Export a backup regularly (e.g. to iCloud Drive) – deleting Safari website data or the home-screen app deletes your shifts.') + '<br>' + t('Last backup') + ': <b>' + (s.lastBackup ? new Date(s.lastBackup).toLocaleString(locale()) : t('never')) + '</b></p><div class="row"><button class="btn primary" data-act="backup">' + t('Export backup (.json)') + '</button><button class="btn" data-act="import">' + t('Restore backup…') + '</button></div></div>' +
    '<div class="card"><h2>⚙️ ' + t('Settings') + '</h2><div class="two">' +
    '<div><label class="f">' + t('Appearance') + '</label><select data-set="theme">' + opt('system', s.theme, t('System')) + opt('light', s.theme, t('Light')) + opt('dark', s.theme, t('Dark')) + '</select></div>' +
    '<div><label class="f">' + t('Language') + '</label><select data-set="lang">' + opt('en', s.lang, 'English') + opt('de', s.lang, 'Deutsch') + '</select></div>' +
    '<div><label class="f">' + t('Week starts on') + '</label><select data-set="weekStart">' + opt(1, s.weekStart, t('Monday')) + opt(0, s.weekStart, t('Sunday')) + '</select></div>' +
    '<div><label class="f">' + t('Time zone for .ics') + '</label><select data-set="tz">' + ['Europe/Vienna', 'Europe/Berlin', 'Europe/Zurich', 'Europe/Rome', 'Europe/Paris', 'Europe/Amsterdam'].map(z => opt(z, s.tz, z)).join('') + opt('floating', s.tz, t('Floating (device local time)')) + '</select></div>' +
    '<div><label class="f">' + t('Default calendar view') + '</label><select data-set="defaultMode">' + opt('list', s.defaultMode || 'list', t('List')) + opt('month', s.defaultMode || 'list', t('Month')) + opt('week', s.defaultMode || 'list', t('Week')) + '</select></div>' +
    '<div><label class="f">' + t('Monthly target hours') + '</label><input type="number" min="0" step="0.5" data-set="targetHours" value="' + (s.targetHours || '') + '"></div>' +
    '<div><label class="f">' + t('Currency') + '</label><input type="text" maxlength="4" data-set="currency" value="' + U.esc(s.currency) + '"></div></div></div>' +
    '<div class="card"><h2>⚠️ ' + t('Danger zone') + '</h2><div class="row"><button class="btn danger" data-act="wipeshifts">' + t('Delete all shifts') + '</button><button class="btn danger" data-act="wipeall">' + t('Reset everything') + '</button></div></div>' +
    '<p class="muted small" style="text-align:center">ShiftBoard 1.0 · ' + t('Free & open source (MIT). Works offline. No account, no tracking.') + '<br>' + t('Independent project, not affiliated with any commercial shift app.') + '</p>';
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
function doExport(fmt, scope) {
  const [list, tag] = shiftsForScope(scope);
  if (!list.length) { toast(t('No shifts in this range.')); return; }
  if (fmt === 'ics') deliver('shifts-' + tag + '.ics', buildICS(list, state.types, { tz: state.settings.tz, calName: 'Shifts' }), 'text/calendar');
  else deliver('shifts-' + tag + '.csv', csvFor(list, scope === 'month'), 'text/csv');
}
async function exportPDF() {
  try {
    const mode = ui.mode === 'week' ? 'week' : ui.mode === 'list' ? 'list' : 'month';
    if (ui.tab !== 'cal') { ui.tab = 'cal'; render(); }
    const { blob, name } = buildPDF({ mode, cursor: ui.cursor, state, U, t, fmtDate, shiftMin, startOfWeek, money, locale: locale() });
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
  let items;
  if (lower.endsWith('.ics') || text.includes('BEGIN:VCALENDAR')) {
    items = parseICS(text).map(e => ({ id: /@shiftboard$/.test(e.uid) ? e.uid.replace(/@shiftboard$/, '') : '', date: e.date, type: e.type || e.summary, start: e.start, end: e.end, breakMin: e.breakMin, note: e.note }));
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
  commit(t('Imported') + ': ' + a + (s ? ' · ' + t('skipped') + ': ' + s : ''), snap);
}
$('#fileInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { importText(f.name, await f.text()); } catch (err) { alert(t('Import failed') + ': ' + err.message); }
});

/* ---------- events ---------- */
function onDayTap(date) {
  if (!ui.paint) return openDay(date);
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
  mode: el => { ui.mode = el.dataset.mode; state.settings.lastMode = ui.mode; save(false); render(); },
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
  saveshift: el => {
    const s = state.shifts.find(x => x.id === el.dataset.sid); const v = readShiftForm();
    if (!v.date) return alert(t('Please choose a date.'));
    Object.assign(s, v); save(); render(); openDay(s.date); toast(t('Saved'));
  },
  delshift: el => { const snap = snapshot(); const s = state.shifts.find(x => x.id === el.dataset.sid); state.shifts = state.shifts.filter(x => x !== s); save(); render(); openDay(s.date); toast(t('Shift deleted'), snap); },
  copyshift: el => { const d = $('#eCopy').value; if (!d) return alert(t('Please choose a date.')); const v = readShiftForm(); state.shifts.push({ ...v, id: U.uid(), date: d }); save(); render(); toast(t('Copied to') + ' ' + fmtDate(d, { day: 'numeric', month: 'short' })); },
  edittype: (el, e) => { if (e.target.closest('[data-act=movetype]')) return; openType(el.dataset.tid); },
  newtype: () => openType(null),
  savetype: el => saveType(el.dataset.tid),
  movetype: el => { const i = state.types.findIndex(x => x.id === el.dataset.tid), j = i + (+el.dataset.dir); if (j < 0 || j >= state.types.length) return; [state.types[i], state.types[j]] = [state.types[j], state.types[i]]; commit(); },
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
  const lr = e.target.closest('.hlist tr[data-date]'); if (lr) { openDay(lr.dataset.date); return; }
  const tab = e.target.closest('#tabbar button'); if (tab) { ui.tab = tab.dataset.tab; closeSheet(); render(); window.scrollTo(0, 0); return; }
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
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && !e.target.closest('.paintbar')) shiftPeriod(dx < 0 ? 1 : -1);
}, { passive: true });

ui.mode = MODES.includes(state.settings.lastMode) ? state.settings.lastMode : MODES.includes(state.settings.defaultMode) ? state.settings.defaultMode : 'list';
render();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW registration failed', err));
window.__shiftboard = { state, importText, csvFor, buildICS, parseICS, ui, render };
