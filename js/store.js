import { uid } from './util.js?v=5';
const KEY = 'shiftboard.v1';

export function defaultTypes() {
  const de = (navigator.language || '').startsWith('de');
  const n = (en, g) => de ? g : en;
  return [
    { id: uid(), name: n('Early', 'Früh'), abbr: n('E', 'F'), emoji: '🌅', color: '#f59e0b', allDay: false, start: '07:00', end: '15:00', breakMin: 30, rate: 0 },
    { id: uid(), name: n('Late', 'Spät'), abbr: n('L', 'S'), emoji: '🌙', color: '#3b82f6', allDay: false, start: '15:00', end: '23:00', breakMin: 30, rate: 0 },
    { id: uid(), name: n('Split', 'Teildienst'), abbr: n('SP', 'T'), emoji: '✂️', color: '#14b8a6', allDay: false, start: '10:00', end: '14:00', breakMin: 0, rate: 0 },
    { id: uid(), name: n('Night', 'Nacht'), abbr: 'N', emoji: '🌃', color: '#8b5cf6', allDay: false, start: '22:00', end: '06:00', breakMin: 30, rate: 0 },
    { id: uid(), name: n('Day off', 'Frei'), abbr: 'X', emoji: '😴', color: '#22c55e', allDay: true, start: '', end: '', breakMin: 0, rate: 0 },
    { id: uid(), name: n('Vacation', 'Urlaub'), abbr: n('V', 'U'), emoji: '🌴', color: '#ec4899', allDay: true, start: '', end: '', breakMin: 0, rate: 0 },
  ];
}
export function defaultSettings() {
  return { theme: 'system', defaultMode: 'list', lastMode: null, lang: (navigator.language || 'en').startsWith('de') ? 'de' : 'en', weekStart: 0, penHintSeen: false, tz: 'Europe/Vienna', currency: '€', targetHours: 0, lastBackup: null, changesSinceBackup: 0, snoozeUntil: 0 };
}
function fresh() { return { version: 2, settings: defaultSettings(), types: defaultTypes(), shifts: [], events: [], dayNotes: {}, rotations: [] }; }

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const d = JSON.parse(raw); const n = normalize(d); if (!d.settings || !('defaultMode' in d.settings)) { n.settings.defaultMode = 'month'; } return n; } // existing users keep the month grid unless they choose otherwise
  } catch (e) { console.warn('load failed', e); }
  return fresh();
}
export function normalize(d) {
  const f = fresh();
  return {
    version: 2,
    settings: { ...f.settings, ...(d.settings || {}) }, // stored settings (e.g. weekStart) always win over new defaults
    types: Array.isArray(d.types) ? d.types : f.types,
    shifts: Array.isArray(d.shifts) ? d.shifts : [],
    dayNotes: d.dayNotes && typeof d.dayNotes === 'object' ? d.dayNotes : {},
    rotations: Array.isArray(d.rotations) ? d.rotations : [],
    events: Array.isArray(d.events) ? d.events.filter(e => e && e.id && /^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) : [], // v2: calendar events (not counted as hours)
  };
}
export const state = load();
try { const raw = localStorage.getItem(KEY); if (raw && !localStorage.getItem(KEY + '.pre-v2') && JSON.parse(raw).version !== 2) localStorage.setItem(KEY + '.pre-v2', raw); } catch (e) { /* ignore */ }

export function save(countChange = true) {
  if (countChange) state.settings.changesSinceBackup = (state.settings.changesSinceBackup || 0) + 1;
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { alert('Saving failed (storage full or private mode): ' + e.message); }
}
export function snapshot() { return JSON.stringify({ types: state.types, shifts: state.shifts, events: state.events, dayNotes: state.dayNotes, rotations: state.rotations }); }
export function restore(snap) { Object.assign(state, JSON.parse(snap)); save(); }
export function replaceAll(d) { const n = normalize(d); Object.keys(state).forEach(k => delete state[k]); Object.assign(state, n); save(); }
export function backupObject() {
  return { app: 'ShiftBoard', format: 1, exportedAt: new Date().toISOString(), data: { settings: state.settings, types: state.types, shifts: state.shifts, events: state.events, dayNotes: state.dayNotes, rotations: state.rotations } };
}
export function validateBackup(obj) {
  const d = obj && obj.data ? obj.data : obj;
  if (!d || !Array.isArray(d.types) || !Array.isArray(d.shifts)) throw new Error('Not a ShiftBoard backup (types/shifts missing)');
  for (const s of d.shifts) if (!s.id || !/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) throw new Error('Invalid shift entry in backup');
  return d;
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
