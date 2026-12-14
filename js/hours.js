// Shared working-hours helpers for the CSV export, PDF export and list view.
import * as U from './util.js?v=5';

export const workedMin = s => (s.start && s.end ? U.durationMin(s.start, s.end, s.breakMin) : 0);
export const isOvernight = s => !!(s.start && s.end && U.toMin(s.end) <= U.toMin(s.start));
export const hmm = min => Math.floor(min / 60) + ':' + U.pad(Math.round(min % 60));
export const dec = (min, de) => { const v = (Math.round(min / 60 * 100) / 100).toFixed(2); return de ? v.replace('.', ',') : v; };
export const endLabel = s => (s.end ? s.end + (isOvernight(s) ? '+1' : '') : '');

// ISO week key, e.g. "2026-W51" (ISO weeks always start on Monday).
export function isoWeekKey(ymd) {
  const d = U.parseYmd(ymd); const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const wk = Math.ceil(((t - y0) / 864e5 + 1) / 7);
  return t.getUTCFullYear() + '-W' + U.pad(wk);
}
