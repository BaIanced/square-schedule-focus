// Day-view Coach on the day snapshot with synthetic shifts (no real data). Run (bash):
//   python test_snapshot.py day '{"theme":"dark"}' --js "($(cat test_coach_day_mock.js))()"
// With --board <events.json> whose needs.normal.wed is one person 10:00-20:00, it also checks the
// Events strip counts the Day view's shifts (their times are only in aria-label).
async () => { const log = []; try {
  const ok = (name, cond, extra) => log.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const H = html => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
  const fnv = t => { let x = 0x811c9dc5; for (let i = 0; i < t.length; i++) { x ^= t.charCodeAt(i); x = Math.imul(x, 16777619); } return 'p' + (x >>> 0).toString(36); };
  const nm = tr => { const c = tr.querySelector('.timeline-table__column--left__content--schedule'); return [...c.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()).textContent.trim(); };
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ev = document.querySelector('.tm-ev-day');
  if (ev && /Short|covered/.test(ev.textContent)) ok('events strip counts day shifts', /Short 1 · 10–10:30a/.test(ev.textContent), ev.textContent.replace(/[^\x20-\x7e·–✓]/g, ''));
  const rows = [...document.querySelectorAll('.timeline-table__wrapper tbody tr')].filter(r => !/^open shifts?$/i.test(nm(r)));
  rows.forEach(r => r.querySelectorAll('.timeline-schedule-cell-button').forEach(b => b.remove()));
  const add = (r, from, to, cls = '') => r.cells[1].appendChild(H(`<div class="timeline-schedule-cell-button timeline-schedule-cell-button--existing ${cls}" tabindex="0" aria-label="Shift scheduled from ${from} to ${to}"><div class="timeline-schedule-cell-button__time-entry">x</div></div>`));
  const [A, B, C] = rows;
  add(A, '8:00 am', '9:00 pm'); add(A, '12:00 pm', '1:00 pm');   // long shift + overlap
  add(B, '5:00 pm', '7:00 pm', 'timeline-schedule-cell-button--staged');   // short, unpublished
  add(C, '10:00 pm', '2:00 am');                                  // overnight
  await sleep(400);
  const coachBtn = () => [...document.querySelectorAll('#tm-sq-bar button')].find(b => /^Coach/.test(b.textContent));
  ok('Coach button in Day view', !!coachBtn());
  const ds = document.querySelector('.tm-co-dayspark');
  ok('day sparkline above the timeline', !!ds && !!ds.querySelector('svg .tm-co-area') && ds.nextElementSibling === document.querySelector('.timeline-table__wrapper'));
  ok('day hours', /20 h · peak 2/.test(ds.textContent), ds.textContent.replace(/[^\x20-\x7e]/g, ''));
  ok('badges on day shifts', document.querySelectorAll('.timeline-schedule-cell-button[data-tm-co]').length === 3);
  coachBtn().click(); await sleep(400);
  const p = document.getElementById('tm-sq-coach');
  let items = [...p.querySelectorAll('.tm-co-item')].map(x => x.textContent);
  const has = re => items.some(t => re.test(t));
  ok('panel open in Day view', p.classList.contains('open') && /open this week once in Week view/.test(p.textContent));
  ok('day checks', has(/13 h shift/) && has(/overlapping/) && has(/: 2 h shift/) && has(/Not published yet: 1 new/), items.map(t => t.replace(/^[^:]*:/, 'X:')));
  ok('no overtime without the week', !has(/over 40|near 40/));
  // Forecast: Wednesday needs 3 from 5-9 pm
  const wk = {}; ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].forEach(k => wk[k] = new Array(24).fill(0)); [17, 18, 19, 20].forEach(h => wk.wed[h] = 300);
  const fin = p.querySelector('input[type=file]'), dt = new DataTransfer();
  dt.items.add(new File([JSON.stringify({ v: 1, made: '2026-12-05', splh: 100, weekday: wk, dates: { '2026-11-18': { note: 'day test', why: 'day why' } } })], 'f.json', { type: 'application/json' }));
  fin.files = dt.files; fin.dispatchEvent(new Event('change')); await sleep(500);
  items = [...p.querySelectorAll('.tm-co-item')].map(x => x.textContent);
  ok('coverage short from forecast', has(/^11\/18: short 2 · 5–9p \(forecast\)/), items.filter(t => /short/.test(t)));
  ok('no gap filler in Day view', !p.querySelector('.tm-co-cands'));
  ok('day strip shows short', /Short 2/.test(document.querySelector('.tm-co-dayspark').textContent));
  ok('special-day note', /day test/.test(p.textContent) && /day why/.test(p.textContent));
  const strip = document.querySelector('.tm-ev-day');
  if (strip) { strip.click(); await sleep(100); const pop = document.getElementById('tm-sq-evpop'); ok('day details show forecast + why', !!pop && /Forecast · \$1,200 expected sales/.test(pop.textContent) && /day why/.test(pop.textContent), pop && pop.textContent.slice(0, 200)); strip.click(); }
  // The week as last seen in Week view: A worked Sun-Tue and Thu 9 h each (36 h); a cached 11/18 shift is replaced by the live day
  const c = { '2026-11-15': { t: Date.now(), days: [9, 9, 9, 10, 9, 0, 0], people: { [fnv(nm(A))]: [[600, 1140, 540], [1440 + 600, 1440 + 1140, 540], [2880 + 600, 2880 + 1140, 540], [3 * 1440 + 480, 3 * 1440 + 1080, 600], [4 * 1440 + 360, 4 * 1440 + 900, 540]] } }, '2026-11-08': { t: Date.now() - 1000, days: [5, 6, 7, 7, 8, 9, 10], people: {} } };
  localStorage.setItem('sqFocusWeeks', JSON.stringify(c)); window.dispatchEvent(new StorageEvent('storage', { key: 'sqFocusWeeks' }));
  await sleep(500);
  items = [...p.querySelectorAll('.tm-co-item')].map(x => x.textContent);
  ok('overtime with the cached week', has(new RegExp('^' + esc(nm(A)) + ': 50 h \\(over 40\\)')), items.filter(t => / h \(/.test(t)).map(t => t.replace(/^[^:]*:/, 'X:')));
  ok('rest to the next day from cache', has(new RegExp('^' + esc(nm(A)) + ': 9 h rest 11/18 → 11/19')));
  ok('same day last week', /Same day last week: 7 h · \+13 h/.test(p.textContent));
  const dur = A.querySelector('.timeline-table__column--left__content--schedule__summary__duration');
  ok('day hours colored', dur && dur.getAttribute('data-tm-co') === 'err' && /50 h in the week/.test(dur.title));
  // Jump from the panel flashes the shift
  p.querySelector('.tm-co-item.tm-co-err').click(); await sleep(50);
  ok('jump flashes', !!document.querySelector('.tm-co-flash'));
  localStorage.removeItem('sqFocusForecast'); localStorage.removeItem('sqFocusWeeks');
} catch (e) { log.push('ERROR ' + e.message + ' ' + e.stack.split('\n')[1]); } return log; }
