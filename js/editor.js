// ShiftBoard shift editor: full-screen sheet modelled on the iOS "New Shift" screen.
// Start/End halves, -1m / now / +1m, keypad entry and a scroll-snap wheel (hours + 5-minute steps).
import * as U from './util.js?v=5';

export const PALETTE = ['#ff375f', '#ff453a', '#ff9f0a', '#ffd60a', '#30d158', '#2ec4a6', '#64d2ff', '#0a84ff', '#5e5ce6', '#bf5af2', '#ac8e68', '#8e8e93'];
const IH = 36; // wheel row height (px)
const X = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const KEYPAD = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">' + [5, 12, 19].map(y => [5, 12, 19].map(x => '<circle cx="' + x + '" cy="' + y + '" r="2"/>').join('')).join('') + '</svg>';
const fg = c => U.textColor(c);
const autoAbbr = s => { const w = String(s || '').trim().split(/\s+/).filter(Boolean); return (w.length > 1 ? w.slice(0, 2).map(x => x[0]).join('') : (w[0] || '').slice(0, 2)).toUpperCase(); };
const nowHM = () => { const d = new Date(); return U.pad(d.getHours()) + ':' + U.pad(d.getMinutes()); };
const addMin = (hm, n) => { let m = (U.toMin(hm) + n) % 1440; if (m < 0) m += 1440; return U.pad(Math.floor(m / 60)) + ':' + U.pad(m % 60); };

/**
 * o: { t, mode:'new'|'edit', date, title, abbr, color, start, end, breakMin, note, allDay, typeId, types,
 *      onSave(v), onDelete(), onCopy(date, v) }
 */
