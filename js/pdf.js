// ShiftBoard PDF export: builds a real PDF of the shown month or week with jsPDF (vendored, works offline).
import { jsPDF } from './vendor/jspdf.es.min.js';

const hex = h => { h = (h || '#888888').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lum = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? [17, 24, 39] : [255, 255, 255];
const mix = (c, f) => c.map(v => Math.round(v + (255 - v) * f)); // lighten towards white

function fit(doc, text, maxW) {
  text = String(text ?? '');
  if (doc.getTextWidth(text) <= maxW) return text;
  while (text.length > 1 && doc.getTextWidth(text + '…') > maxW) text = text.slice(0, -1);
  return text + '…';
}

// opts: { mode:'month'|'week', cursor, state, U, t, fmtDate, shiftMin, startOfWeek, money, locale }
export function buildPDF(o) {
  const { state, U } = o;
  const typeById = id => state.types.find(x => x.id === id);
  const idx = new Map();
  for (const s of state.shifts) { if (!idx.has(s.date)) idx.set(s.date, []); idx.get(s.date).push(s); }
  for (const l of idx.values()) l.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const week = o.mode === 'week';
  const from = week ? o.startOfWeek(o.cursor) : U.monthStart(o.cursor);
  const to = week ? U.addDays(from, 6) : U.monthEnd(o.cursor);
  const title = week ? o.fmtDate(from, { day: 'numeric', month: 'short' }) + ' – ' + o.fmtDate(to, { day: 'numeric', month: 'short', year: 'numeric' })
    : o.fmtDate(from, { month: 'long', year: 'numeric' });

  const doc = new jsPDF({ orientation: week ? 'portrait' : 'landscape', unit: 'mm', format: 'a4', compress: true });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10;
  doc.setProperties({ title: 'ShiftBoard ' + title, creator: 'ShiftBoard' });

  // header
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(17, 24, 39);
  doc.text('ShiftBoard · ' + title, M, M + 5);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(107, 114, 128);
  doc.text(o.t('Created') + ' ' + new Date().toLocaleDateString(o.locale), W - M, M + 5, { align: 'right' });

  const summaryTop = H - M - 34; // reserve bottom area for totals
  if (!week) drawMonth(doc, o, idx, typeById, from, M, M + 10, W - 2 * M, summaryTop - (M + 10) - 3);
  else drawWeek(doc, o, idx, typeById, from, M, M + 10, W - 2 * M, summaryTop - (M + 10) - 3);
  drawSummary(doc, o, typeById, from, to, M, summaryTop, W - 2 * M, H - M - summaryTop);
  return { blob: doc.output('blob'), name: 'shiftboard-' + (week ? from + '_' + to : from.slice(0, 7)) + '.pdf' };
}

function drawMonth(doc, o, idx, typeById, first, x0, y0, w, h) {
  const { U, state } = o;
  const gs = o.startOfWeek(first), dim = U.daysInMonth(first), month = first.slice(0, 7);
  const lead = Math.round((U.parseYmd(first) - U.parseYmd(gs)) / 864e5), rows = Math.ceil((lead + dim) / 7);
  const cw = w / 7, headH = 6, ch = (h - headH) / rows;
  doc.setFontSize(8); doc.setFont('helvetica', 'bold');
  for (let i = 0; i < 7; i++) {
    const d = U.addDays(gs, i);
    doc.setFillColor(238, 240, 247); doc.rect(x0 + i * cw, y0, cw, headH, 'F');
    doc.setTextColor(55, 65, 81); doc.text(o.fmtDate(d, { weekday: 'short' }), x0 + i * cw + cw / 2, y0 + 4.2, { align: 'center' });
  }
  for (let i = 0; i < rows * 7; i++) {
    const d = U.addDays(gs, i), col = i % 7, row = Math.floor(i / 7);
    const x = x0 + col * cw, y = y0 + headH + row * ch, other = d.slice(0, 7) !== month;
    const dow = U.parseYmd(d).getDay();
    doc.setFillColor(other ? 250 : (dow === 0 || dow === 6) ? 246 : 255, other ? 250 : (dow === 0 || dow === 6) ? 247 : 255, other ? 252 : (dow === 0 || dow === 6) ? 251 : 255);
    doc.setDrawColor(190, 194, 206); doc.setLineWidth(0.2); doc.rect(x, y, cw, ch, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(other ? 170 : 17, other ? 174 : 24, other ? 184 : 39);
    doc.text(String(+d.slice(8)), x + 1.5, y + 3.8);
    const list = idx.get(d) || [];
    const lineH = 4.2, maxLines = Math.max(1, Math.floor((ch - 5.5) / lineH));
    let yy = y + 5.2;
    list.slice(0, list.length > maxLines ? maxLines - 1 : maxLines).forEach(s => {
      const ty = typeById(s.typeId) || { color: '#888', name: '?', abbr: '?' };
      const c = hex(ty.color);
      doc.setFillColor(...c); doc.roundedRect(x + 1, yy, cw - 2, lineH - 0.6, 0.8, 0.8, 'F');
      doc.setTextColor(...lum(c)); doc.setFontSize(6.5); doc.setFont('helvetica', 'bold');
      const label = (ty.abbr || ty.name) + (s.start ? '  ' + s.start + '–' + s.end : '');
      doc.text(fit(doc, label, cw - 3.5), x + 1.8, yy + lineH - 1.9);
      yy += lineH;
    });
    if (list.length > maxLines) { doc.setFontSize(6); doc.setTextColor(75, 85, 99); doc.text('+' + (list.length - (maxLines - 1)), x + 1.8, yy + lineH - 1.9); }
    if (state.dayNotes[d]) { doc.setFillColor(79, 70, 229); doc.circle(x + cw - 2, y + 2.4, 0.7, 'F'); }
  }
}

function drawWeek(doc, o, idx, typeById, from, x0, y0, w, h) {
  const { U, state } = o;
  const rh = h / 7;
  for (let i = 0; i < 7; i++) {
    const d = U.addDays(from, i), y = y0 + i * rh, dow = U.parseYmd(d).getDay();
    doc.setFillColor((dow === 0 || dow === 6) ? 246 : 255, (dow === 0 || dow === 6) ? 247 : 255, (dow === 0 || dow === 6) ? 251 : 255);
    doc.setDrawColor(190, 194, 206); doc.setLineWidth(0.2); doc.rect(x0, y, w, rh, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(17, 24, 39);
    doc.text(o.fmtDate(d, { weekday: 'long' }), x0 + 3, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(75, 85, 99);
    doc.text(o.fmtDate(d, { day: 'numeric', month: 'short' }), x0 + 3, y + 11);
    const list = idx.get(d) || [];
    let yy = y + 5.5, dayMin = 0;
    if (!list.length) { doc.setFontSize(8.5); doc.setTextColor(156, 163, 175); doc.text(o.t('No shifts'), x0 + 42, yy); }
    for (const s of list) {
      const ty = typeById(s.typeId) || { color: '#888', name: '?' };
      const c = hex(ty.color), min = o.shiftMin(s); dayMin += min;
      doc.setFillColor(...c); doc.roundedRect(x0 + 42, yy - 3.6, 4, 4, 0.8, 0.8, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(17, 24, 39);
      doc.text(fit(doc, ty.name, 45), x0 + 48, yy);
      doc.setFont('helvetica', 'normal');
      doc.text(s.start ? s.start + '–' + s.end : o.t('All day'), x0 + 95, yy);
      if (s.breakMin) doc.text(o.t('Break') + ' ' + s.breakMin + 'm', x0 + 122, yy);
      if (min) doc.text(U.fmtHours(min), x0 + 150, yy);
      if (s.note) { doc.setTextColor(75, 85, 99); doc.text(fit(doc, s.note, w - 168), x0 + 165, yy); }
      yy += 5;
      if (yy > y + rh - 1) break;
    }
    if (dayMin) { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(17, 24, 39); doc.text(U.fmtHours(dayMin), x0 + w - 3, y + 6, { align: 'right' }); }
    if (state.dayNotes[d]) { doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(79, 70, 229); doc.text(fit(doc, o.t('Day note') + ': ' + state.dayNotes[d], 36), x0 + 3, y + rh - 2); }
  }
}

function drawSummary(doc, o, typeById, from, to, x0, y0, w, h) {
  const { U, state } = o;
  const rows = new Map(state.types.map(ty => [ty.id, { ty, n: 0, min: 0, pay: 0 }]));
  for (const s of state.shifts) if (s.date >= from && s.date <= to) { const r = rows.get(s.typeId); if (!r) continue; const m = o.shiftMin(s); r.n++; r.min += m; r.pay += m / 60 * (+r.ty.rate || 0); }
  const list = [...rows.values()].filter(r => r.n);
  const tot = list.reduce((a, r) => ({ n: a.n + r.n, min: a.min + r.min, pay: a.pay + r.pay }), { n: 0, min: 0, pay: 0 });
  const anyPay = state.types.some(ty => +ty.rate);
  doc.setDrawColor(190, 194, 206); doc.setLineWidth(0.2); doc.line(x0, y0, x0 + w, y0);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(17, 24, 39);
  doc.text(o.t('Entries') + ': ' + tot.n + '     ' + o.t('Hours') + ': ' + U.fmtHours(tot.min) + (anyPay ? '     ' + o.t('Pay') + ': ' + o.money(tot.pay) : ''), x0, y0 + 6);
  // per-type totals as wrapped chips
  let x = x0, y = y0 + 12;
  doc.setFontSize(8);
  for (const r of list) {
    const c = hex(r.ty.color);
    const txt = (r.ty.name || '') + ': ' + r.n + '× · ' + (r.ty.allDay ? '–' : U.fmtHours(r.min)) + (anyPay && r.ty.rate ? ' · ' + o.money(r.pay) : '');
    const tw = doc.getTextWidth(txt) + 7;
    if (x + tw > x0 + w) { x = x0; y += 6; }
    if (y > y0 + h) break;
    doc.setFillColor(...mix(c, 0.75)); doc.roundedRect(x, y - 3.6, tw, 5, 1, 1, 'F');
    doc.setFillColor(...c); doc.circle(x + 2.5, y - 1.1, 1.2, 'F');
    doc.setTextColor(17, 24, 39); doc.setFont('helvetica', 'normal'); doc.text(txt, x + 5, y);
    x += tw + 2.5;
  }
  // legend of all types
  y += 7; x = x0;
  if (y <= y0 + h) {
    doc.setFontSize(7); doc.setTextColor(107, 114, 128);
    for (const ty of state.types) {
      const txt = (ty.abbr ? ty.abbr + ' = ' : '') + ty.name + (ty.start && !ty.allDay ? ' (' + ty.start + '–' + ty.end + ')' : '');
      const tw = doc.getTextWidth(txt) + 6;
      if (x + tw > x0 + w) { x = x0; y += 4.5; }
      if (y > y0 + h + 2) break;
      doc.setFillColor(...hex(ty.color)); doc.circle(x + 1.3, y - 0.9, 1.1, 'F');
      doc.text(txt, x + 3.5, y);
      x += tw + 2;
    }
  }
}
