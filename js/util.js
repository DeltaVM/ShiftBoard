export const pad = n => String(n).padStart(2, '0');
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
export function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
export function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
export function addMonths(s, n) { const d = parseYmd(s); d.setDate(1); d.setMonth(d.getMonth() + n); return ymd(d); }
export function daysInMonth(s) { const d = parseYmd(s); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); }
export function monthStart(s) { return s.slice(0, 8) + '01'; }
export function monthEnd(s) { return s.slice(0, 8) + pad(daysInMonth(s)); }
export function toMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
export function isOvernight(s, e) { return !!(s && e && toMin(e) <= toMin(s)); }
export function durationMin(start, end, brk = 0) {
  if (!start || !end) return 0;
  let a = toMin(start), b = toMin(end);
  if (b <= a) b += 1440;
  return Math.max(0, b - a - (Number(brk) || 0));
}
export function fmtHours(min) { const h = Math.floor(min / 60), m = Math.round(min % 60); return m ? h + 'h ' + pad(m) + 'm' : h + 'h'; }
export const hoursDec = min => Math.round(min / 60 * 100) / 100;
export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export function isTime(s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(s || ''); }
export function normTime(s) { const m = String(s || '').trim().match(/^(\d{1,2})[:.h]?(\d{2})$/); if (!m) return ''; const t = pad(+m[1]) + ':' + m[2]; return isTime(t) ? t : ''; }
export function normDate(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/); if (m) return m[3] + '-' + pad(+m[2]) + '-' + pad(+m[1]);
  return '';
}
export function textColor(hex) {
  const h = (hex || '#888888').replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? '#111827' : '#ffffff';
}