export function openEditor(o) {
  const t = o.t, esc = U.esc, edit = o.mode === 'edit';
  const v = { title: o.title || '', abbr: o.abbr || '', color: o.color || PALETTE[5], start: o.start || '09:00', end: o.end || '17:00', breakMin: +o.breakMin || 0, note: o.note || '', date: o.date, allDay: !!o.allDay, saveAsType: o.saveAsType !== false, typeId: o.typeId };
  let sel = 'start', abbrTouched = !!o.abbr, lock = 0, timer = null;
  const wheel = (n, step) => '<div class="wpad"></div><div class="wpad"></div>' + Array.from({ length: n }, (_, i) => '<div class="wi" data-i="' + i + '">' + U.pad(i * step) + '</div>').join('') + '<div class="wpad"></div><div class="wpad"></div>';
  const root = document.createElement('div');
  root.className = 'editor'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
  root.innerHTML =
    '<div class="ed-top"><button class="ed-x" data-e="close" aria-label="' + t('Close') + '">' + X + '</button><div class="ed-title">' + (edit ? t('Edit Shift') : t('New Shift')) + '</div><button class="ed-save" data-e="save">' + t('Save') + '</button></div>' +
    '<div class="ed-body">' +
    '<div class="group">' +
    (edit
      ? '<label class="grow"><span>' + t('Shift') + '</span><select id="edTypeSel">' + o.types.map(ty => '<option value="' + ty.id + '"' + (ty.id === v.typeId ? ' selected' : '') + '>' + esc(ty.name) + '</option>').join('') + '</select></label>'
      : '<label class="grow"><span>' + t('Title') + '</span><input id="edTitle" type="text" maxlength="30" autocomplete="off" placeholder="' + t('e.g. Early') + '" value="' + esc(v.title) + '"></label>') +
    '<button type="button" class="grow' + (edit ? ' static' : '') + '" data-e="symbol"><span>' + t('Symbol') + '</span><span class="ebadge" id="edBadge"></span></button>' +
    (edit ? '' : '<div class="symedit" id="edSym" hidden><input id="edAbbr" type="text" maxlength="3" autocomplete="off" placeholder="AB" value="' + esc(v.abbr) + '"><div class="colors">' + PALETTE.map(c => '<button type="button" data-c="' + c + '" style="--c:' + c + '"></button>').join('') + '<input type="color" id="edColor" value="' + v.color + '"></div></div>') +
    '</div>' +
    '<div class="group"><label class="grow"><span>' + t('All day') + '</span><input id="edAll" type="checkbox" class="switch"' + (v.allDay ? ' checked' : '') + '></label></div>' +
    '<div class="tcard" id="edCard">' +
    '<div class="tbar" id="edBar"><span><b class="ab" id="edBarA"></b><span id="edBarT"></span></span><span id="edBarR"></span></div>' +
    '<div class="tcard-body">' +
    '<div class="halves"><button type="button" class="half" data-e="selstart"><small>' + t('Start') + '</small><b id="edS"></b></button><span class="vline"></span><button type="button" class="half" data-e="selend"><small>' + t('End') + '</small><b id="edE"></b></button></div>' +
    '<div class="adj"><button type="button" data-e="m1">−1m</button><button type="button" data-e="now" id="edNow"></button><button type="button" data-e="p1">+1m</button><button type="button" data-e="keypad" aria-label="' + t('Keypad') + '">' + KEYPAD + '</button></div>' +
    '<div class="kp" id="edKp" hidden><input id="edKpIn" type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" autocomplete="off"><button type="button" class="btn primary" data-e="kpok">OK</button></div>' +
    '<div class="wheelrow"><div class="wheelwrap"><div class="wheel" id="wH">' + wheel(24, 1) + '</div><div class="colon">:</div><div class="wheel" id="wM">' + wheel(12, 5) + '</div></div><button type="button" class="ok" data-e="ok">OK</button></div>' +
    '</div></div>' +
    '<div class="group">' +
    '<div class="grow"><span>' + t('Break') + '</span><span class="stepper"><button type="button" data-e="bm" aria-label="−5">−</button><b id="edBrk"></b><button type="button" data-e="bp" aria-label="+5">+</button></span></div>' +
    '<label class="grow"><span>' + t('Date') + '</span><input id="edDate" type="date" value="' + (v.date || '') + '"></label>' +
    '<label class="grow"><span>' + t('Note') + '</span><input id="edNote" type="text" maxlength="200" autocomplete="off" placeholder="' + t('Optional') + '" value="' + esc(v.note) + '"></label>' +
    '</div>' +
    (edit
      ? '<div class="group"><div class="grow"><span>' + t('Copy to') + '</span><span class="row nowrap"><input id="edCopy" type="date"><button type="button" class="btn small" data-e="copy">' + t('Copy') + '</button></span></div></div><button type="button" class="ed-del" data-e="del">' + t('Delete shift') + '</button>'
      : '<div class="group"><label class="grow"><span>' + t('Save as shift type') + '</span><input id="edKeep" type="checkbox" class="switch"' + (v.saveAsType ? ' checked' : '') + '></label></div><p class="gnote">' + t('On: reusable in the pen menu and quick paint. Off: a one-off shift for this day only.') + '</p>') +
    '</div>';
  document.body.appendChild(root); document.body.classList.add('noscroll');
  const $ = s => root.querySelector(s);
  const wH = $('#wH'), wM = $('#wM');

  function update() {
    const gross = U.durationMin(v.start, v.end, 0), net = U.durationMin(v.start, v.end, v.breakMin);
    const over = U.toMin(v.end) <= U.toMin(v.start);
    const bar = $('#edBar'); bar.style.setProperty('--c', v.color); bar.style.setProperty('--fg', fg(v.color));
    $('#edBarA').textContent = v.abbr || autoAbbr(v.title) || '·';
    $('#edBarT').textContent = v.title || t('Shift');
    $('#edBarR').textContent = v.allDay ? t('All day') : U.fmtHours(gross) + (v.breakMin ? ' · ' + U.fmtHours(net) + ' ' + t('net') : '');
    $('#edS').textContent = v.start;
    $('#edE').innerHTML = v.end + (over ? '<sup>+1</sup>' : '');
    root.querySelectorAll('.half').forEach(h => h.classList.toggle('on', h.dataset.e === 'sel' + sel));
    const b = $('#edBadge'); b.textContent = v.abbr || autoAbbr(v.title) || '·'; b.style.setProperty('--c', v.color); b.style.setProperty('--fg', fg(v.color));
    $('#edBrk').textContent = v.breakMin + ' min';
    $('#edCard').classList.toggle('allday', v.allDay);
    root.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x.dataset.c === v.color));
  }
  function mark(w) { const i = Math.round(w.scrollTop / IH); w.querySelectorAll('.wi').forEach(x => x.classList.toggle('on', +x.dataset.i === i)); }
  function setWheels() {
    const [h, m] = v[sel].split(':').map(Number);
    lock++; wH.scrollTop = h * IH; wM.scrollTop = Math.floor(m / 5) * IH; mark(wH); mark(wM);
    setTimeout(() => { lock = Math.max(0, lock - 1); }, 180);
  }
  function onWheel(e) {
    mark(e.target);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const h = Math.min(23, Math.max(0, Math.round(wH.scrollTop / IH))), mi = Math.min(11, Math.max(0, Math.round(wM.scrollTop / IH)));
      const val = U.pad(h) + ':' + U.pad(mi * 5);
      // keep exact minutes set via ±1m / keypad unless the wheel actually moved to another row
      const cur = v[sel].split(':').map(Number);
      if (cur[0] !== h || Math.floor(cur[1] / 5) !== mi) { v[sel] = val; update(); }
    }, 120);
  }
  wH.addEventListener('scroll', onWheel, { passive: true }); wM.addEventListener('scroll', onWheel, { passive: true });
  const tick = () => { $('#edNow').textContent = nowHM(); };
  tick(); const iv = setInterval(tick, 15000);
  const select = which => { sel = which; $('#edCard').classList.remove('collapsed'); update(); setWheels(); };
  function close() { clearInterval(iv); document.removeEventListener('keydown', onKey); root.remove(); if (!document.querySelector('.editor')) document.body.classList.remove('noscroll'); }
  function onKey(e) { if (e.key === 'Escape') close(); }
  document.addEventListener('keydown', onKey);

  root.addEventListener('click', e => {
    const wi = e.target.closest('.wi'); if (wi) { wi.parentElement.scrollTo({ top: +wi.dataset.i * IH, behavior: 'smooth' }); return; }
    const b = e.target.closest('[data-e]'); if (!b) return;
    const c = e.target.closest('[data-c]'); if (c) return;
    switch (b.dataset.e) {
      case 'close': close(); break;
      case 'symbol': if (!edit) { const s = $('#edSym'); s.hidden = !s.hidden; } break;
      case 'selstart': select('start'); break;
      case 'selend': select('end'); break;
      case 'm1': v[sel] = addMin(v[sel], -1); update(); setWheels(); break;
      case 'p1': v[sel] = addMin(v[sel], 1); update(); setWheels(); break;
      case 'now': v[sel] = nowHM(); update(); setWheels(); break;
      case 'keypad': { const k = $('#edKp'); k.hidden = !k.hidden; if (!k.hidden) { $('#edKpIn').value = v[sel]; $('#edKpIn').focus(); $('#edKpIn').select(); } break; }
      case 'kpok': applyKp(); break;
      case 'ok': if (sel === 'start') select('end'); else { $('#edCard').classList.add('collapsed'); } break;
      case 'bm': v.breakMin = Math.max(0, v.breakMin - 5); update(); break;
      case 'bp': v.breakMin = Math.min(600, v.breakMin + 5); update(); break;
      case 'copy': { const d = $('#edCopy').value; if (!d) { alert(t('Please choose a date.')); break; } o.onCopy?.(d, { ...v }); break; }
      case 'del': o.onDelete?.(); close(); break;
      case 'save': {
        v.date = $('#edDate').value; v.note = $('#edNote').value.trim();
        if (!v.date) { alert(t('Please choose a date.')); break; }
        if (!edit) { v.title = ($('#edTitle').value || '').trim() || t('Shift'); v.abbr = (v.abbr || autoAbbr(v.title)).slice(0, 3); v.saveAsType = $('#edKeep').checked; }
        o.onSave({ ...v }); close(); break;
      }
    }
  });
  root.addEventListener('click', e => { const c = e.target.closest('[data-c]'); if (!c) return; v.color = c.dataset.c; const ci = $('#edColor'); if (ci) ci.value = v.color; update(); });
  function applyKp() { const tm = U.normTime($('#edKpIn').value); if (!tm) { alert(t('Use HH:MM, e.g. 09:30')); return; } v[sel] = tm; $('#edKp').hidden = true; update(); setWheels(); }
  $('#edKpIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyKp(); } });
  $('#edAll').addEventListener('change', e => { v.allDay = e.target.checked; update(); if (!v.allDay) setWheels(); });
  if (!edit) {
    $('#edTitle').addEventListener('input', e => { v.title = e.target.value; if (!abbrTouched) { v.abbr = autoAbbr(v.title); $('#edAbbr').value = v.abbr; } update(); });
    $('#edAbbr').addEventListener('input', e => { abbrTouched = true; v.abbr = e.target.value.toUpperCase().slice(0, 3); e.target.value = v.abbr; update(); });
    $('#edColor').addEventListener('input', e => { v.color = e.target.value; update(); });
  } else {
    $('#edTypeSel').addEventListener('change', e => {
      const ty = o.types.find(x => x.id === e.target.value); if (!ty) return;
      Object.assign(v, { typeId: ty.id, title: ty.name, abbr: ty.abbr, color: ty.color, allDay: !!ty.allDay });
      if (!ty.allDay) Object.assign(v, { start: ty.start, end: ty.end, breakMin: +ty.breakMin || 0 }); else v.breakMin = 0;
      $('#edAll').checked = v.allDay; update(); setWheels();
    });
  }
  update();
  requestAnimationFrame(() => setWheels());
  return { close, state: v };
}
