// Coach checks on the week snapshot with synthetic shifts (no real data). Run:
//   python test_snapshot.py week '{"theme":"dark"}' --js "$(cat test_coach_mock.js)"
async () => { const log = []; try {
  const ok = (name, cond, extra) => log.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const pad = n => String(n).padStart(2, '0');
  const H = html => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
  const iso = (md, m) => { const [mo, d] = md.split('/').map(Number); const dd = new Date(2026, mo - 1, d + Math.floor(m / 1440)); return `${dd.getFullYear()}-${pad(dd.getMonth() + 1)}-${pad(dd.getDate())}T${pad(Math.floor(m % 1440 / 60))}:${pad(m % 60)}:00-07:00`; };
  const rows = [...document.querySelectorAll('.schedule-table tbody tr')].filter(r => !r.classList.contains('schedule-table__row--open-shift'));
  const tds = r => [...r.querySelectorAll('td[data-test-weekday-column]')];
  const md = td => td.getAttribute('data-test-weekday-column');
  const clear = r => tds(r).forEach(td => td.querySelectorAll('.schedule-cell-button').forEach(b => b.remove()));
  const add = (r, di, s, e, cls = '') => { const td = tds(r)[di]; td.appendChild(H(`<button class="schedule-cell-button schedule-cell-button--existing ${cls}" data-test-schedule-cell-button-title="Oven"><time datetime="${iso(md(td), s)}">a</time><time datetime="${iso(md(td), e)}">b</time></button>`)); };
  const cell = (r, di, cls, txt) => tds(r)[di].appendChild(H(`<button class="schedule-cell-button ${cls}">${txt}</button>`));
  const create = (r, di) => tds(r)[di].appendChild(H('<button class="schedule-cell-button schedule-cell-button--create">+</button>'));
  rows.forEach(clear);
  const [A, B, C, D, E] = rows;
  // A: 5 x 9 h = 45 h (overtime), plus a 12 h shift and a 2 h shift on top
  [0, 1, 2, 3].forEach(d => add(A, d, 600, 1140)); add(A, 4, 480, 1200); add(A, 5, 600, 720);
  // B: closes 11 pm, opens 7 am (8 h rest); overlap on day 3; split on day 5
  add(B, 1, 900, 1380); add(B, 2, 420, 720); add(B, 3, 600, 900); add(B, 3, 840, 1020); add(B, 5, 540, 720); add(B, 5, 1020, 1260);
  // C: time off on day 2 but scheduled; not available day 4 but scheduled; outside availability day 6; 7 days in a row
  cell(C, 2, 'schedule-cell-button--time-off', 'Time off'); cell(C, 4, 'schedule-cell-button--availability', 'Not available'); cell(C, 6, 'schedule-cell-button--availability', 'Available 12:20 – 9 pm');
  [0, 1, 2, 3, 4, 5].forEach(d => add(C, d, 660, 900)); add(C, 6, 600, 900, 'schedule-cell-button--staged');
  // D: free, available all day on day 6; E: free, availability unknown
  cell(D, 6, 'schedule-cell-button--availability', 'Available All day'); create(D, 6); create(E, 6); add(E, 0, 600, 900);
  add(D, 6, 0, 0); tds(D)[6].lastChild.remove();
  // Forecast: Saturday needs 3 from 5-9 pm at $100/labor hour
  const sat = new Array(24).fill(0); [17, 18, 19, 20].forEach(h => sat[h] = 300);
  const wk = {}; ['sun', 'mon', 'tue', 'wed', 'thu', 'fri'].forEach(k => wk[k] = new Array(24).fill(0)); wk.sat = sat;
  document.querySelector('#tm-sq-bar').dataset.sig = '';
  [...document.querySelectorAll('#tm-sq-bar button')].find(b => /^Coach/.test(b.textContent)).click();
  await sleep(400);
  const p = document.getElementById('tm-sq-coach');
  // Load the forecast the way a user does: through the panel's file input
  const fin = p.querySelector('input[type=file]'), dt = new DataTransfer();
  dt.items.add(new File([JSON.stringify({ v: 1, made: '2026-12-05', splh: 100, weekday: wk, dates: { '2026-11-21': { sales: sat, note: 'test day', lift: 0.25 } } })], 'f.json', { type: 'application/json' }));
  fin.files = dt.files; fin.dispatchEvent(new Event('change'));
  await sleep(500);
  const items = [...p.querySelectorAll('.tm-co-item')].map(x => x.textContent);
  const has = (re, n = 1) => items.filter(t => re.test(t)).length >= n;
  ok('panel open + visible', p.classList.contains('open') && p.getBoundingClientRect().bottom <= innerHeight && p.getBoundingClientRect().top >= 0, p.getBoundingClientRect().top);
  ok('overtime', has(/: 50 h \(over 40\)/));
  ok('long shift', has(/12 h shift/)); ok('short shift', has(/: 2 h shift/));
  ok('rest', has(/8 h rest/)); ok('overlap', has(/overlapping/)); ok('split', has(/split shift, 5 h gap/));
  ok('time off', has(/scheduled on time off/)); ok('not available', has(/not available/)); ok('outside availability', has(/outside availability 12:20/));
  ok('streak', has(/7 days in a row/)); ok('pending', has(/Not published yet: 1 new/));
  ok('coverage from forecast', has(/short [23] · 5(:00)?\s?(pm)?–9/i), items.filter(t => /short/.test(t)));
  ok('special-day note', /test day \(\+25% vs a normal Sat\)/.test(p.textContent));
  const cands = [...p.querySelectorAll('.tm-co-cands button')].map(b => b.textContent);
  ok('gap candidates: available first, unknown marked ?', cands.length >= 2 && !/\?$/.test(cands[0]) && /\?$/.test(cands[1]), cands.map(c => c.replace(/^\+ \S+/, '+ X')));
  ok('badges on cells', document.querySelectorAll('.schedule-cell-button[data-tm-co=err]').length >= 3);
  ok('hours colored', !!document.querySelector('.schedule-table__row__cell--header__summary__duration[data-tm-co=err]'));
  ok('bar count', /^Coach \d+/.test([...document.querySelectorAll('#tm-sq-bar button')].find(b => /^Coach/.test(b.textContent)).textContent));
  ok('need line drawn', document.querySelectorAll('.tm-co-spark .tm-co-need').length === 7 && document.querySelectorAll('.tm-co-gap').length >= 1);
  // Publish preflight
  document.querySelector('[data-walkthrough-publish]').addEventListener('click', e => e.preventDefault(), { once: true });
  document.querySelector('[data-walkthrough-publish]').click(); await sleep(100);
  ok('publish preflight toast', /Before publishing: \d+ problems/.test((document.getElementById('tm-sq-toast') || {}).textContent || ''));
  // Jump
  p.querySelector('.tm-co-item.tm-co-err').click(); await sleep(50);
  ok('jump flashes', !!document.querySelector('.tm-co-flash'));
  // Rules change: raise overtime to 50 -> no overtime issue
  const inp = p.querySelector('details input[type=number]'); inp.value = '50'; inp.dispatchEvent(new Event('change')); await sleep(400);
  ok('threshold change', ![...p.querySelectorAll('.tm-co-item')].some(x => /over 50|over 40/.test(x.textContent)));
  localStorage.removeItem('sqFocusForecast');
} catch (e) { log.push('ERROR ' + e.message + ' ' + e.stack.split('\n')[1]); } return log; }
