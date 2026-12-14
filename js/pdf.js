// ShiftBoard PDF export: builds a real PDF of the shown month, list or week with jsPDF (vendored, works offline).
import { jsPDF } from './vendor/jspdf.es.min.js?v=5';
import * as H from './hours.js?v=5';

const hex = h => { h = (h || '#888888').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lum = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? [17, 24, 39] : [255, 255, 255];
const mix = (c, f) => c.map(v => Math.round(v + (255 - v) * f)); // lighten towards white

function fit(doc, text, maxW) {
  text = String(text ?? '');
  if (doc.getTextWidth(text) <= maxW) return text;
  while (text.length > 1 && doc.getTextWidth(text + '…') > maxW) text = text.slice(0, -1);
  return text + '…';
}
const timed = s => !!(s.start && s.end);

// opts: { mode:'month'|'list'|'week', cursor, state, U, t, fmtDate, shiftMin, startOfWeek, money, locale }
export function buildPDF(o) {
  const { state, U } = o;
  o.de = state.settings.lang === 'de';
  o.wkLabel = d => (o.de ? 'KW ' : 'W') + (+H.isoWeekKey(d).slice(6));
  const typeById = id => state.types.find(x => x.id === id);
  const idx = new Map();
  for (const s of state.shifts) { if (!idx.has(s.date)) idx.set(s.date, []); idx.get(s.date).push(s); }
  for (const l of idx.values()) l.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const week = o.mode === 'week', list = o.mode === 'list';
  const from = week ? o.startOfWeek(o.cursor) : U.monthStart(o.cursor);
  const to = week ? U.addDays(from, 6) : U.monthEnd(o.cursor);
  const title = week ? o.fmtDate(from, { day: 'numeric', month: 'short' }) + ' – ' + o.fmtDate(to, { day: 'numeric', month: 'short', year: 'numeric' })
    : o.fmtDate(from, { month: 'long', year: 'numeric' });

  const doc = new jsPDF({ orientation: week || list ? 'portrait' : 'landscape', unit: 'mm', format: 'a4', compress: true });
  const W = doc.internal.pageSize.getWidth(), Hh = doc.internal.pageSize.getHeight(), M = 10;
  doc.setProperties({ title: 'ShiftBoard ' + title, creator: 'ShiftBoard' });
  const header = () => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(17, 24, 39);
    doc.text('ShiftBoard · ' + title + (list ? ' · ' + o.t('List') : ''), M, M + 5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(107, 114, 128);
    doc.text(o.t('Created') + ' ' + new Date().toLocaleDateString(o.locale), W - M, M + 5, { align: 'right' });
  };
  header();
  if (week) {
    const summaryTop = Hh - M - 30;
    drawWeek(doc, o, idx, typeById, from, M, M + 10, W - 2 * M);
    drawSummary(doc, o, typeById, from, to, M, summaryTop, W - 2 * M, Hh - M - summaryTop);
  } else if (list) {
    drawList(doc, o, idx, typeById, from, M, W, Hh, header);
  } else {
    const summaryTop = Hh - M - 30;
    drawMonth(doc, o, idx, typeById, from, M, M + 10, W - 2 * M, summaryTop - (M + 10) - 3);
    drawSummary(doc, o, typeById, from, to, M, summaryTop, W - 2 * M, Hh - M - summaryTop);
  }
  const suffix = week ? from + '_' + to : from.slice(0, 7) + (list ? '-list' : '');
  return { blob: doc.output('blob'), name: 'shiftboard-' + suffix + '.pdf' };
}

function totals(o, idx, from, to) {
  let min = 0, brk = 0, n = 0;
  for (let d = from; d <= to; d = o.U.addDays(d, 1)) for (const s of idx.get(d) || []) { n++; min += H.workedMin(s); if (timed(s)) brk += +s.breakMin || 0; }
  return { min, brk, n };
}

function drawMonth(doc, o, idx, typeById, first, x0, y0, w, h) {
  const { U, state } = o;
  const gs = o.startOfWeek(first), dim = U.daysInMonth(first), month = first.slice(0, 7);
  const lead = Math.round((U.parseYmd(first) - U.parseYmd(gs)) / 864e5), rows = Math.ceil((lead + dim) / 7);
  const wkW = 22, cw = (w - wkW) / 7, headH = 6, ch = (h - headH) / rows;
  doc.setFontSize(8); doc.setFont('helvetica', 'bold');
  for (let i = 0; i < 7; i++) {
    const d = U.addDays(gs, i);
    doc.setFillColor(238, 240, 247); doc.rect(x0 + i * cw, y0, cw, headH, 'F');
    doc.setTextColor(55, 65, 81); doc.text(o.fmtDate(d, { weekday: 'short' }), x0 + i * cw + cw / 2, y0 + 4.2, { align: 'center' });
  }
  doc.setFillColor(224, 227, 240); doc.rect(x0 + 7 * cw, y0, wkW, headH, 'F');
  doc.setTextColor(55, 65, 81); doc.text(o.t('Week total'), x0 + 7 * cw + wkW / 2, y0 + 4.2, { align: 'center' });
  for (let i = 0; i < rows * 7; i++) {
    const d = U.addDays(gs, i), col = i % 7, row = Math.floor(i / 7);
    const x = x0 + col * cw, y = y0 + headH + row * ch, other = d.slice(0, 7) !== month;
    const dow = U.parseYmd(d).getDay();
    doc.setFillColor(other ? 250 : (dow === 0 || dow === 6) ? 246 : 255, other ? 250 : (dow === 0 || dow === 6) ? 247 : 255, other ? 252 : (dow === 0 || dow === 6) ? 251 : 255);
    doc.setDrawColor(190, 194, 206); doc.setLineWidth(0.2); doc.rect(x, y, cw, ch, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(other ? 170 : 17, other ? 174 : 24, other ? 184 : 39);
    doc.text(String(+d.slice(8)), x + 1.5, y + 3.8);
    const list = idx.get(d) || [];
    const lineH = 6.6, maxLines = Math.max(1, Math.floor((ch - 5.5) / lineH));
    let yy = y + 5.2;
    const shown = list.length > maxLines ? maxLines - 1 : maxLines;
    list.slice(0, shown).forEach(s => {
      const ty = typeById(s.typeId) || { color: '#888', name: '?', abbr: '?' };
      const c = hex(ty.color);
      doc.setFillColor(...c); doc.roundedRect(x + 1, yy, cw - 2, lineH - 0.6, 0.8, 0.8, 'F');
      doc.setTextColor(...lum(c)); doc.setFontSize(6.3);
      doc.setFont('helvetica', 'bold');
      doc.text(fit(doc, (ty.abbr || ty.name) + (timed(s) ? '  ' + s.start + '–' + H.endLabel(s) : ''), cw - 3.5), x + 1.8, yy + 2.6);
      doc.setFont('helvetica', 'normal');
      doc.text(fit(doc, o.t('Worked') + ' ' + H.hmm(H.workedMin(s)) + (timed(s) && s.breakMin ? ' (' + o.t('Break') + ' ' + s.breakMin + 'm)' : ''), cw - 3.5), x + 1.8, yy + 5.2);
      yy += lineH;
    });
    if (list.length > maxLines) { doc.setFontSize(6); doc.setTextColor(75, 85, 99); doc.text('+' + (list.length - shown), x + 1.8, yy + 2.6); }
    const dm = list.reduce((a, s) => a + H.workedMin(s), 0);
    if (dm) { doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(55, 65, 81); doc.text(H.hmm(dm), x + cw - 1.5, y + 3.6, { align: 'right' }); }
    if (state.dayNotes[d]) { doc.setFillColor(79, 70, 229); doc.circle(x + cw - 2, y + ch - 2, 0.7, 'F'); }
    if (col === 6) {
      const wFrom = U.addDays(d, -6);
      const tt = totals(o, idx, wFrom, d);
      const x2 = x0 + 7 * cw;
      doc.setFillColor(238, 240, 247); doc.rect(x2, y, wkW, ch, 'FD');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(75, 85, 99);
      doc.text(o.wkLabel(d), x2 + wkW / 2, y + 4, { align: 'center' });
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(17, 24, 39);
      doc.text(H.hmm(tt.min), x2 + wkW / 2, y + ch / 2 + 2, { align: 'center' });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6); doc.setTextColor(75, 85, 99);
      doc.text(H.dec(tt.min, o.de) + ' h', x2 + wkW / 2, y + ch / 2 + 5.5, { align: 'center' });
    }
  }
}

function drawWeek(doc, o, idx, typeById, from, x0, y0, w) {
  const { U, state } = o;
  const cols = [x0 + 3, x0 + 40, x0 + 92, x0 + 110, x0 + 128, x0 + 150, x0 + w - 3];
  // column header
  doc.setFillColor(238, 240, 247); doc.rect(x0, y0, w, 6, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(55, 65, 81);
  doc.text(o.t('Date'), cols[0], y0 + 4.1); doc.text(o.t('Shift'), cols[1], y0 + 4.1);
  doc.text(o.t('Start'), cols[2], y0 + 4.1); doc.text(o.t('End'), cols[3], y0 + 4.1);
  doc.text(o.t('Break'), cols[4] + 16, y0 + 4.1, { align: 'right' }); doc.text(o.t('Worked'), cols[6], y0 + 4.1, { align: 'right' });
  let y = y0 + 6, wkMin = 0, wkBrk = 0;
  for (let i = 0; i < 7; i++) {
    const d = U.addDays(from, i), list = idx.get(d) || [], dow = U.parseYmd(d).getDay();
    const rh = Math.max(12, 5 + Math.max(1, list.length) * 5.2 + 5.5);
    doc.setFillColor((dow === 0 || dow === 6) ? 248 : 255, (dow === 0 || dow === 6) ? 249 : 255, (dow === 0 || dow === 6) ? 252 : 255);
    doc.setDrawColor(190, 194, 206); doc.setLineWidth(0.2); doc.rect(x0, y, w, rh, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(17, 24, 39);
    doc.text(o.fmtDate(d, { weekday: 'long' }), cols[0], y + 6);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(75, 85, 99);
    doc.text(o.fmtDate(d, { day: 'numeric', month: 'short' }), cols[0], y + 10.5);
    let yy = y + 6, dMin = 0, dBrk = 0;
    if (!list.length) { doc.setFontSize(8.5); doc.setTextColor(156, 163, 175); doc.text('–', cols[1], yy); }
    for (const s of list) {
      const ty = typeById(s.typeId) || { color: '#888', name: '?' };
      doc.setFillColor(...hex(ty.color)); doc.roundedRect(cols[1], yy - 3.4, 3.6, 3.6, 0.7, 0.7, 'F');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(17, 24, 39);
      doc.text(fit(doc, ty.name + (s.note ? ' · ' + s.note : ''), 46), cols[1] + 5.5, yy);
      if (timed(s)) {
        doc.text(s.start, cols[2], yy); doc.text(H.endLabel(s), cols[3], yy);
        doc.text(s.breakMin ? s.breakMin + ' min' : '–', cols[4] + 16, yy, { align: 'right' });
        dBrk += +s.breakMin || 0;
      } else { doc.setTextColor(107, 114, 128); doc.text(o.t('All day') + ' · 0 h', cols[2], yy); }
      doc.setFont('helvetica', 'bold'); doc.setTextColor(17, 24, 39);
      doc.text(H.hmm(H.workedMin(s)), cols[6], yy, { align: 'right' });
      dMin += H.workedMin(s);
      yy += 5.2;
    }
    // daily total line
    const ty0 = y + rh - 2.2;
    doc.setDrawColor(210, 214, 224); doc.line(cols[1], ty0 - 3.4, x0 + w - 3, ty0 - 3.4);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(55, 65, 81);
    doc.text(o.t('Daily total'), cols[1], ty0);
    doc.text(dBrk ? dBrk + ' min' : '–', cols[4] + 16, ty0, { align: 'right' });
    doc.text(H.hmm(dMin) + '  (' + H.dec(dMin, o.de) + ' h)', cols[6], ty0, { align: 'right' });
    if (state.dayNotes[d]) { doc.setFont('helvetica', 'italic'); doc.setFontSize(7); doc.setTextColor(79, 70, 229); doc.text(fit(doc, '📝 ' + state.dayNotes[d], 34), cols[0], y + rh - 2.2); }
    wkMin += dMin; wkBrk += dBrk;
    y += rh;
  }
  doc.setFillColor(224, 227, 240); doc.rect(x0, y, w, 7, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(17, 24, 39);
  doc.text(o.t('Week total'), cols[0], y + 4.8);
  doc.text(wkBrk + ' min', cols[4] + 16, y + 4.8, { align: 'right' });
  doc.text(H.hmm(wkMin) + '  (' + H.dec(wkMin, o.de) + ' h)', cols[6], y + 4.8, { align: 'right' });
}

function drawList(doc, o, idx, typeById, first, M, W, Hh, header) {
  const { U, state } = o;
  const dim = U.daysInMonth(first);
  const x = [M, M + 24, M + 78, M + 96, M + 114, M + 140, W - M];
  const rowH = 5.6;
  let y = 0;
  const tableHead = () => {
    doc.setFillColor(238, 240, 247); doc.rect(M, y, W - 2 * M, 6, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(55, 65, 81);
    [o.t('Date'), o.t('Shift'), o.t('Start'), o.t('End')].forEach((s, i) => doc.text(s, x[i] + 1.5, y + 4.1));
    doc.text(o.t('Break'), x[5] - 1.5, y + 4.1, { align: 'right' }); doc.text(o.t('Worked'), x[6] - 1.5, y + 4.1, { align: 'right' });
    y += 6;
  };
  y = M + 10; tableHead();
  const need = h => { if (y + h > Hh - M) { doc.addPage(); header(); y = M + 10; tableHead(); } };
  let totMin = 0, totBrk = 0, wkMin = 0, wkBrk = 0;
  for (let i = 1; i <= dim; i++) {
    const d = first.slice(0, 8) + U.pad(i), list = idx.get(d) || [], dow = U.parseYmd(d).getDay();
    const dateTxt = o.fmtDate(d, { weekday: 'short' }) + ' ' + U.pad(i) + '.' + d.slice(5, 7) + '.';
    if (!list.length) {
      need(rowH);
      doc.setFillColor(252, 252, 253); doc.rect(M, y, W - 2 * M, rowH, 'F');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(170, 174, 184);
      doc.text(dateTxt, x[0] + 1.5, y + 3.9); for (let k = 1; k <= 4; k++) doc.text('–', k < 4 ? x[k] + 1.5 : x[k + 1] - 1.5, y + 3.9, k < 4 ? {} : { align: 'right' });
      y += rowH;
    }
    list.forEach((s, j) => {
      need(rowH);
      const ty = typeById(s.typeId) || { color: '#888', name: '?' };
      if (dow === 0 || dow === 6) { doc.setFillColor(246, 247, 251); doc.rect(M, y, W - 2 * M, rowH, 'F'); }
      doc.setFontSize(8.5); doc.setTextColor(17, 24, 39);
      doc.setFont('helvetica', 'bold'); if (!j) doc.text(dateTxt, x[0] + 1.5, y + 3.9);
      doc.setFillColor(...hex(ty.color)); doc.roundedRect(x[1] + 1.5, y + 1.3, 3.2, 3.2, 0.6, 0.6, 'F');
      doc.setFont('helvetica', 'normal'); doc.text(fit(doc, ty.name + (s.note ? ' · ' + s.note : ''), 48), x[1] + 6, y + 3.9);
      if (timed(s)) { doc.text(s.start, x[2] + 1.5, y + 3.9); doc.text(H.endLabel(s), x[3] + 1.5, y + 3.9); doc.text(s.breakMin ? s.breakMin + ' min' : '–', x[5] - 1.5, y + 3.9, { align: 'right' }); totBrk += +s.breakMin || 0; wkBrk += +s.breakMin || 0; }
      else { doc.setTextColor(107, 114, 128); doc.text('–', x[2] + 1.5, y + 3.9); doc.text('–', x[3] + 1.5, y + 3.9); doc.text('–', x[5] - 1.5, y + 3.9, { align: 'right' }); }
      doc.setTextColor(17, 24, 39); doc.setFont('helvetica', 'bold'); doc.text(H.hmm(H.workedMin(s)), x[6] - 1.5, y + 3.9, { align: 'right' });
      totMin += H.workedMin(s); wkMin += H.workedMin(s);
      y += rowH;
    });
    if (state.dayNotes[d]) { need(4.5); doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(79, 70, 229); doc.text(fit(doc, o.t('Day note') + ': ' + state.dayNotes[d], W - 2 * M - 26), x[1] + 6, y + 3.2); y += 4.5; }
    doc.setDrawColor(225, 228, 236); doc.setLineWidth(0.15); doc.line(M, y, W - M, y);
    if (dow === 0 || i === dim) {
      need(5.4);
      doc.setFillColor(238, 240, 247); doc.rect(M, y, W - 2 * M, 5.4, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(55, 65, 81);
      doc.text(o.t('Week total') + ' · ' + o.wkLabel(d), x[1] + 1.5, y + 3.8);
      doc.text(wkBrk ? wkBrk + ' min' : '–', x[5] - 1.5, y + 3.8, { align: 'right' }); doc.text(H.hmm(wkMin), x[6] - 1.5, y + 3.8, { align: 'right' });
      y += 5.4; wkMin = 0; wkBrk = 0;
    }
  }
  need(14);
  doc.setFillColor(224, 227, 240); doc.rect(M, y, W - 2 * M, 7.5, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(17, 24, 39);
  doc.text(o.t('Month total'), x[0] + 1.5, y + 5);
  doc.text(totBrk + ' min', x[5] - 1.5, y + 5, { align: 'right' });
  doc.text(H.hmm(totMin) + '  (' + H.dec(totMin, o.de) + ' h)', x[6] - 1.5, y + 5, { align: 'right' });
  y += 10;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(107, 114, 128);
  doc.text(o.t('Worked') + ' = ' + o.t('net hours after break') + ' · +1 = ' + o.t('ends next day'), M, y);
}

function drawSummary(doc, o, typeById, from, to, x0, y0, w, h) {
  const { U, state } = o;
  const rows = new Map(state.types.map(ty => [ty.id, { ty, n: 0, min: 0, brk: 0, pay: 0 }]));
  for (const s of state.shifts) if (s.date >= from && s.date <= to) { const r = rows.get(s.typeId); if (!r) continue; const m = H.workedMin(s); r.n++; r.min += m; r.pay += m / 60 * (+r.ty.rate || 0); if (timed(s)) r.brk += +s.breakMin || 0; }
  const list = [...rows.values()].filter(r => r.n);
  const tot = list.reduce((a, r) => ({ n: a.n + r.n, min: a.min + r.min, brk: a.brk + r.brk, pay: a.pay + r.pay }), { n: 0, min: 0, brk: 0, pay: 0 });
  const anyPay = state.types.some(ty => +ty.rate);
  doc.setDrawColor(190, 194, 206); doc.setLineWidth(0.2); doc.line(x0, y0, x0 + w, y0);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(17, 24, 39);
  doc.text((o.mode === 'week' ? o.t('Week total') : o.t('Month total')) + '     ' + o.t('Entries') + ': ' + tot.n + '     ' + o.t('Worked') + ': ' + H.hmm(tot.min) + ' (' + H.dec(tot.min, o.de) + ' h)     ' + o.t('Break') + ': ' + tot.brk + ' min' + (anyPay ? '     ' + o.t('Pay') + ': ' + o.money(tot.pay) : ''), x0, y0 + 6);
  let x = x0, y = y0 + 12;
  doc.setFontSize(8);
  for (const r of list) {
    const c = hex(r.ty.color);
    const txt = (r.ty.name || '') + ': ' + r.n + '× · ' + (r.ty.allDay ? '0:00' : H.hmm(r.min)) + (anyPay && r.ty.rate ? ' · ' + o.money(r.pay) : '');
    const tw = doc.getTextWidth(txt) + 7;
    if (x + tw > x0 + w) { x = x0; y += 6; }
    if (y > y0 + h) break;
    doc.setFillColor(...mix(c, 0.75)); doc.roundedRect(x, y - 3.6, tw, 5, 1, 1, 'F');
    doc.setFillColor(...c); doc.circle(x + 2.5, y - 1.1, 1.2, 'F');
    doc.setTextColor(17, 24, 39); doc.setFont('helvetica', 'normal'); doc.text(txt, x + 5, y);
    x += tw + 2.5;
  }
  y += 7; x = x0;
  if (y <= y0 + h) {
    doc.setFontSize(7); doc.setTextColor(107, 114, 128);
    for (const ty of state.types.filter(x => !x.hidden)) {
      const txt = (ty.abbr ? ty.abbr + ' = ' : '') + ty.name + (ty.start && !ty.allDay ? ' (' + ty.start + '–' + ty.end + (U.toMin(ty.end) <= U.toMin(ty.start) ? '+1' : '') + ')' : '');
      const tw = doc.getTextWidth(txt) + 6;
      if (x + tw > x0 + w) { x = x0; y += 4.5; }
      if (y > y0 + h + 2) break;
      doc.setFillColor(...hex(ty.color)); doc.circle(x + 1.3, y - 0.9, 1.1, 'F');
      doc.text(txt, x + 3.5, y);
      x += tw + 2;
    }
  }
  doc.setFontSize(6.5); doc.setTextColor(107, 114, 128);
  doc.text(o.t('Worked') + ' = ' + o.t('net hours after break') + ' · +1 = ' + o.t('ends next day'), x0 + w, y0 + 6, { align: 'right' });
}
