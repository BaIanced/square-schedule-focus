async () => { const LOG = []; try { return await (async (log) => {
  const ok = (name, cond, extra) => log.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(50); } return null; };
  const pad = n => String(n).padStart(2, '0');
  const H = html => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
  const iso = (md, m) => { const [mo, d] = md.split('/').map(Number); return `2026-${pad(mo)}-${pad(d)}T${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}:00-07:00`; };
  const span = b => [...b.querySelectorAll('time[datetime]')].map(t => { const v = t.getAttribute('datetime').slice(11, 16).split(':').map(Number); return v[0] * 60 + v[1]; });
  const hm = m => { const h = Math.floor(m / 60) % 24; return { t: (h % 12 || 12) + ':' + pad(m % 60), p: h < 12 ? 'AM' : 'PM' }; };
  const parse = (inp, sel) => { const [h, m] = inp.value.trim().split(':').map(Number); return (h % 12) * 60 + m + (sel.value === 'PM' ? 720 : 0); };
  const md = td => td.getAttribute('data-test-weekday-column');
  let savedChanges = 0;

  // --- Make the past snapshot editable: no in-past, every cell gets an enabled add button
  document.querySelectorAll('.schedule-cell-button--in-past').forEach(b => b.classList.remove('schedule-cell-button--in-past')); document.querySelectorAll('.schedule-cell-button--existing[disabled]').forEach(b => b.removeAttribute('disabled'));
  document.querySelectorAll('.schedule-table tbody td[data-test-weekday-column]').forEach(td => {
    let c = td.querySelector('.schedule-cell-button--create');
    if (!c) { c = H('<button class="schedule-cell-button schedule-cell-button--create">+</button>'); td.appendChild(c); }
    c.removeAttribute('disabled');
  });
  function setTimes(b, td, s, e) {
    const t = b.querySelectorAll('time[datetime]');
    t[0].setAttribute('datetime', iso(md(td), s)); t[1].setAttribute('datetime', iso(md(td), e));
  }
  function mkShift(td, s, e, job) {
    const b = H(`<button class="schedule-cell-button schedule-cell-button--existing schedule-cell-button--staged"><time datetime="">a</time><time datetime="">b</time><span class="schedule-cell-button__title">${job}</span></button>`);
    setTimes(b, td, s, e);
    td.insertBefore(b, td.querySelector('.schedule-cell-button--create'));
  }
  // --- Mock of Square's sheet
  function sheet(title, td, v, opts) {
    const s = v.s != null ? hm(v.s) : { t: '', p: 'AM' }, e = v.e != null ? hm(v.e) : { t: '', p: 'PM' };
    const d = H(`<div class="dialog dialog--modal"><h2 data-test-dialog-title>${title}</h2><button data-test-dialog-close-icon>x</button>
      <input class="form-field-input-searchable__input" value="${v.job || ''}">
      <div data-test-shift-modal-start-date><span class="form-field-date__label">Mon ${md(td)}</span></div>
      <div class="field-input-time"><input class="field-input-time__hour-input" data-test-shift-modal-start-time value="${s.t}"><div class="field-input-time__period-select"><select><option>AM</option><option>PM</option></select></div></div>
      <div data-test-shift-modal-end-date><span class="form-field-date__label">Mon ${md(td)}</span></div>
      <div class="field-input-time"><input class="field-input-time__hour-input" data-test-shift-modal-end-time value="${e.t}"><div class="field-input-time__period-select"><select><option>AM</option><option>PM</option></select></div></div>
      <label><input type="checkbox" checked> ${title === 'Add shift' ? 'repeat this day' : 'x'}</label>
      <textarea class="form-field__textarea">${v.notes || ''}</textarea>
      ${opts.restore ? '<button class="restore">Restore shift</button>' : ''}
      <div class="dialog__footer">${opts.del ? '<button data-test-modal-button="secondary" class="button button--destructive">Delete</button>' : ''}<button data-test-modal-button="primary">Save</button></div></div>`);
    const sels = d.querySelectorAll('select'); sels[0].value = s.p; sels[1].value = e.p;
    let changed = false;
    d.addEventListener('input', () => changed = true); d.addEventListener('change', () => changed = true);
    const read = () => { const i = d.querySelectorAll('.field-input-time__hour-input'); return { job: d.querySelector('.form-field-input-searchable__input').value, s: parse(i[0], sels[0]), e: parse(i[1], sels[1]) }; };
    d.querySelector('.form-field-input-searchable__input').addEventListener('click', () => {
      const p = H(`<div class="form-field-input-searchable__popover popover popover--is-active">${[...new Set([...document.querySelectorAll('.schedule-cell-button__title')].map(x => x.textContent.trim()).concat(['Bar']))].map(j => `<div class="form-field-input-searchable__option" data-test-searchable-option="${j}">${j}</div>`).join('')}</div>`);
      p.addEventListener('click', ev => { const o = ev.target.closest('[data-test-searchable-option]'); if (o) { d.querySelector('.form-field-input-searchable__input').value = o.dataset.testSearchableOption; changed = true; p.remove(); } });
      document.body.appendChild(p);
    });
    d.querySelector('[data-test-dialog-close-icon]').addEventListener('click', () => {
      if (!changed) return d.remove();
      const q = H('<div class="dialog dialog--modal"><h2 data-test-dialog-title>You have unsaved changes.</h2><button data-test-discard-changes>Discard</button><button data-test-save-changes>Save Changes</button></div>');
      q.querySelector('[data-test-discard-changes]').onclick = () => { q.remove(); d.remove(); };
      q.querySelector('[data-test-save-changes]').onclick = () => { savedChanges++; q.remove(); d.remove(); };
      document.body.appendChild(q);
    });
    d.querySelector('[data-test-modal-button=primary]').addEventListener('click', () => { if (opts.save(read())) d.remove(); });
    if (opts.del) d.querySelector('[data-test-modal-button=secondary]').addEventListener('click', () => { opts.del(); d.remove(); });
    if (opts.restore) d.querySelector('.restore').addEventListener('click', () => { opts.restore(); d.remove(); });
    setTimeout(() => document.body.appendChild(d), 80); // Square renders the sheet a moment later
    return d;
  }
  document.addEventListener('click', ev => {
    const b = ev.target.closest && ev.target.closest('.schedule-table .schedule-cell-button');
    if (!b) return;
    const td = b.closest('td');
    if (b.matches('.schedule-cell-button--create')) sheet('Add shift', td, { job: 'Bar' }, { save: v => (v.e > v.s ? (mkShift(td, v.s, v.e, v.job), true) : false) });
    else if (b.matches('.schedule-cell-button--deleted')) sheet('Edit shift', td, { job: 'Bar', s: span(b)[0], e: span(b)[1] }, { restore: () => b.classList.remove('schedule-cell-button--deleted'), save: () => true });
    else if (b.matches('.schedule-cell-button--existing')) {
      const sp = span(b);
      sheet('Edit shift', td, { job: b.querySelector('.schedule-cell-button__title').textContent.trim(), s: sp[0], e: sp[1], notes: 'n1' }, {
        save: v => { setTimes(b, td, v.s, v.e); b.querySelector('.schedule-cell-button__title').textContent = v.job; return true; },
        del: () => (b.classList.contains('schedule-cell-button--published') ? b.classList.add('schedule-cell-button--deleted') : b.remove()),
      });
    }
  });

  const ctxOn = el => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }); el.dispatchEvent(e); return e.defaultPrevented; };
  const items = () => [...document.querySelectorAll('#tm-sq-ctx button, #tm-sq-ctx .tm-ctx-h')].map(b => b.textContent.trim() + (b.hasAttribute('aria-disabled') ? ' [off]' : ''));
  const pick = label => { const b = [...document.querySelectorAll("#tm-sq-ctx button")].find(x => x.textContent.trim().startsWith(label)); if (!b) { log.push("NOPICK " + label + " :: " + JSON.stringify(items())); return; } b.click(); };
  const key = (k, shift) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, shiftKey: !!shift, bubbles: true, cancelable: true }));
  const toast = () => (document.getElementById('tm-sq-toast') || {}).textContent;
  const idle = () => sleep(250).then(() => until(() => !document.querySelector('.dialog--modal') && !document.querySelector('.form-field-input-searchable__popover'), 8000)).then(() => sleep(1900));
  const count = (td, s, e, del) => [...td.querySelectorAll('.schedule-cell-button--existing')].filter(b => b.classList.contains('schedule-cell-button--deleted') === !!del && String(span(b)) === String([s, e])).length;

  // pick a shift and its cell
  const btn = [...document.querySelectorAll('.schedule-table tbody tr:not(.schedule-table__row--open-shift) .schedule-cell-button--existing')].find(b => b.closest('td').nextElementSibling);
  const td = btn.closest('td'), [s0, e0] = span(btn);
  btn.classList.remove('schedule-cell-button--published');
  // 1. menu on a shift
  ok('menu opens on shift', ctxOn(btn), items());
  ok('second right-click passes through', !ctxOn(btn) && !document.getElementById('tm-sq-ctx'));
  // 2. delete (unpublished) + undo + redo + undo
  ctxOn(btn); pick('Delete shift'); await idle();
  ok('deleted', count(td, s0, e0) === 0, toast());
  key('z'); await idle();
  ok('undo re-creates', count(td, s0, e0) === 1, toast());
  key('y'); await idle();
  ok('redo deletes', count(td, s0, e0) === 0, toast());
  key('z', false); await idle();
  ok('undo again', count(td, s0, e0) === 1, toast());
  // 3. copy + paste into another row's same day
  const b2 = [...td.querySelectorAll('.schedule-cell-button--existing')].find(b => String(span(b)) === String([s0, e0]));
  ctxOn(b2); pick('Copy shift'); await idle();
  ok('copied', /Copied/.test(toast()), toast());
  const otherTd = [...document.querySelectorAll(`.schedule-table tbody tr:not(.schedule-table__row--open-shift) td[data-test-weekday-column="${md(td)}"]`)].find(x => x !== td && !count(x, s0, e0));
  ctxOn(otherTd); ok('cell menu', /Paste shift/.test(items().join('|')), items());
  pick('Paste shift'); await idle();
  ok('pasted', count(otherTd, s0, e0) === 1, toast());
  key('z'); await idle();
  ok('undo paste', count(otherTd, s0, e0) === 0, toast());
  // 4. duplicate to next day
  const nextTd = td.nextElementSibling, before = count(nextTd, s0, e0);
  ctxOn(b2); pick('Duplicate to next day'); await idle();
  ok('duplicated', count(nextTd, s0, e0) === before + 1, toast());
  // 5. published delete -> staged deletion, undo = restore
  b2.classList.add('schedule-cell-button--published');
  ctxOn(b2); pick('Delete shift'); await idle();
  ok('published delete stages', count(td, s0, e0, true) === 1, toast());
  key('z'); await idle();
  ok('undo restores', count(td, s0, e0, true) === 0 && count(td, s0, e0) === 1, toast());
  // 6. manual edit in the sheet is recorded and undone
  b2.click();
  const dlg = await until(() => document.querySelector('.dialog--modal'));
  await sleep(300);
  const ends = dlg.querySelectorAll('.field-input-time__hour-input');
  const newEnd = e0 - 60; const he = hm(newEnd);
  ends[1].value = he.t; dlg.querySelectorAll('select')[1].value = he.p; ends[1].dispatchEvent(new Event('input', { bubbles: true }));
  dlg.querySelector('[data-test-modal-button=primary]').click(); await idle(); await sleep(300);
  ok('manual edit applied', count(td, s0, newEnd) === 1, toast());
  key('z'); await idle();
  ok('manual edit undone', count(td, s0, e0) === 1 && count(td, s0, newEnd) === 0, toast());
  // 7. job change via paste of a different job
  // 8. failure path: paste into a cell without an add button -> toast, nothing open
  const noAdd = [...document.querySelectorAll('.schedule-table tbody td[data-test-weekday-column]')].find(x => x !== td && x !== otherTd && x !== nextTd);
  noAdd.querySelector('.schedule-cell-button--create').setAttribute('disabled', '');
  ctxOn(noAdd); ok('paste disabled without add button', items().some(t => /^Paste shift.*\[off\]$/.test(t)), items());
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  ok('esc closes', !document.getElementById('tm-sq-ctx'));
  // 9. failure path: start time that does not take -> discard, never Save Changes
  const tdF = otherTd;
  const origSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const blocker = ev => { if (ev.target.matches && ev.target.matches('[data-test-shift-modal-end-time]')) { ev.stopImmediatePropagation(); origSet.set.call(ev.target, '9:99'); } };
  document.addEventListener('input', blocker, true);
  ctxOn(tdF); pick('Paste shift'); await idle();
  document.removeEventListener('input', blocker, true);
  ok('failed paste discards', count(tdF, s0, e0) === 0 && !document.querySelector('.dialog--modal') && savedChanges === 0, toast());
  // 10. day header menu
  const th = document.querySelector('.schedule-table thead th.schedule-table__date-header');
  ctxOn(th); ok('header menu', items().length > 3, items());
  pick('Only'); await sleep(400);
  ok('only this day', JSON.parse(localStorage.getItem('sqFocusViewV2')).hidden.length === 6);
  ctxOn(th); pick('Show all days'); await sleep(300);
  ok('show all', JSON.parse(localStorage.getItem('sqFocusViewV2')).hidden.length === 0);
  // 11. extra row (--without-header) of a person: a hand-made Add there, Save clicked twice
  //     (first rejected), records once with the owner's name, and Ctrl+Z deletes it
  const ownTr = td.closest('tr'), xTr = ownTr.cloneNode(true);
  xTr.classList.add('schedule-table__row--without-header');
  xTr.querySelectorAll('.schedule-table__row__cell--header__title, .schedule-cell-button--existing').forEach(x => x.remove());
  ownTr.after(xTr);
  const xTd = xTr.querySelector(`td[data-test-weekday-column="${md(td)}"]`);
  const histLen = () => (JSON.parse(sessionStorage.getItem('sqFocusUndo')) || { undo: [] }).undo.length;
  const h0 = histLen();
  xTd.querySelector('.schedule-cell-button--create').click();
  const ad = await until(() => document.querySelector('.dialog--modal')); await sleep(300);
  const ti = ad.querySelectorAll('.field-input-time__hour-input'), ts = ad.querySelectorAll('select');
  const setT = (i, m) => { const v = hm(m); ti[i].value = v.t; ts[i].value = v.p; ti[i].dispatchEvent(new Event('input', { bubbles: true })); };
  setT(0, 220); setT(1, 200);
  ad.querySelector('[data-test-modal-button=primary]').click(); await sleep(400);
  ok('bad save keeps sheet', ad.isConnected);
  setT(1, 900);
  ad.querySelector('[data-test-modal-button=primary]').click(); await idle(); await sleep(300);
  const last = (JSON.parse(sessionStorage.getItem('sqFocusUndo')) || { undo: [] }).undo.slice(-1)[0];
  ok('double save records once, with owner', histLen() === h0 + 1 && last.rec.who && last.rec.who.length > 0, { n: histLen() - h0, hasWho: !!(last && last.rec.who) });
  ok('extra-row shift added', count(xTd, 220, 900) === 1);
  key('z'); await idle();
  ok('undo deletes extra-row shift', count(xTd, 220, 900) === 0, toast());
  ok('no Save Changes ever', savedChanges === 0);
  return log;
})(LOG); } catch (e) { LOG.push('THROW ' + e.message + ' @' + (e.stack||'').split(String.fromCharCode(10))[1]); return LOG; }
}
