import { addDays, isOvernight, ymd, pad } from './util.js?v=5';

// Standard CET/CEST rules (valid for Vienna, Berlin, Zurich, Rome, Paris, Amsterdam ...)
const VTZ_CET = tzid => [
  'BEGIN:VTIMEZONE', 'TZID:' + tzid,
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];

export function escText(s) { return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
export function unescText(s) { return String(s ?? '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }

// RFC 5545 3.1: fold lines longer than 75 octets
export function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = []; let cur = '', len = 0;
  for (const ch of line) {
    const l = enc.encode(ch).length;
    if (len + l > 75) { out.push(cur); cur = ' '; len = 1; }
    cur += ch; len += l;
  }
  out.push(cur);
  return out.join('\r\n');
}
const dt = (date, time) => date.replace(/-/g, '') + 'T' + time.replace(':', '') + '00';

export function buildICS(shifts, types, { tz = 'Europe/Vienna', calName = 'Shifts' } = {}, events = []) {
  const typeMap = new Map(types.map(t => [t.id, t]));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const floating = tz === 'floating';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ShiftBoard//ShiftBoard 1.0//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + escText(calName)];
  if (!floating) { L.push('X-WR-TIMEZONE:' + tz); L.push(...VTZ_CET(tz)); }
  for (const s of shifts) {
    const t = typeMap.get(s.typeId) || { name: 'Shift' };
    L.push('BEGIN:VEVENT', 'UID:' + s.id + '@shiftboard', 'DTSTAMP:' + stamp);
    if (s.start && s.end) {
      const endDate = isOvernight(s.start, s.end) ? addDays(s.date, 1) : s.date;
      const p = floating ? '' : ';TZID=' + tz;
      L.push('DTSTART' + p + ':' + dt(s.date, s.start), 'DTEND' + p + ':' + dt(endDate, s.end));
    } else {
      L.push('DTSTART;VALUE=DATE:' + s.date.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + addDays(s.date, 1).replace(/-/g, ''), 'TRANSP:TRANSPARENT');
    }
    L.push('SUMMARY:' + escText((t.emoji ? t.emoji + ' ' : '') + t.name));
    const desc = [];
    if (s.breakMin) desc.push('Break: ' + s.breakMin + ' min');
    if (s.note) desc.push(s.note);
    if (desc.length) L.push('DESCRIPTION:' + escText(desc.join('\n')));
    L.push('CATEGORIES:' + escText(t.name), 'X-SHIFTBOARD-TYPE:' + escText(t.name), 'END:VEVENT');
  }
  for (const e of events) {
    L.push('BEGIN:VEVENT', 'UID:' + e.id + '@shiftboard-event', 'DTSTAMP:' + stamp);
    if (!e.allDay && e.start && e.end) {
      const endDate = isOvernight(e.start, e.end) ? addDays(e.date, 1) : e.date;
      const p = floating ? '' : ';TZID=' + tz;
      L.push('DTSTART' + p + ':' + dt(e.date, e.start), 'DTEND' + p + ':' + dt(endDate, e.end));
    } else L.push('DTSTART;VALUE=DATE:' + e.date.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + addDays(e.date, 1).replace(/-/g, ''), 'TRANSP:TRANSPARENT');
    L.push('SUMMARY:' + escText(e.title || 'Event'));
    if (e.note) L.push('DESCRIPTION:' + escText(e.note));
    L.push('CATEGORIES:Event', 'X-SHIFTBOARD-KIND:event', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

function parseDT(x) {
  if (!x) return null;
  const m = x.val.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  if (!m[4]) return { date: m[1] + '-' + m[2] + '-' + m[3], allDay: true };
  if (m[7]) { const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])); return { date: ymd(d), time: pad(d.getHours()) + ':' + pad(d.getMinutes()) }; }
  return { date: m[1] + '-' + m[2] + '-' + m[3], time: m[4] + ':' + m[5] };
}

export function parseICS(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events = []; let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    const p = {}; params.forEach(x => { const [k, v] = x.split('='); p[k.toUpperCase()] = v; });
    cur[name.toUpperCase()] = { val: line.slice(i + 1), p };
  }
  return events.map(e => {
    const st = parseDT(e.DTSTART), en = parseDT(e.DTEND);
    if (!st) return null;
    let desc = unescText(e.DESCRIPTION?.val || ''); let breakMin = 0;
    const bm = desc.match(/^(?:Break|Pause): (\d+) min\n?/); if (bm) { breakMin = +bm[1]; desc = desc.slice(bm[0].length); }
    return {
      uid: e.UID?.val || '', summary: unescText(e.SUMMARY?.val || ''), type: e['X-SHIFTBOARD-TYPE'] ? unescText(e['X-SHIFTBOARD-TYPE'].val) : '',
      note: desc.trim(), breakMin, date: st.date, start: st.allDay ? '' : st.time, end: (!st.allDay && en && !en.allDay) ? en.time : '', allDay: !!st.allDay,
    };
  }).filter(Boolean);
}
