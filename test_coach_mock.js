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
  // ---- v3.0.0-exp.2 fixes ----
  const nm = r => r.querySelector('.schedule-table__row__cell--header__title').textContent.trim();
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fnv = t => { let x = 0x811c9dc5; for (let i = 0; i < t.length; i++) { x ^= t.charCodeAt(i); x = Math.imul(x, 16777619); } return 'p' + (x >>> 0).toString(36); };
  const reload = async () => { await sleep(400); return [...p.querySelectorAll('.tm-co-item')].map(x => x.textContent); };
  const setNum = async (i, v) => { const el = p.querySelectorAll('details input[type=number]')[i]; el.value = String(v); el.dispatchEvent(new Event('change')); await sleep(400); };
  const loadFc = async obj => { const f2 = p.querySelector('input[type=file]'), d2 = new DataTransfer(); d2.items.add(new File([JSON.stringify(obj)], 'f.json', { type: 'application/json' })); f2.files = d2.files; f2.dispatchEvent(new Event('change')); await sleep(500); };
  const [, , , , , F, G, K] = rows;
  [F, G, K].forEach(clear);
  // Nested shifts: two short shifts inside a long one are overlaps (the old pairwise check called the 2nd a split)
  add(F, 1, 480, 1200); add(F, 1, 540, 600); add(F, 1, 900, 960);
  // Overnight shift: 9 pm - 2 am on 11/17 covers 11/18 from midnight
  add(G, 2, 1260, 1560);
  // DST night: 12:30 am MDT - 5:30 am MST is 6 real hours (5 on the wall clock)
  tds(K)[2].appendChild(H('<button class="schedule-cell-button schedule-cell-button--existing" data-test-schedule-cell-button-title="Oven"><time datetime="2026-11-17T00:30:00-06:00">a</time><time datetime="2026-11-17T05:30:00-07:00">b</time></button>'));
  await setNum(0, 40);
  // A bad pack is refused and the loaded one stays
  await loadFc({ v: 1, weekday: { sun: new Array(24).fill('x') } });
  ok('bad forecast refused', /Forecast not loaded: weekday\.sun/.test((document.getElementById('tm-sq-toast') || {}).textContent || ''));
  ok('old forecast kept', /made 2026-12-05/.test(p.textContent));
  const night = new Array(24).fill(0); night[0] = 100; night[1] = 100;
  const one = new Array(24).fill(0); one[0] = 100;
  const wk2 = JSON.parse(JSON.stringify(wk)); wk2.fri[3] = 100;
  await loadFc({ v: 1, made: '2026-12-06', splh: 100, weekday: wk2, dates: { '2026-11-21': { sales: sat, note: 'test day', lift: 0.25 }, '2026-11-18': { sales: night }, '2026-11-19': { sales: one }, '2026-11-20': { sales: new Array(23).fill(5), note: 'bad sales' } } });
  let it2 = await reload();
  const h2 = (re, n = 1) => it2.filter(t => re.test(t)).length >= n;
  ok('overnight shift covers next morning', !h2(/^11\/18: short/) && h2(/^11\/19: short 1 · 12–1a/), it2.filter(t => /short/.test(t)));
  ok('bad date sales fall back to weekday', h2(/^11\/20: short 1 · 3–4a/));
  ok('nested shifts = 2 overlaps, no split', h2(new RegExp('^' + esc(nm(F)) + ' .*overlapping'), 2) && !h2(new RegExp('^' + esc(nm(F)) + ' .*split')));
  const kd = K.querySelector('.schedule-table__row__cell--header__summary__duration');
  ok('DST night counts real hours', !kd || /^6 h incl/.test(kd.title), kd && kd.title);
  // Header lookup: a date in another header's text must not steal its sparkline
  const ths = [...document.querySelectorAll('.schedule-table thead th.schedule-table__date-header')];
  document.querySelectorAll('.tm-co-spark').forEach(x => x.remove());
  ths[0].appendChild(H('<span class="tm-test-x">11/17</span>')); await sleep(400);
  ok('one sparkline per header', ths.every(t => t.querySelectorAll(':scope > .tm-co-spark').length === 1), ths.map(t => t.querySelectorAll(':scope > .tm-co-spark').length));
  ths[0].querySelector('.tm-test-x').remove();
  // Overtime workweek from Wednesday: A's 50 h splits into 27 h + 23 h, so no overtime ...
  const ows = p.querySelector('.tm-co-ow select'); ows.value = '3'; ows.dispatchEvent(new Event('change'));
  it2 = await reload();
  ok('workweek Wed: no overtime without last week', !h2(/over 40|near 40/), it2.filter(t => / h \(/.test(t)));
  ok('week over week: hint without last week', /open the week before once/.test(p.textContent));
  ok('cache written for this week (hashed names)', (c => !!c['2026-11-15'] && !JSON.stringify(c).includes(nm(A)))(JSON.parse(localStorage.getItem('sqFocusWeeks') || '{}')));
  // ... until last week is known: Thu + Fri 9 h each -> 45 h in the workweek from Wed 11/11; E closed 2 am last Sat -> 8 h rest
  const wc = JSON.parse(localStorage.getItem('sqFocusWeeks') || '{}');
  wc['2026-11-08'] = { t: Date.now() - 1000, days: [0, 0, 0, 0, 18, 18, 10], people: { [fnv(nm(A))]: [[4 * 1440 + 600, 4 * 1440 + 1140, 540], [5 * 1440 + 600, 5 * 1440 + 1140, 540]], [fnv(nm(E))]: [[6 * 1440 + 960, 6 * 1440 + 1560, 600]] } };
  localStorage.setItem('sqFocusWeeks', JSON.stringify(wc)); window.dispatchEvent(new StorageEvent('storage', { key: 'sqFocusWeeks' }));
  it2 = await reload();
  ok('workweek Wed: overtime with last week', h2(/: 45 h \(over 40\) in workweek from Wed 11\/11/), it2.filter(t => / h \(/.test(t)));
  const wow = p.querySelector('.tm-co-wow'), tot = +/^([\d.]+) h scheduled/.exec(p.querySelector('.tm-co-sum').textContent)[1];
  ok('week over week vs last-seen week', !!wow && wow.children.length === 36 && p.textContent.includes('vs last week: 46 h → ' + tot + ' h · +' + (Math.round((tot - 46) * 10) / 10) + ' h'), [tot, (p.querySelector('.tm-co-wowline') || {}).textContent]);
  ok('rest across weeks', h2(new RegExp('^' + esc(nm(E)) + ': 8 h rest 11/14 → 11/15')));
  ows.value = '-1'; ows.dispatchEvent(new Event('change'));
  it2 = await reload();
  ok('workweek = schedule week again', h2(/: 50 h \(over 40\)$/));
  // Labor block (v3.0.0-exp.6): hourly sales per labor hour overrides the single value, target labor %, why notes
  await loadFc({ v: 1, made: '2026-12-07', splh: 100, weekday: wk, dates: { '2026-11-21': { sales: sat, note: 'test day', why: 'test why' } }, days: { '2026-11-20': { why: 'fri why' } },
    labor: { splh_by_weekday_hour: { sun: 'x', sat: sat.map(v => (v ? 150 : 0)) }, target_labor_pct: 0.25 } });
  it2 = await reload();
  ok('hourly splh from labor block', h2(/^11\/21: short 2 · 5–9p/), it2.filter(t => /short/.test(t)));
  ok('why notes (dates and days)', /test why/.test(p.textContent) && /fri why/.test(p.textContent));
  ok('labor % vs target', /Labor [\d.]+% of forecast sales · target 25% ≈ [\d.]+ h/.test(p.textContent) || (!document.querySelector('.schedule-table__footer__labor-cost') && /Target labor 25%/.test(p.textContent)));
  ok('pack info line', /hourly sales per labor hour, target labor 25%/.test(p.textContent));
  localStorage.removeItem('sqFocusForecast'); localStorage.removeItem('sqFocusWeeks');
} catch (e) { log.push('ERROR ' + e.message + ' ' + e.stack.split('\n')[1]); } return log; }
