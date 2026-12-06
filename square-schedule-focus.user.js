// ==UserScript==
// @name         Square Schedule – Focus View
// @namespace    vince.square.schedule
// @version      3.0.0-exp.6
// @description  Week + Day view: hide days, collapse sidebar, fit staff on screen, hide labor $, readability, color themes with custom picker, time-first shift labels, quiet "+" slots, unpublished-shift highlight, time-entry fix, events and staffing overlay from the public Warehouse Event Board, right-click menu with copy/paste/delete and undo.
// @match        https://app.squareup.com/dashboard/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @connect      baianced.github.io
// @homepageURL  https://github.com/BaIanced/square-schedule-focus
// @supportURL   https://github.com/BaIanced/square-schedule-focus/issues
// @updateURL    https://raw.githubusercontent.com/BaIanced/square-schedule-focus/main/square-schedule-focus.user.js
// @downloadURL  https://raw.githubusercontent.com/BaIanced/square-schedule-focus/main/square-schedule-focus.user.js
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  // ---- Settings -----------------------------------------------------------
  const SHOW_COST = false;          // labor $ stays hidden (Week + Day); set true to show it again
  const MIN_ROW = 30;               // px, smallest Week row height when fitting
  const MAX_ROW = 72;               // px, Square's normal Week row height
  const KEY = 'sqFocusViewV2';      // same key as v2.0, so saved day/menu/fit/read choices carry over
  const BOARD_URL = 'https://baianced.github.io/warehouse-event-board/events.json'; // public, no staff data
  const EV_KEY = 'sqFocusEvents', EV_TTL = 60 * 60e3; // board cache in localStorage, refetched after an hour
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Theme presets: bg = page, surface = header/cells, text, grid = lines, accent = buttons/highlights, shift = shift blocks
  const PRESETS = {
    dark:     { bg: '#121417', surface: '#1a1d22', text: '#e6e8eb', grid: '#2b3038', accent: '#4c8dff', shift: '#2e9e7a' },
    dim:      { bg: '#22272e', surface: '#2a3038', text: '#d6dbe1', grid: '#3a414b', accent: '#6aa3ff', shift: '#3fa58a' },
    midnight: { bg: '#0d1324', surface: '#141c33', text: '#e3e8f5', grid: '#24304f', accent: '#7aa2ff', shift: '#4b7bec' },
    warm:     { bg: '#1d1a16', surface: '#26221c', text: '#f1e6cf', grid: '#3a3328', accent: '#e0a85a', shift: '#c98b3c' },
    contrast: { bg: '#000000', surface: '#0a0a0a', text: '#ffffff', grid: '#5a5a5a', accent: '#ffd400', shift: '#0091ea' },
  };
  const PRESET_NAMES = { off: 'Square', dark: 'Dark', dim: 'Dim', midnight: 'Midnight', warm: 'Warm', contrast: 'Contrast', custom: 'Custom' };
  const COLOR_FIELDS = [['bg', 'Background'], ['surface', 'Headers / cells'], ['text', 'Text'], ['grid', 'Grid lines'], ['accent', 'Accent'], ['shift', 'Shift blocks'],
    ['publish', 'Publish button'], ['controls', 'Filter-bar controls'], ['today', 'Today highlight'], ['warn', 'Warning icons'], ['unpub', 'Unpublished highlight'], ['timeoff', 'Time off']];

  const SHAPES = { fill: 'Fill', outline: 'Outline', mix: 'Mix' };
  const DEFAULTS = { hidden: [], nav: false, fit: true, read: true, theme: 'dark', custom: Object.assign({}, PRESETS.dark), squareShift: true, shape: 'fill', fillPct: 30, site: true, unpubHL: true, events: true };
  const load = () => {
    try {
      const s = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}'));
      s.custom = Object.assign({}, PRESETS.dark, s.custom || {});
      return s;
    } catch (e) { return JSON.parse(JSON.stringify(DEFAULTS)); }
  };
  let S = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };

  const onPage = () => location.pathname.includes('/shifts/schedule');

  // ---- Color helpers ------------------------------------------------------
  function luminance(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return 1;
    const n = parseInt(m[1], 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  const readableOn = hex => (luminance(hex) > 0.4 ? '#111111' : '#ffffff');
  // Fields added in v2.2 fall back to existing ones, so presets and older saved Custom themes need no migration
  const fullColors = c => c && Object.assign({ publish: c.accent, controls: c.surface, today: c.accent, warn: '#f5b942', unpub: '#f59e0b', timeoff: '#a78bfa' }, c);
  const themeColors = () => fullColors((S.theme === 'custom' ? S.custom : PRESETS[S.theme]) || null);

  // ---- Readable font (Square's CSP allows fonts.googleapis.com) -----------
  function ensureFont() {
    if (document.getElementById('tm-sq-font')) return;
    const l = document.createElement('link');
    l.id = 'tm-sq-font';
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap';
    document.head.appendChild(l);
  }

  // ---- Static CSS (all scoped to html.tm-sq-on) ---------------------------
  const BASE_CSS = `
html.tm-sq-on .banner-static,
html.tm-sq-on .shifts-page__heading,
html.tm-sq-on .feedback-survey { display:none !important; }
html.tm-sq-on .filter-bar { padding-top:4px !important; padding-bottom:4px !important; margin:0 !important; }

/* Labor cost (Week + Day) */
html.tm-sq-on.tm-nocost .schedule-table__row__cell--header__summary__labor-cost,
html.tm-sq-on.tm-nocost .schedule-table__footer__labor-cost,
html.tm-sq-on.tm-nocost .timeline-table__column--left__content--schedule__summary__labor-cost,
html.tm-sq-on.tm-nocost .timeline-table__footer__labor-cost { display:none !important; }

/* Sidebar collapsed: remove the gutter */
html.tm-sq-on.tm-nav-off {
  --ecosystem-header-shared-offset-left:0px !important;
  --ecosystem-header-fixed-left-nav-offset-left:0px !important;
  --ecosystem-header-shared-secondary-offset-left:0px !important;
}
html.tm-sq-on.tm-nav-off .ecosystem-header-fixed-left-nav-spacer { width:0 !important; min-width:0 !important; }

/* Week name cell: hours moved to the right of the name */
html.tm-sq-on .schedule-table thead th:first-child { width:var(--tm-namecol,230px) !important; }
html.tm-sq-on .schedule-table thead th:not(:first-child) { width:var(--tm-daycol,auto) !important; }
html.tm-sq-on .schedule-table table { table-layout:fixed; width:var(--tm-tablew,100%) !important; }
html.tm-sq-on .schedule-table tbody th.schedule-table__row__cell--header { position:relative; padding:4px 80px 4px 8px !important; vertical-align:middle; }
html.tm-sq-on .schedule-table tbody .schedule-table__row__cell--header__title,
html.tm-sq-on .schedule-table tbody .timecards__text-and-icon__text { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; min-width:0; }
html.tm-sq-on .schedule-table tbody .schedule-table__row__collapsible-caret { display:none !important; }
html.tm-sq-on .schedule-table tbody tr:hover .schedule-table__row__collapsible-caret { display:inline-block !important; }
html.tm-sq-on .schedule-table__row__cell--header__summary { position:absolute; right:8px; top:50%; transform:translateY(-50%); margin:0 !important; }
html.tm-sq-on .schedule-table__row__cell--header__summary__duration { font-weight:700; font-size:14px; font-variant-numeric:tabular-nums; }
html.tm-sq-on .schedule-table tfoot td { padding:4px 8px !important; vertical-align:middle; }
html.tm-sq-on .schedule-table tfoot time { font-weight:700; font-size:14px; font-variant-numeric:tabular-nums; }

/* Time-first shift labels: times big and bold, job name smaller after them */
html.tm-sq-on .schedule-table .schedule-cell-button--existing { display:flex !important; flex-wrap:wrap; align-content:center; align-items:baseline; column-gap:.3em; text-align:left; }
html.tm-sq-on .schedule-table .schedule-cell-button--existing > time { order:0; font-weight:700 !important; font-size:var(--tm-tfs,13px) !important; font-variant-numeric:tabular-nums; white-space:nowrap; }
html.tm-sq-on .schedule-table .schedule-cell-button--existing > .schedule-cell-button__title { order:2; flex-basis:100%; font-size:min(11px, var(--tm-tfs,11px)) !important; opacity:.85; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
/* Shrink the time with the cell (narrow columns when the menu is open) so "10:30 am – 7:30 pm" stays on one line.
   cqi = 1% of the button's content width; the factor is ~100 / (time width in em), a little slack for wider fonts. */
html.tm-sq-on .schedule-table .schedule-cell-button--existing { container-type:inline-size; --tm-tfs:clamp(9px, 10.5cqi, 13px); }
html.tm-sq-on.tm-read .schedule-table .schedule-cell-button--existing { --tm-tfs:clamp(9px, 9.6cqi, 13px); }
html.tm-sq-on .schedule-table .schedule-cell-button--existing > .schedule-cell-button__title strong { font-weight:500 !important; }
html.tm-sq-on .timeline-schedule-cell-button__shift__label { display:flex !important; flex-direction:column; }
html.tm-sq-on .timeline-schedule-cell-button__shift__label [data-test-shift-info-time] { order:-1; }
html.tm-sq-on .timeline-schedule-cell-button__shift__label [data-test-shift-info-time] time { font-size:14px !important; font-weight:700 !important; font-variant-numeric:tabular-nums; }
html.tm-sq-on .timeline-schedule-cell-button__shift__label [data-test-shift-info-first-row] { font-size:11px !important; opacity:.85; }
html.tm-sq-on .timeline-schedule-cell-button__shift__label [data-test-shift-info-first-row] strong { font-weight:500 !important; }

/* Quiet "+" slots: icon hidden until you hover or tab to an empty slot */
html.tm-sq-on .timeline-empty-cell-button svg,
html.tm-sq-on .schedule-cell-button--create:not(.schedule-cell-button--availability) svg { opacity:0 !important; transition:opacity .12s; }
html.tm-sq-on .timeline-empty-cell-button:hover,
html.tm-sq-on .timeline-empty-cell-button:focus-visible,
html.tm-sq-on .schedule-cell-button--create:not(.schedule-cell-button--availability):not([disabled]):hover,
html.tm-sq-on .schedule-cell-button--create:not(.schedule-cell-button--availability):not([disabled]):focus-visible {
  background:color-mix(in srgb, var(--tm-accent, #3d7be0) 16%, transparent) !important;
  outline:1px dashed var(--tm-accent, #3d7be0) !important; outline-offset:-3px; border-radius:6px;
}
html.tm-sq-on .timeline-empty-cell-button:hover svg,
html.tm-sq-on .timeline-empty-cell-button:focus-visible svg,
html.tm-sq-on .schedule-cell-button--create:not([disabled]):hover svg,
html.tm-sq-on .schedule-cell-button--create:not([disabled]):focus-visible svg { opacity:1 !important; }
html.tm-sq-on .timeline-empty-cell-button svg path,
html.tm-sq-on .schedule-cell-button--create svg path { stroke:var(--tm-accent, #3d7be0) !important; }

/* Fit mode (Week): row height driven by --tm-row */
html.tm-sq-on.tm-week.tm-fit .schedule-table tbody tr > * { height:var(--tm-row,72px) !important; padding-top:2px !important; padding-bottom:2px !important; }
html.tm-sq-on.tm-week.tm-fit .schedule-table tbody td { padding-left:3px !important; padding-right:3px !important; vertical-align:middle; }
html.tm-sq-on.tm-week.tm-fit .schedule-table .schedule-cell-button { height:calc(var(--tm-row,72px) - 6px) !important; min-height:0 !important; overflow:hidden; line-height:15px !important; padding:1px 5px !important; }
html.tm-sq-on.tm-week.tm-fit.tm-one .schedule-table .schedule-cell-button--existing { flex-wrap:nowrap; white-space:nowrap; }
html.tm-sq-on.tm-week.tm-fit.tm-one .schedule-table .schedule-cell-button--existing > .schedule-cell-button__title { flex:1 1 0; flex-basis:auto; }
html.tm-sq-on.tm-week.tm-fit .schedule-table thead th { height:34px !important; }

/* Readability mode */
html.tm-sq-on.tm-read .schedule-table,
html.tm-sq-on.tm-read .timeline-table__wrapper,
html.tm-sq-on.tm-read #tm-sq-bar,
html.tm-sq-on.tm-read #tm-sq-theme { font-family:"Atkinson Hyperlegible", "Square Sans Text", Arial, sans-serif !important; }
html.tm-sq-on.tm-read .schedule-table *,
html.tm-sq-on.tm-read .timeline-table__wrapper * { font-family:inherit !important; letter-spacing:.02em; word-spacing:.1em; font-style:normal !important; }
html.tm-sq-on.tm-read .schedule-table__row__cell--header__title { font-size:15px !important; font-weight:700 !important; }
html.tm-sq-on.tm-read .schedule-table thead th { font-size:15px !important; font-weight:700 !important; }
html.tm-sq-on.tm-read .schedule-table tbody tr:nth-child(even) > *,
html.tm-sq-on.tm-read .timeline-table__wrapper tbody tr.timeline-table__row:nth-child(even) > * { background-color:rgba(127,127,127,.10) !important; }
html.tm-sq-on.tm-read .schedule-table tbody tr.tm-hover-row > *,
html.tm-sq-on.tm-read .timeline-table__wrapper tbody tr.tm-hover-row > * { background-color:color-mix(in srgb, var(--tm-accent, #4696ff) 22%, transparent) !important; }

/* Control bar + theme panel */
#tm-sq-bar { position:fixed; right:10px; bottom:8px; z-index:2147483000; display:flex; gap:4px; flex-wrap:wrap;
  background:#1b1d21; border:1px solid #3a3f47; border-radius:10px; padding:5px; box-shadow:0 4px 16px rgba(0,0,0,.5); }
#tm-sq-bar button, #tm-sq-theme button { all:unset; cursor:pointer; font:600 14px/1 Arial, sans-serif; color:#e6e6e6; background:#2b2f36;
  padding:8px 10px; border-radius:7px; min-width:22px; text-align:center; letter-spacing:.03em; }
#tm-sq-bar button.on, #tm-sq-theme button.on { background:#3d7be0; color:#fff; }
#tm-sq-bar button.off { background:#2b2f36; color:#7c828c; text-decoration:line-through; }
#tm-sq-bar button:focus-visible, #tm-sq-theme button:focus-visible { outline:2px solid #8ab4ff; outline-offset:1px; }
#tm-sq-bar .sep { width:1px; background:#3a3f47; margin:2px 3px; }
#tm-sq-theme { position:fixed; right:10px; z-index:2147483001; width:300px; display:none; flex-direction:column; gap:10px;
  background:#1b1d21; color:#e6e6e6; border:1px solid #3a3f47; border-radius:10px; padding:12px; box-shadow:0 8px 24px rgba(0,0,0,.6);
  font:500 14px/1.3 Arial, sans-serif; max-height:calc(100vh - 80px); overflow-y:auto; box-sizing:border-box; }
#tm-sq-theme.open { display:flex; }
#tm-sq-theme .tm-presets { display:flex; flex-wrap:wrap; gap:4px; }
#tm-sq-theme label { display:flex; align-items:center; justify-content:space-between; gap:8px; cursor:pointer; }
#tm-sq-theme input[type=color] { width:44px; height:28px; border:1px solid #3a3f47; border-radius:6px; background:none; padding:0; cursor:pointer; }
#tm-sq-theme input[type=checkbox] { width:18px; height:18px; cursor:pointer; }
#tm-sq-theme .tm-head { font-weight:700; font-size:13px; color:#9aa1ab; text-transform:uppercase; letter-spacing:.06em; }
html:not(.tm-sq-on) #tm-sq-bar, html:not(.tm-sq-on) #tm-sq-theme { display:none !important; }
/* Events overlay: strip under each Week date header (or above the Day timeline) + details popover */
html.tm-sq-on .tm-ev { display:block; margin-top:3px; font:500 11px/1.25 Arial, sans-serif; text-align:left; cursor:pointer; color:#3a3f47; white-space:normal; letter-spacing:0; word-spacing:0; }
html.tm-sq-on .tm-ev:hover, html.tm-sq-on .tm-ev:focus-visible { outline:1px dashed var(--tm-accent, #3d7be0); outline-offset:1px; border-radius:4px; }
html.tm-sq-on .schedule-table thead:has(.tm-ev) th { vertical-align:top !important; }
html.tm-sq-on .tm-ev-chips { display:flex; flex-direction:column; gap:1px; }
html.tm-sq-on .tm-ev-chip { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; border-left:3px solid var(--tm-ev-c); padding-left:4px; background:color-mix(in srgb, var(--tm-ev-c) 14%, transparent); border-radius:2px; }
html.tm-sq-on .tm-ev-chip b { font-weight:700; }
html.tm-sq-on .tm-ev-more { opacity:.75; padding-left:7px; }
html.tm-sq-on .tm-ev-foot { display:flex; flex-wrap:wrap; gap:0 6px; margin-top:1px; }
html.tm-sq-on .tm-ev-short { color:#b45309; font-weight:700; }
html.tm-sq-on .tm-ev-ok { color:#15803d; }
html.tm-sq-on .tm-ev-day { margin:4px 0 6px; padding:4px 8px; display:flex; gap:12px; align-items:flex-start; font-size:13px; border:1px solid rgba(127,127,127,.35); border-radius:8px; }
html.tm-sq-on .tm-ev-day .tm-ev-chips { flex-direction:row; flex-wrap:wrap; gap:4px 8px; }
html.tm-sq-on.tm-theme .tm-ev { color:var(--tm-text); }
html.tm-sq-on.tm-theme .tm-ev-short { color:var(--tm-warn); }
html.tm-sq-on.tm-theme.tm-dark .tm-ev-ok { color:#4ade80; }
#tm-sq-evpop { position:fixed; z-index:2147483002; width:340px; max-height:70vh; overflow-y:auto; box-sizing:border-box; padding:10px 12px;
  background:#1b1d21; color:#e6e6e6; border:1px solid #3a3f47; border-radius:10px; box-shadow:0 8px 24px rgba(0,0,0,.6); font:500 13px/1.35 Arial, sans-serif; }
#tm-sq-evpop .tm-ev-h { font-weight:700; font-size:14px; margin-bottom:4px; }
#tm-sq-evpop .tm-ev-sub { font-weight:700; font-size:12px; color:#9aa1ab; text-transform:uppercase; letter-spacing:.06em; margin:8px 0 2px; }
#tm-sq-evpop .tm-ev-dim { color:#9aa1ab; }
#tm-sq-evpop .tm-ev-short { color:#f5b942; font-weight:700; }
#tm-sq-evpop .tm-ev-ok { color:#4ade80; }
#tm-sq-evpop .tm-ev-item { border-left:3px solid var(--tm-ev-c); padding-left:7px; margin:5px 0; }
#tm-sq-evpop .tm-ev-low { opacity:.65; }
#tm-sq-evpop a { color:#8ab4ff; }
html:not(.tm-sq-on) #tm-sq-evpop { display:none !important; }
/* Right-click helper menu + toast */
#tm-sq-ctx { position:fixed; z-index:2147483003; min-width:230px; max-width:320px; padding:5px; display:flex; flex-direction:column; gap:1px; box-sizing:border-box;
  background:#1b1d21; color:#e6e6e6; border:1px solid #3a3f47; border-radius:10px; box-shadow:0 8px 24px rgba(0,0,0,.6); font:500 14px/1.2 Arial, sans-serif; }
#tm-sq-ctx button { all:unset; cursor:pointer; display:flex; justify-content:space-between; gap:16px; padding:7px 10px; border-radius:6px; white-space:pre; }
#tm-sq-ctx button:hover, #tm-sq-ctx button:focus-visible, #tm-sq-ctx button:focus { background:#3d7be0; color:#fff; }
#tm-sq-ctx button.danger { color:#ff9b8f; }
#tm-sq-ctx button.danger:hover, #tm-sq-ctx button.danger:focus { background:#b3261e; color:#fff; }
#tm-sq-ctx button[aria-disabled] { color:#6b717b !important; background:none !important; cursor:default; }
#tm-sq-ctx button .k { color:#9aa1ab; font-size:12px; }
#tm-sq-ctx .tm-ctx-h { padding:4px 10px 3px; font-size:12px; font-weight:700; color:#9aa1ab; letter-spacing:.04em; }
#tm-sq-ctx hr { border:0; border-top:1px solid #3a3f47; margin:4px 2px; }
#tm-sq-toast { position:fixed; left:50%; bottom:64px; transform:translateX(-50%); z-index:2147483004; display:flex; gap:14px; align-items:center; max-width:min(560px, 90vw);
  padding:10px 14px; background:#1b1d21; color:#e6e6e6; border:1px solid #3a3f47; border-radius:10px; box-shadow:0 8px 24px rgba(0,0,0,.6); font:500 14px/1.3 Arial, sans-serif; }
#tm-sq-toast.err { border-color:#f5b942; }
#tm-sq-toast button { all:unset; cursor:pointer; color:#8ab4ff; font-weight:700; padding:2px 4px; border-radius:4px; }
#tm-sq-toast button:focus-visible { outline:2px solid #8ab4ff; }
html:not(.tm-sq-on) #tm-sq-ctx, html:not(.tm-sq-on) #tm-sq-toast { display:none !important; }
`;

  const COACH_CSS = `
/* Coach: badges, hours, sparklines, panel */
html.tm-sq-on .schedule-cell-button[data-tm-co] { position:relative; }
html.tm-sq-on .timeline-schedule-cell-button[data-tm-co]::after { content:""; position:absolute; top:3px; right:3px; width:8px; height:8px; border-radius:50%; pointer-events:none; z-index:2; box-shadow:0 0 0 1.5px rgba(0,0,0,.45); }
html.tm-sq-on .timeline-schedule-cell-button[data-tm-co=err]::after { background:#ef4444; }
html.tm-sq-on .timeline-schedule-cell-button[data-tm-co=warn]::after { background:#f5b942; }
html.tm-sq-on .timeline-schedule-cell-button[data-tm-co=info]::after { background:#60a5fa; }
html.tm-sq-on .timeline-table__column--left__content--schedule__summary__duration[data-tm-co=warn] { color:#d97706 !important; font-weight:700; }
html.tm-sq-on .timeline-table__column--left__content--schedule__summary__duration[data-tm-co=err] { color:#ef4444 !important; font-weight:700; }
html.tm-sq-on .tm-co-dayspark { display:block; margin:4px 0 6px; padding:5px 8px 2px; border:1px solid var(--tm-grid, #e0e0e0); border-radius:6px; background:var(--tm-surface, #fff); color:var(--tm-text, #1a1a1a); font:500 12px/1.3 Arial, sans-serif; cursor:pointer; }
html.tm-sq-on .tm-co-dayspark:focus-visible { outline:2px solid var(--tm-accent, #3d7be0); }
html.tm-sq-on .tm-co-dayhead { margin-bottom:3px; }
html.tm-sq-on .tm-co-dayhead .tm-ev-short, html.tm-sq-on .tm-co-cnt.tm-co-err { color:#ef4444; font-weight:700; }
html.tm-sq-on .tm-co-dayhead .tm-ev-ok { color:#16a34a; }
html.tm-sq-on .tm-co-cnt.tm-co-warn { color:#d97706; font-weight:700; }
html.tm-sq-on .tm-co-dayspark svg { display:block; width:100%; height:26px; }
html.tm-sq-on .tm-co-ticks { position:relative; height:14px; font-size:10px; opacity:.75; }
html.tm-sq-on .tm-co-ticks span { position:absolute; top:1px; transform:translateX(-50%); white-space:nowrap; }
html.tm-sq-on .tm-co-ticks span:first-child { transform:none; }
html.tm-sq-on .schedule-cell-button[data-tm-co]::after { content:""; position:absolute; top:2px; right:2px; width:7px; height:7px; border-radius:50%; pointer-events:none; box-shadow:0 0 0 1.5px rgba(0,0,0,.45); }
html.tm-sq-on .schedule-cell-button[data-tm-co=err]::after { background:#ef4444; }
html.tm-sq-on .schedule-cell-button[data-tm-co=warn]::after { background:#f5b942; }
html.tm-sq-on .schedule-cell-button[data-tm-co=info]::after { background:#60a5fa; }
html.tm-sq-on .schedule-table__row__cell--header__summary__duration[data-tm-co=warn] { color:#d97706 !important; font-weight:700; }
html.tm-sq-on .schedule-table__row__cell--header__summary__duration[data-tm-co=err] { color:#ef4444 !important; font-weight:700; }
html.tm-sq-on .tm-co-flash { animation:tm-co-flash 1.6s ease-out; }
@keyframes tm-co-flash { 0%,40% { outline:3px solid #f5b942; outline-offset:2px; } 100% { outline:3px solid transparent; outline-offset:6px; } }
html.tm-sq-on .tm-co-spark { display:block; margin-top:3px; height:18px; }
html.tm-sq-on .tm-co-spark svg { display:block; width:100%; height:18px; }
html.tm-sq-on .tm-co-area { fill:color-mix(in srgb, var(--tm-accent, #3d7be0) 45%, transparent); stroke:var(--tm-accent, #3d7be0); stroke-width:.8; vector-effect:non-scaling-stroke; }
html.tm-sq-on .tm-co-need { fill:none; stroke:var(--tm-warn, #b45309); stroke-width:1.4; stroke-dasharray:3 2; vector-effect:non-scaling-stroke; }
html.tm-sq-on .tm-co-gap { fill:#ef4444; opacity:.28; }
#tm-sq-bar button.warn { box-shadow:inset 0 -3px 0 #f5b942; }
#tm-sq-coach { position:fixed; right:10px; z-index:2147483001; width:360px; display:none; flex-direction:column; gap:4px;
  background:#1b1d21; color:#e6e6e6; border:1px solid #3a3f47; border-radius:10px; padding:12px; box-shadow:0 8px 24px rgba(0,0,0,.6);
  font:500 13px/1.3 Arial, sans-serif; max-height:calc(100vh - 80px); overflow-y:auto; box-sizing:border-box; }
#tm-sq-coach.open { display:flex; }
#tm-sq-coach .tm-head { display:flex; justify-content:space-between; align-items:center; font-weight:700; font-size:13px; color:#9aa1ab; text-transform:uppercase; letter-spacing:.06em; }
#tm-sq-coach button { all:unset; cursor:pointer; box-sizing:border-box; }
#tm-sq-coach button:focus-visible { outline:2px solid #8ab4ff; outline-offset:1px; }
#tm-sq-coach .tm-co-x { font-size:18px; padding:0 6px; color:#9aa1ab; }
#tm-sq-coach .tm-co-sum { color:#c9ced6; margin-bottom:4px; }
#tm-sq-coach .tm-co-note { color:#f5b942; }
#tm-sq-coach .tm-co-wowline { color:#c9ced6; }
#tm-sq-coach .tm-co-why { color:#c9ced6; font-size:12px; margin:1px 0 2px 10px; }
#tm-sq-coach .tm-co-labor { color:#c9ced6; } #tm-sq-coach .tm-co-labor.tm-co-over { color:#f87171; font-weight:700; }
#tm-sq-coach .tm-co-wow { display:grid; grid-template-columns:auto repeat(8, 1fr); gap:1px 4px; font-size:11px; text-align:right; color:#c9ced6; margin:2px 0 4px; }
#tm-sq-coach .tm-co-wow span:nth-child(9n+1) { text-align:left; color:#9aa1ab; }
#tm-sq-coach .tm-co-wow .tm-co-wowh { color:#9aa1ab; font-weight:700; }
#tm-sq-coach .tm-co-wow .tm-co-up { color:#f5b942; } #tm-sq-coach .tm-co-wow .tm-co-down { color:#93c5fd; }
#tm-sq-coach .tm-co-sub { font-weight:700; font-size:12px; text-transform:uppercase; letter-spacing:.06em; margin:8px 0 2px; }
#tm-sq-coach .tm-co-sub.tm-co-err { color:#f87171; } #tm-sq-coach .tm-co-sub.tm-co-warn { color:#f5b942; } #tm-sq-coach .tm-co-sub.tm-co-info { color:#93c5fd; }
#tm-sq-coach .tm-co-item { display:block; padding:4px 7px; border-radius:6px; border-left:3px solid #3a3f47; }
#tm-sq-coach .tm-co-item.tm-co-err { border-left-color:#ef4444; } #tm-sq-coach .tm-co-item.tm-co-warn { border-left-color:#f5b942; } #tm-sq-coach .tm-co-item.tm-co-info { border-left-color:#60a5fa; }
#tm-sq-coach .tm-co-item:hover { background:#2b2f36; }
#tm-sq-coach .tm-co-cands { display:flex; flex-wrap:wrap; gap:4px; margin:2px 0 4px 10px; }
#tm-sq-coach .tm-co-cands button, #tm-sq-coach .tm-presets button { background:#2b2f36; padding:5px 8px; border-radius:6px; font-weight:600; }
#tm-sq-coach .tm-co-cands button:hover, #tm-sq-coach .tm-presets button:hover { background:#3d7be0; color:#fff; }
#tm-sq-coach .tm-presets { display:flex; gap:4px; margin-top:6px; }
#tm-sq-coach .tm-ev-dim { color:#9aa1ab; } #tm-sq-coach .tm-ev-ok { color:#4ade80; }
#tm-sq-coach details { margin-top:10px; border-top:1px solid #3a3f47; padding-top:8px; display:flex; flex-direction:column; gap:5px; }
#tm-sq-coach summary { cursor:pointer; color:#9aa1ab; font-weight:700; }
#tm-sq-coach label { display:flex; justify-content:space-between; align-items:center; gap:8px; margin:3px 0; }
#tm-sq-coach .tm-co-ow { display:flex; gap:4px; }
#tm-sq-coach .tm-co-ow input[type=number] { width:44px; }
#tm-sq-coach select { background:#2b2f36; color:#e6e6e6; border:1px solid #3a3f47; border-radius:5px; padding:3px 5px; font:inherit; }
#tm-sq-coach input[type=number] { width:64px; background:#2b2f36; color:#e6e6e6; border:1px solid #3a3f47; border-radius:5px; padding:3px 5px; font:inherit; }
html:not(.tm-sq-on) #tm-sq-coach { display:none !important; }
`;

  // Square pop-ups that stay light on dark themes (Ember classes plus Market web components)
  // .modal-layout first: a filter makes its element the containing block for position:fixed
  // descendants, so inverting a .dialog put Square's fixed pickers (Duplicate schedule > Copy to week)
  // inside the dialog and clipped them. The layout covers the viewport at 0,0, so fixed coordinates still work.
  const POPUPS = '.modal-layout, .popover, .dialog--modal, .modal, .modal-dialog, .sheet, .blade, market-modal-full, market-modal-partial, market-dialog, market-blade, market-sheet, market-popover, [role="dialog"]:not(#tm-sq-theme):not(#tm-sq-evpop)';
  // ---- Theme CSS (uses --tm-* variables set on <html>) ----------------------
  const THEME_CSS = `
html.tm-sq-on.tm-theme, html.tm-sq-on.tm-theme body,
html.tm-sq-on.tm-theme div:has(> .ember-application) { background:var(--tm-bg) !important; }
html.tm-sq-on.tm-theme .app-layout__content { color:var(--tm-text) !important; }

/* Week table */
html.tm-sq-on.tm-theme .schedule-table thead,
html.tm-sq-on.tm-theme .schedule-table th,
html.tm-sq-on.tm-theme .schedule-table tfoot td { background-color:var(--tm-surface) !important; color:var(--tm-text) !important; }
html.tm-sq-on.tm-theme .schedule-table td { background-color:transparent; color:var(--tm-text) !important; }
html.tm-sq-on.tm-theme .schedule-table th,
html.tm-sq-on.tm-theme .schedule-table td,
html.tm-sq-on.tm-theme .schedule-table tr { border-color:var(--tm-grid) !important; }
html.tm-sq-on.tm-theme .schedule-table [class*="summary"],
html.tm-sq-on.tm-theme .schedule-table tfoot time { color:var(--tm-muted) !important; }

/* Day timeline */
/* Empty "+" slots are white boxes in Square (invisible on white); make them see-through */
html.tm-sq-on.tm-theme .schedule-cell-button--create:not(.schedule-cell-button--availability) { background-color:transparent !important; border-color:transparent !important; }
/* Past shifts: Square fades the whole block (text too) to 40%; mute the color instead so times stay sharp */
html.tm-sq-on.tm-theme .schedule-cell-button--existing.schedule-cell-button--in-past { opacity:1 !important; filter:saturate(.4) brightness(.7); }

html.tm-sq-on.tm-theme .timeline-table__wrapper,
html.tm-sq-on.tm-theme .timeline-table__wrapper td,
html.tm-sq-on.tm-theme .timeline-table__wrapper th { background-color:transparent; color:var(--tm-text) !important; border-color:var(--tm-grid) !important; }
html.tm-sq-on.tm-theme .timeline-table__wrapper thead th,
html.tm-sq-on.tm-theme .timeline-table__column--left,
html.tm-sq-on.tm-theme .timeline-table__footer,
html.tm-sq-on.tm-theme .timeline-table__footer td { background-color:var(--tm-surface) !important; }
html.tm-sq-on.tm-theme .timeline-table__wrapper thead,
html.tm-sq-on.tm-theme .timeline-table__hour-cell { background-color:var(--tm-surface) !important; }
html.tm-sq-on.tm-theme .timeline-table__hour-cell:not(:first-child):not(:last-child) { background-color:transparent !important; }
html.tm-sq-on.tm-theme .timeline-table__hour-cell,
html.tm-sq-on.tm-theme .timeline-table__row,
html.tm-sq-on.tm-theme .timeline-table__column { border-color:var(--tm-grid) !important; }
html.tm-sq-on.tm-theme .timeline-table__hour-label,
html.tm-sq-on.tm-theme .timeline-table__wrapper [class*="summary"] { color:var(--tm-muted) !important; }

/* Filter bar controls */
html.tm-sq-on.tm-theme .filter-bar .button,
html.tm-sq-on.tm-theme .filter-bar .dropdown__trigger,
html.tm-sq-on.tm-theme .filter-bar .segmented-control__segment { background-color:var(--tm-ctrl) !important; color:var(--tm-ctrl-text) !important; border-color:var(--tm-grid) !important; }
html.tm-sq-on.tm-theme .filter-bar .button--primary { background-color:var(--tm-publish) !important; color:var(--tm-publish-text) !important; }
html.tm-sq-on.tm-theme .filter-bar svg { color:var(--tm-ctrl-text) !important; }
html.tm-sq-on.tm-theme .filter-bar .button--primary svg { color:var(--tm-publish-text) !important; }

/* Warning icons (alert triangles on shifts) */
html.tm-sq-on.tm-theme .svg-icon--alert-triangle { color:var(--tm-warn) !important; fill:var(--tm-warn) !important; }
html.tm-sq-on.tm-theme .svg-icon--alert-triangle path { fill:var(--tm-warn) !important; }
html.tm-sq-on.tm-theme .filter-bar svg .svg-icon__stroke { stroke:currentColor !important; }
html.tm-sq-on.tm-theme .filter-bar svg .svg-icon__fill { fill:currentColor !important; }

/* Sidebar gutter: Square paints the spacer behind the nav light (#fafafa) */
html.tm-sq-on.tm-theme .ecosystem-header-fixed-left-nav-spacer { background:var(--tm-bg) !important; }

/* Pop-ups, dialogs and date picker: Square-styled, darkened by inversion on dark themes */
/* (add/edit shift sheet included; outermost pop-up only, since nested inversions cancel out) */
html.tm-sq-on.tm-theme.tm-dark :is(${POPUPS}):not(:is(${POPUPS}) *) { filter:invert(.92) hue-rotate(180deg); }
html.tm-sq-on.tm-theme.tm-dark :is(${POPUPS}) :is(img, video) { filter:invert(1) hue-rotate(180deg); }
html.tm-sq-on.tm-theme.tm-dark .modal-layout { background-color:rgba(255,255,255,.8) !important; } /* inverts to the usual dark dim */
`;

  // Optional: one color for every shift block instead of Square's job colors
  const SHIFT_CSS = `
html.tm-sq-on.tm-theme.tm-myshift:not(.tm-shape-outline):not(.tm-shape-mix) .schedule-table .schedule-cell-button--existing { background-color:var(--tm-shift) !important; color:var(--tm-shift-text) !important; border-color:var(--tm-shift) !important; }
html.tm-sq-on.tm-theme.tm-myshift:not(.tm-shape-outline):not(.tm-shape-mix) .timeline-schedule-cell-button__time-entry { background-color:var(--tm-shift) !important; }
html.tm-sq-on.tm-theme.tm-myshift:not(.tm-shape-outline):not(.tm-shape-mix) .timeline-schedule-cell-button__shift__label { color:var(--tm-shift-text) !important; }
html.tm-sq-on.tm-theme.tm-myshift:not(.tm-shape-outline):not(.tm-shape-mix) .schedule-cell-button--existing:not(.schedule-cell-button--published),
html.tm-sq-on.tm-theme.tm-myshift:not(.tm-shape-outline):not(.tm-shape-mix) .timeline-schedule-cell-button--existing:not(.timeline-schedule-cell-button--published) .timeline-schedule-cell-button__time-entry { opacity:.65; outline:2px dashed var(--tm-unpub); outline-offset:-3px; }

/* Shift style: Outline / Mix. --tm-c is each block's own color (captured from Square, or your custom shift color). */
html.tm-sq-on.tm-myshift [data-tm-c] { --tm-c:var(--tm-shift) !important; }
html.tm-sq-on.tm-shape-outline .schedule-cell-button--existing[data-tm-c],
html.tm-sq-on.tm-shape-outline .timeline-schedule-cell-button__time-entry[data-tm-c] { background-color:transparent !important; box-shadow:inset 0 0 0 2px var(--tm-c) !important; }
html.tm-sq-on.tm-shape-mix .schedule-cell-button--existing[data-tm-c],
html.tm-sq-on.tm-shape-mix .timeline-schedule-cell-button__time-entry[data-tm-c] { background-color:color-mix(in srgb, var(--tm-c) var(--tm-fillpct, 30%), transparent) !important; box-shadow:inset 0 0 0 2px var(--tm-c) !important; }
html.tm-sq-on.tm-shape-outline .schedule-cell-button--existing[data-tm-c],
html.tm-sq-on.tm-shape-mix .schedule-cell-button--existing[data-tm-c],
html.tm-sq-on.tm-shape-outline .timeline-schedule-cell-button__shift__label,
html.tm-sq-on.tm-shape-mix .timeline-schedule-cell-button__shift__label { color:var(--tm-text, #1a1a1a) !important; }
html.tm-sq-on.tm-shape-outline .schedule-cell-button--existing[data-tm-c] > .schedule-cell-button__title,
html.tm-sq-on.tm-shape-outline .timeline-schedule-cell-button__shift__label [data-test-shift-info-first-row] { color:color-mix(in srgb, var(--tm-c) 45%, var(--tm-text, #1a1a1a)) !important; opacity:1; }
html.tm-sq-on.tm-shape-outline .schedule-cell-button--existing[data-tm-c]:not(.schedule-cell-button--published),
html.tm-sq-on.tm-shape-mix .schedule-cell-button--existing[data-tm-c]:not(.schedule-cell-button--published) { box-shadow:none !important; outline:2px dashed var(--tm-unpub, var(--tm-c)) !important; outline-offset:-2px; opacity:1 !important; }
html.tm-sq-on.tm-shape-outline .schedule-cell-button--existing.schedule-cell-button--in-past,
html.tm-sq-on.tm-shape-mix .schedule-cell-button--existing.schedule-cell-button--in-past { opacity:1 !important; filter:saturate(.35) !important; }

/* Unpublished highlight (any theme, any shift style): solid border + tint over the shift's own color.
   :not(#tm-none) only raises specificity so this wins over the dashed-outline rules above. */
html.tm-sq-on.tm-unpub-hl :is(.schedule-cell-button--staged, .schedule-cell-button--existing:not(.schedule-cell-button--published)):not(#tm-none),
html.tm-sq-on.tm-unpub-hl .timeline-schedule-cell-button--existing:not(.timeline-schedule-cell-button--published) .timeline-schedule-cell-button__time-entry:not(#tm-none) {
  outline:2px solid var(--tm-unpub, #f59e0b) !important; outline-offset:-2px; opacity:1 !important;
  background-image:linear-gradient(color-mix(in srgb, var(--tm-unpub, #f59e0b) 22%, transparent), color-mix(in srgb, var(--tm-unpub, #f59e0b) 22%, transparent)) !important; }

/* Time off (any theme, also with the theme off): Square paints it near-white (#f2f2f2), which looks like an empty bar.
   Tint it with the Time off color, mark the left edge, and keep the text readable. */
html.tm-sq-on .schedule-cell-button--time-off:not(#tm-none) {
  background-color:color-mix(in srgb, var(--tm-timeoff, #8b5cf6) 28%, var(--tm-surface, #ffffff)) !important;
  color:var(--tm-text, #1a1a1a) !important; box-shadow:inset 3px 0 0 var(--tm-timeoff, #8b5cf6) !important; opacity:1 !important; }
html.tm-sq-on .schedule-cell-button--time-off.schedule-cell-button--in-past:not(#tm-none) { filter:saturate(.5); }

/* Dark scrollbars on the schedule */
html.tm-sq-on.tm-theme .app-layout__content, html.tm-sq-on.tm-theme .app-layout__content * { scrollbar-color:var(--tm-grid) var(--tm-bg); }
`;

  function styleEl(id) {
    let s = document.getElementById(id);
    if (!s) { s = document.createElement('style'); s.id = id; document.head.appendChild(s); }
    return s;
  }
  const setText = (el, txt) => { if (el.textContent !== txt) el.textContent = txt; };

  // Record each shift block's own color in --tm-c so Outline/Mix can reuse it.
  // Read while the block is still unstyled by us (no data-tm-c), and re-read if Square changes its classes.
  function captureColors() {
    if (S.shape === 'fill') return;
    document.querySelectorAll('.schedule-table .schedule-cell-button--existing, .timeline-schedule-cell-button__time-entry').forEach(el => {
      const owner = el.classList.contains('timeline-schedule-cell-button__time-entry') ? el.parentElement : el;
      const k = owner ? owner.className : '';
      if (el.hasAttribute('data-tm-c') && el.dataset.tmK === k) return;
      el.removeAttribute('data-tm-c');
      const bg = getComputedStyle(el).backgroundColor;
      if (!bg || bg === 'rgba(0, 0, 0, 0)') return;
      el.style.setProperty('--tm-c', bg);
      el.dataset.tmK = k;
      el.setAttribute('data-tm-c', '');
    });
  }

  function applyTheme() {
    const html = document.documentElement;
    html.classList.toggle('tm-shape-outline', S.shape === 'outline');
    html.classList.toggle('tm-shape-mix', S.shape === 'mix');
    html.classList.toggle('tm-unpub-hl', !!S.unpubHL);
    const fp = Math.max(0, Math.min(100, +S.fillPct || 0)) + '%';
    if (html.style.getPropertyValue('--tm-fillpct') !== fp) html.style.setProperty('--tm-fillpct', fp);
    const c = themeColors();
    html.classList.toggle('tm-theme', !!c);
    html.classList.toggle('tm-myshift', !!c && !S.squareShift);
    if (!c) { html.classList.remove('tm-dark'); ['--tm-unpub', '--tm-today', '--tm-timeoff'].forEach(k => html.style.removeProperty(k)); return; }
    html.classList.toggle('tm-dark', luminance(c.bg) < 0.4);
    const vars = {
      '--tm-bg': c.bg, '--tm-surface': c.surface, '--tm-text': c.text, '--tm-grid': c.grid,
      '--tm-accent': c.accent, '--tm-accent-text': readableOn(c.accent),
      '--tm-shift': c.shift, '--tm-shift-text': readableOn(c.shift),
      '--tm-publish': c.publish, '--tm-publish-text': readableOn(c.publish),
      '--tm-ctrl': c.controls, '--tm-ctrl-text': c.controls === c.surface ? c.text : readableOn(c.controls),
      '--tm-today': c.today, '--tm-warn': c.warn, '--tm-unpub': c.unpub, '--tm-timeoff': c.timeoff,
      '--tm-muted': `color-mix(in srgb, ${c.text} 65%, ${c.bg})`,
    };
    for (const k in vars) if (html.style.getPropertyValue(k) !== vars[k]) html.style.setProperty(k, vars[k]);
  }

  // ---- Dark site: every other Dashboard page gets a generic invert (look only, nothing is written) ----
  const SITE_CSS = `
html.tm-site { background:#fff; filter:invert(.92) hue-rotate(180deg); }
html.tm-site :is(img, video, canvas, picture, iframe, [style*="background-image"]) { filter:invert(1) hue-rotate(180deg); }
html.tm-site :is(img, video, canvas, picture, [style*="background-image"]) :is(img, video, canvas) { filter:none; }`;
  function applySite() {
    const html = document.documentElement;
    const c = themeColors();
    const want = !!(S.site && c && luminance(c.bg) < 0.4 && !onPage());
    if (want) setText(styleEl('tm-sq-site'), SITE_CSS);
    html.classList.toggle('tm-site', want);
  }

  // ---- Sidebar (lives in an open shadow root on #messenger-host) ----------
  // The page MutationObserver can't see inside this shadow root, and the header renders
  // (and may re-render, dropping foreign nodes) after we run. So watch the root itself and
  // retry until it exists.
  let navRoot = null, navFrame = 0, navRetry = 0;
  const navObs = new MutationObserver(() => {
    if (!navFrame) navFrame = requestAnimationFrame(() => { navFrame = 0; applyNav(); });
  });
  const NAV_INV = 'filter:invert(.92) hue-rotate(180deg) !important;';
  function applyNav() {
    const host = document.getElementById('messenger-host');
    const root = host && host.shadowRoot;
    if (!root) {
      if (navRetry++ < 40) setTimeout(applyNav, 250);
      return;
    }
    if (root !== navRoot) { navObs.disconnect(); navObs.observe(root, { childList: true, subtree: true }); navRoot = root; }
    const dark = onPage() && document.documentElement.classList.contains('tm-dark');
    // Invert the nav's boxes: a display:contents wrapper ignores filter, so use its children.
    const want = new Set();
    const nav = root.querySelector('.fixed-left-nav');
    if (dark && S.nav && nav) {
      const walk = (el, d) => {
        if (d < 4 && getComputedStyle(el).display === 'contents') [...el.children].forEach(c => walk(c, d + 1));
        else want.add(el);
      };
      walk(nav, 0);
    }
    root.querySelectorAll('[data-tm-inv]').forEach(el => { if (!want.has(el)) el.removeAttribute('data-tm-inv'); });
    want.forEach(el => { if (!el.hasAttribute('data-tm-inv')) el.setAttribute('data-tm-inv', ''); });
    let s = root.getElementById('tm-sq-nav');
    if (!s) { s = document.createElement('style'); s.id = 'tm-sq-nav'; root.appendChild(s); }
    let css = onPage() && !S.nav ? '.fixed-left-nav{display:none !important;}\n' : '';
    if (dark)
      // Transparent nav background would invert to nothing and show the light page behind: give it white
      // (inverts to near-black). Flyouts/pop-ups rendered in this root get the same treatment, outermost only.
      css += `[data-tm-inv]{${NAV_INV} background-color:#fff;}
[data-tm-inv] img, [data-tm-inv] video{filter:invert(1) hue-rotate(180deg) !important;}
:is(${POPUPS}):not([data-tm-inv] *):not(:is(${POPUPS}) *){${NAV_INV}}
:is(${POPUPS}):not([data-tm-inv] *) :is(img, video){filter:invert(1) hue-rotate(180deg) !important;}`;
    setText(s, css);
  }

  // ---- Week grid helpers ----------------------------------------------------
  function headerDays(table) {
    return [...table.querySelectorAll('thead th.schedule-table__date-header')].map((th, i) => {
      const m = th.textContent.trim().match(/^(\w{3})\w*\s+(\d{1,2}\/\d{1,2})/);
      return m ? { idx: i + 2, day: m[1], date: m[2], th } : null;
    }).filter(Boolean);
  }

  function dayCss(table) {
    if (!table) return '';
    const cols = headerDays(table);
    if (cols.length !== 7) return '';
    // Today's column (Square doesn't mark it in Week view); themed only, compared as numbers so 11/05 = 11/5
    const now = new Date(), md = d => d.split('/').map(Number).join('/');
    const today = cols.find(c => md(c.date) === (now.getMonth() + 1) + '/' + now.getDate());
    const todayCss = today ?
      `html.tm-sq-on.tm-theme .schedule-table thead tr > :nth-child(${today.idx}){background-color:color-mix(in srgb, var(--tm-today) 28%, var(--tm-surface)) !important;box-shadow:inset 0 -3px 0 var(--tm-today) !important;}` +
      `html.tm-sq-on.tm-theme .schedule-table tbody td[data-test-weekday-column="${today.date}"]{background-color:color-mix(in srgb, var(--tm-today) 9%, transparent) !important;}
` : '';
    return todayCss + cols.filter(c => S.hidden.includes(c.day)).map(c =>
      `html.tm-sq-on .schedule-table thead tr > :nth-child(${c.idx}),` +
      `html.tm-sq-on .schedule-table tfoot tr > :nth-child(${c.idx}),` +
      `html.tm-sq-on .schedule-table tbody td[data-test-weekday-column="${c.date}"]{display:none !important;}`
    ).join('\n');
  }

  // ---- Even grid lines -------------------------------------------------------
  // At fractional display scaling (125%, 150%) a 1px line is antialiased across two device pixels,
  // and how it splits depends on where the line lands, so lines with fractional positions shade
  // unevenly. Make every Week day column (and row) a whole number of device pixels so all lines
  // share the same phase. The name column absorbs the remainder.
  // Step = smallest whole CSS px that is also whole device px (1 at 100%, 4 at 125%, 2 at 150%).
  const devSnap = px => {
    // Smallest step (CSS px) that is also a whole number of device px. Chromebook scales
    // (1.6, 1.777…) and browser zoom (110% → x1.1) need steps up to 10+; else take the closest.
    const r = devicePixelRatio, err = u => Math.abs(u * r - Math.round(u * r));
    let u = 1, best = 1;
    for (; u <= 20; u++) { if (err(u) < err(best)) best = u; if (err(u) < 2e-3) break; }
    u = u <= 20 ? u : best;
    return Math.floor(px / u) * u;
  };
  function snapCols(table) {
    const html = document.documentElement, t = table && table.querySelector('table');
    const head = t && t.tHead && t.tHead.rows[0];
    if (!head) return;
    const days = [...head.cells].slice(1).filter(c => getComputedStyle(c).display !== 'none').length;
    if (!days) return;
    const W = t.parentElement.getBoundingClientRect().width;
    const name = 230, d = devSnap((W - name) / days);
    const set = (k, v) => { if (html.style.getPropertyValue(k) !== v) html.style.setProperty(k, v); };
    set('--tm-daycol', d + 'px');
    // Name column snapped too, so its divider shades like the rest; the table is sized to the exact
    // total (a sub-step strip may be left at the right) or table-layout would spread the remainder.
    const n = devSnap(W - d * days);
    set('--tm-namecol', n + 'px');
    set('--tm-tablew', (n + d * days) + 'px');
  }

  // ---- Fit all Week rows into the viewport ----------------------------------
  function fit(table) {
    const html = document.documentElement;
    if (!S.fit || !table) { html.classList.remove('tm-fit', 'tm-one'); return; }
    html.classList.add('tm-fit');
    const rows = table.querySelectorAll('tbody tr').length || 1;
    const bar = document.getElementById('tm-sq-bar');
    const barH = bar ? bar.getBoundingClientRect().height + 12 : 0;
    const top = table.getBoundingClientRect().top + window.scrollY;
    const head = (table.querySelector('thead')?.getBoundingClientRect().height) || 34;
    const foot = (table.querySelector('tfoot')?.getBoundingClientRect().height) || 40;
    const avail = window.innerHeight - top - head - foot - barH - 4;
    const h = devSnap(Math.max(MIN_ROW, Math.min(MAX_ROW, Math.floor(avail / rows))));
    const hv = h + 'px';
    if (html.style.getPropertyValue('--tm-row') !== hv) html.style.setProperty('--tm-row', hv);
    html.classList.toggle('tm-one', h < 40);
  }

  // ---- Theme panel -------------------------------------------------------------
  function buildPanel() {
    let p = document.getElementById('tm-sq-theme');
    if (p) return p;
    p = document.createElement('div');
    p.id = 'tm-sq-theme';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'Schedule colors');
    document.body.appendChild(p);
    return p;
  }

  let pickFrame = 0;
  function refreshPanel() {
    const p = buildPanel();
    const sig = S.theme + '|' + JSON.stringify(S.custom) + '|' + S.squareShift + '|' + S.shape + '|' + S.site + '|' + S.unpubHL;
    if (p.dataset.sig === sig) return;
    p.dataset.sig = sig;
    p.textContent = '';
    const head = t => { const d = document.createElement('div'); d.className = 'tm-head'; d.textContent = t; p.appendChild(d); };

    head('Theme');
    const row = document.createElement('div'); row.className = 'tm-presets'; p.appendChild(row);
    Object.keys(PRESET_NAMES).forEach(k => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = PRESET_NAMES[k]; b.className = S.theme === k ? 'on' : '';
      b.addEventListener('click', e => {
        e.preventDefault();
        if (k === 'custom' && S.theme !== 'custom' && PRESETS[S.theme]) S.custom = fullColors(PRESETS[S.theme]); // start Custom from the current preset
        S.theme = k; save(); applyTheme(); applyNav(); refreshPanel(); buildBarSafe();
      });
      row.appendChild(b);
    });

    head('Shift style');
    const srow = document.createElement('div'); srow.className = 'tm-presets'; p.appendChild(srow);
    Object.keys(SHAPES).forEach(k => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = SHAPES[k]; b.className = S.shape === k ? 'on' : '';
      b.addEventListener('click', e => { e.preventDefault(); S.shape = k; save(); applyTheme(); captureColors(); refreshPanel(); });
      srow.appendChild(b);
    });
    const fl = document.createElement('label');
    const ft = document.createElement('span');
    ft.textContent = 'Fill opacity ' + S.fillPct + '%';
    const fr = document.createElement('input');
    fr.type = 'range'; fr.min = '0'; fr.max = '100'; fr.step = '5'; fr.value = String(S.fillPct);
    fr.style.cssText = 'flex:1;max-width:150px;accent-color:#3d7be0;cursor:pointer;';
    fr.setAttribute('aria-label', 'Fill opacity');
    fr.addEventListener('input', () => {
      S.fillPct = +fr.value;
      ft.textContent = 'Fill opacity ' + S.fillPct + '%';
      if (S.shape !== 'mix') {
        S.shape = 'mix';
        srow.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.textContent === SHAPES.mix));
      }
      if (!pickFrame) pickFrame = requestAnimationFrame(() => { pickFrame = 0; applyTheme(); captureColors(); });
    });
    fr.addEventListener('change', () => { save(); applyTheme(); captureColors(); refreshPanel(); });
    fl.appendChild(ft); fl.appendChild(fr);
    p.appendChild(fl);

    head('Colors');
    const cur = themeColors() || fullColors(S.custom);
    COLOR_FIELDS.forEach(([key, label]) => {
      const l = document.createElement('label');
      l.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'color'; inp.value = cur[key];
      // Dragging in the picker fires input many times per frame and each restyles the whole page,
      // so apply at most once per frame and save only when the picker is released.
      inp.addEventListener('input', () => {
        if (S.theme !== 'custom') {
          S.custom = Object.assign({}, themeColors() || fullColors(S.custom)); S.theme = 'custom';
          p.querySelectorAll('.tm-presets button').forEach(b => b.classList.toggle('on', b.textContent === PRESET_NAMES.custom));
        }
        S.custom[key] = inp.value;
        if (!pickFrame) pickFrame = requestAnimationFrame(() => { pickFrame = 0; applyTheme(); applyNav(); });
      });
      inp.addEventListener('change', () => { S.custom[key] = inp.value; save(); applyTheme(); applyNav(); refreshPanel(); buildBarSafe(); });
      l.appendChild(inp);
      p.appendChild(l);
    });

    const cl = document.createElement('label');
    cl.textContent = "Use Square's job colors for shifts";
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = S.squareShift;
    cb.addEventListener('change', () => { S.squareShift = cb.checked; save(); applyTheme(); refreshPanel(); });
    cl.appendChild(cb);
    p.appendChild(cl);

    const ul = document.createElement('label');
    ul.textContent = 'Highlight unpublished shifts';
    const ub = document.createElement('input');
    ub.type = 'checkbox'; ub.checked = S.unpubHL;
    ub.addEventListener('change', () => { S.unpubHL = ub.checked; save(); applyTheme(); refreshPanel(); });
    ul.appendChild(ub);
    p.appendChild(ul);

    const sl = document.createElement('label');
    sl.textContent = 'Dark theme on all other Dashboard pages';
    const sb = document.createElement('input');
    sb.type = 'checkbox'; sb.checked = S.site;
    sb.addEventListener('change', () => { S.site = sb.checked; save(); applySite(); refreshPanel(); });
    sl.appendChild(sb);
    p.appendChild(sl);

    const done = document.createElement('button');
    done.type = 'button'; done.textContent = 'Done'; done.className = 'on';
    done.addEventListener('click', e => { e.preventDefault(); togglePanel(false); });
    p.appendChild(done);
  }

  function togglePanel(open) {
    const p = buildPanel();
    const bar = document.getElementById('tm-sq-bar');
    const want = open === undefined ? !p.classList.contains('open') : open;
    if (want) { document.getElementById('tm-sq-coach')?.classList.remove('open');
      refreshPanel();
      const bh = bar ? bar.getBoundingClientRect().height : 44;
      p.style.bottom = (bh + 16) + 'px';
    }
    p.classList.toggle('open', want);
    if (bar) bar.dataset.sig = '';
    buildBarSafe();
  }

  // ---- Control bar ------------------------------------------------------------
  let lastTable = null;
  function buildBarSafe() { buildBar(lastTable); }

  function buildBar(table) {
    let bar = document.getElementById('tm-sq-bar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'tm-sq-bar'; document.body.appendChild(bar); }
    const week = !!table;
    const cols = week ? headerDays(table) : [];
    const order = cols.length === 7 ? cols.map(c => c.day) : DAYS;
    const panelOpen = document.getElementById('tm-sq-theme')?.classList.contains('open');
    const coachOpen = !!document.getElementById('tm-sq-coach')?.classList.contains('open');
    const sig = [week, order.join(), S.hidden.join(), S.nav, S.fit, S.read, S.events, S.theme, panelOpen, coachOpen, coach.count].join('|');
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    bar.textContent = '';
    const mk = (label, cls, fn, title) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.className = cls; if (title) b.title = title;
      b.setAttribute('aria-pressed', cls === 'on' ? 'true' : 'false');
      b.addEventListener('click', e => { e.preventDefault(); fn(); save(); apply(); });
      bar.appendChild(b);
    };
    const sep = () => { const d = document.createElement('div'); d.className = 'sep'; bar.appendChild(d); };
    if (week) {
      order.forEach(d => mk(d, S.hidden.includes(d) ? 'off' : 'on',
        () => { S.hidden = S.hidden.includes(d) ? S.hidden.filter(x => x !== d) : S.hidden.concat(d); }, 'Show/hide ' + d));
      mk('All', '', () => { S.hidden = []; }, 'Show all days');
      sep();
    }
    mk('Menu', S.nav ? 'on' : '', () => { S.nav = !S.nav; }, 'Show/hide Square sidebar');
    if (week) mk('Fit', S.fit ? 'on' : '', () => { S.fit = !S.fit; }, 'Fit every team member on screen');
    mk('Events', S.events ? 'on' : '', () => { S.events = !S.events; }, 'Events, weather and staffing needs from the Warehouse Event Board');
    mk('Read', S.read ? 'on' : '', () => { S.read = !S.read; }, 'Readability: font, spacing, row stripes, row highlight');
    mk(coach.count ? 'Coach ' + coach.count : 'Coach', coachOpen ? 'on' : coach.count ? 'warn' : '', () => { toggleCoach(); }, 'Schedule checks, coverage and gap filling' + (coach.count ? ' · ' + coach.count + ' to look at' : ''));
    mk('Colors', panelOpen ? 'on' : '', () => { togglePanel(); }, 'Theme and custom colors');
  }

  // ---- Hover row highlight (Week + Day) -------------------------------------------
  let lastRow = null;
  document.addEventListener('mouseover', e => {
    const tr = e.target.closest && e.target.closest('.schedule-table tbody tr, .timeline-table__wrapper tbody tr');
    if (tr === lastRow) return;
    if (lastRow) lastRow.classList.remove('tm-hover-row');
    lastRow = tr;
    if (tr) tr.classList.add('tm-hover-row');
  }, true);

  // ---- Shift editor time-box fix ---------------------------------------------------
  // Square's Start/End Time box reformats as you type (e.g. "5" -> " 5:") but can leave the
  // cursor before the colon or the digit, so the next digits are dropped. Clicking in selects
  // the whole time so typing replaces it, and every typed digit goes to the end.
  const isTimeBox = t => t instanceof HTMLInputElement && t.classList.contains('field-input-time__hour-input');
  document.addEventListener('focusin', e => { if (isTimeBox(e.target)) setTimeout(() => { if (document.activeElement === e.target) e.target.select(); }, 0); }, true);
  document.addEventListener('mouseup', e => {
    const t = e.target;
    if (isTimeBox(t) && document.activeElement === t && t.selectionStart === t.selectionEnd && !t.dataset.tmSel) { t.dataset.tmSel = '1'; t.select(); }
  }, true);
  document.addEventListener('focusout', e => { if (isTimeBox(e.target)) delete e.target.dataset.tmSel; }, true);
  document.addEventListener('keydown', e => {
    const t = e.target;
    if (!isTimeBox(t) || !/^\d$/.test(e.key) || t.selectionStart !== t.selectionEnd) return;
    const end = t.value.length;
    if (t.selectionStart !== end) t.setSelectionRange(end, end);
  }, true);

  // ---- Events overlay (public Warehouse Event Board, read only) --------------------
  // Fetches the board's public JSON (no Square data leaves the browser), caches it for an hour,
  // and shows events, weather and staffing needs per day. Coverage = needed headcount (board)
  // vs scheduled shifts counted from this page, in 15-minute slots.
  // Square's CSP blocks fetch() to other sites, so this uses GM_xmlhttpRequest.
  let board = null, boardLoading = false;
  function loadBoard() {
    if (!board) { try { board = JSON.parse(localStorage.getItem(EV_KEY) || 'null'); } catch (e) { board = null; } }
    if ((board && Date.now() - board.t < EV_TTL) || boardLoading) return board && board.d;
    boardLoading = true;
    const done = txt => {
      boardLoading = false;
      try {
        const j = JSON.parse(txt);
        const d = { events: j.events || [], categories: j.categories || {}, needs: { days: (j.needs || {}).days || {}, normal: (j.needs || {}).normal || {} }, weather: j.weather || [] };
        board = { t: Date.now(), d };
        try { localStorage.setItem(EV_KEY, JSON.stringify(board)); } catch (e) {}
        schedule();
      } catch (e) { if (board) board.t = Date.now() - EV_TTL + 5 * 60e3; } // bad reply: retry in 5 min, keep the cache
    };
    const fail = () => { boardLoading = false; board = board || { t: 0, d: null }; board.t = Date.now() - EV_TTL + 5 * 60e3; };
    if (typeof GM_xmlhttpRequest === 'function')
      GM_xmlhttpRequest({ method: 'GET', url: BOARD_URL, timeout: 15000, onload: r => (r.status === 200 ? done(r.responseText) : fail()), onerror: fail, ontimeout: fail });
    else fetch(BOARD_URL).then(r => r.text()).then(done, fail);
    return board && board.d;
  }

  const pad2 = n => String(n).padStart(2, '0');
  const isoOf = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  // "11/29" has no year: take the year that puts it nearest today
  function isoFromMD(md) {
    const [m, d] = md.split('/').map(Number), now = new Date();
    let best = null;
    for (const y of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
      const t = new Date(y, m - 1, d);
      if (!best || Math.abs(t - now) < Math.abs(best - now)) best = t;
    }
    return isoOf(best);
  }
  const toMin = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
  const clock = (min, ap) => {
    min = ((min % 1440) + 1440) % 1440;
    const h = Math.floor(min / 60), m = min % 60, h12 = h % 12 || 12;
    return h12 + (m ? ':' + pad2(m) : '') + (ap ? (h < 12 ? 'a' : 'p') : '');
  };
  const range = (a, b) => clock(a, false) + '–' + clock(b, true);
  const IMPACT = { max: 0, high: 1, med: 2, low: 3 };
  const WDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

  // Shifts as [start, end] minutes, from <time datetime="2026-11-30T10:30:00-07:00"> pairs (local wall time).
  function shiftSpans(buttons) {
    const out = [];
    buttons.forEach(b => {
      const t = [...b.querySelectorAll('time[datetime]')].map(x => x.getAttribute('datetime')).filter(v => /T\d\d:\d\d/.test(v));
      if (t.length < 2) return;
      const s = toMin(t[0].slice(11, 16));
      let e = toMin(t[1].slice(11, 16));
      if (e <= s) e += 1440;
      out.push([s, e]);
    });
    return out;
  }

  // Everything the overlay shows for one date (iso) given the shifts scheduled that day.
  function dayInfo(data, iso, spans) {
    const cats = data.categories || {};
    const events = data.events.filter(e => e.start <= iso && iso <= (e.end || e.start))
      .sort((a, b) => (IMPACT[a.impact] ?? 3) - (IMPACT[b.impact] ?? 3));
    const main = events.filter(e => !(cats[e.cat] || {}).defaultOff && e.impact !== 'low');
    const nd = data.needs.days[iso];
    const wd = WDAY[new Date(iso + 'T12:00:00').getDay()];
    const need = nd || data.needs.normal[wd] ? { blocks: (nd || data.needs.normal[wd]).blocks || [], why: nd && nd.why, normal: !nd } : null;
    const wx = (data.weather || []).find(w => w.date === iso);
    let short = [], needH = 0, schedH = 0;
    if (need && need.blocks.length) {
      const STEP = 15, slots = 1440 * 2 / STEP;
      const n = new Array(slots).fill(0), s = new Array(slots).fill(0);
      need.blocks.forEach(b => { let a = toMin(b.start), e = toMin(b.end); if (e <= a) e += 1440; needH += b.n * (e - a) / 60; for (let t = a; t < e; t += STEP) n[t / STEP] += b.n; });
      spans.forEach(([a, e]) => { schedH += (e - a) / 60; for (let t = Math.floor(a / STEP) * STEP; t < e; t += STEP) if (t >= 0 && t / STEP < slots) s[t / STEP]++; });
      for (let i = 0; i < slots; i++) {
        const gap = n[i] - s[i];
        if (gap <= 0) continue;
        const last = short[short.length - 1];
        if (last && last.end === i * STEP) { last.end += STEP; last.gap = Math.max(last.gap, gap); }
        else short.push({ start: i * STEP, end: (i + 1) * STEP, gap });
      }
    }
    return { iso, events, main, need, wx, short, needH, schedH, cats };
  }

  // Small DOM builder (no innerHTML, in case the page enforces Trusted Types)
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const k in props || {}) {
      if (k === 'style') el.style.cssText = props[k];
      else if (k === 'cls') el.className = props[k];
      else el.setAttribute(k, props[k]);
    }
    kids.flat(Infinity).forEach(c => { if (c != null && c !== false) el.append(c instanceof Node ? c : String(c)); });
    return el;
  }
  const shortTime = t => (/^\d/.test(t || '') ? t.replace(/:00/, '').replace(/\s*([AP])M/i, (m, x) => x.toLowerCase()) : '');

  // Compact strip: chips, weather, coverage line
  function stripKids(info) {
    const chips = info.main.slice(0, 2).map(e => h('span', { cls: 'tm-ev-chip', style: '--tm-ev-c:' + ((info.cats[e.cat] || {}).color || '#888') },
      shortTime(e.time) ? h('b', null, shortTime(e.time) + ' ') : null, e.title));
    if (info.main.length > 2) chips.push(h('span', { cls: 'tm-ev-more' }, '+' + (info.main.length - 2)));
    const foot = [];
    if (info.wx) foot.push(h('span', { cls: 'tm-ev-wx', title: info.wx.text }, info.wx.hi + '°' + (info.wx.pop >= 30 ? ' ' + info.wx.pop + '%' : '')));
    if (info.need && info.need.blocks.length) {
      if (info.short.length) {
        const worst = info.short.reduce((a, b) => (b.gap > a.gap ? b : a));
        foot.push(h('span', { cls: 'tm-ev-short' }, 'Short ' + worst.gap + ' · ' + range(worst.start, worst.end) + (info.short.length > 1 ? ' +' + (info.short.length - 1) : '')));
      } else foot.push(h('span', { cls: 'tm-ev-ok' }, '✓ covered'));
    }
    return [chips.length ? h('div', { cls: 'tm-ev-chips' }, chips) : null, foot.length ? h('div', { cls: 'tm-ev-foot' }, foot) : null];
  }

  // Full details popover
  let popFor = null;
  function closePop() { document.getElementById('tm-sq-evpop')?.remove(); popFor = null; }
  function openPop(anchor, info) {
    closePop();
    const blocks = (info.need ? info.need.blocks : []).slice().sort((a, b) => toMin(a.start) - toMin(b.start));
    const p = h('div', { id: 'tm-sq-evpop', 'aria-label': 'Events and staffing' },
      h('div', { cls: 'tm-ev-h' }, new Date(info.iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }),
        info.wx ? h('span', { cls: 'tm-ev-dim' }, ' · ' + info.wx.text + ', ' + info.wx.hi + '°/' + info.wx.lo + '°, rain ' + info.wx.pop + '%') : null),
      info.need ? [
        h('div', { cls: 'tm-ev-sub' }, 'Staffing' + (info.need.normal ? ' (normal day)' : info.need.why ? ' · ' + info.need.why : '')),
        blocks.map(b => h('div', null, (b.kind === 'rush' ? 'Rush +' : (b.shift[0].toUpperCase() + b.shift.slice(1)) + ' ×') + b.n + '  ' + range(toMin(b.start), toMin(b.end)))),
        h('div', { cls: 'tm-ev-dim' }, 'Need ' + info.needH.toFixed(1) + ' h · scheduled ' + info.schedH.toFixed(1) + ' h'),
        info.short.length ? info.short.map(s => h('div', { cls: 'tm-ev-short' }, 'Short ' + s.gap + ' · ' + range(s.start, s.end))) : h('div', { cls: 'tm-ev-ok' }, '✓ Every slot covered'),
      ] : null,
      (fc => fc ? [h('div', { cls: 'tm-ev-sub' }, 'Forecast · $' + Math.round(fc.total).toLocaleString() + ' expected sales'),
        fc.special ? h('div', null, fcLine(fc, info.iso)) : null, fc.why ? h('div', { cls: 'tm-ev-dim' }, fc.why) : null] : null)(fcDay(info.iso)),
      h('div', { cls: 'tm-ev-sub' }, info.events.length ? 'Events' : 'No events listed'),
      info.events.map(e => {
        const low = e.impact === 'low' || (info.cats[e.cat] || {}).defaultOff;
        return h('div', { cls: 'tm-ev-item' + (low ? ' tm-ev-low' : ''), style: '--tm-ev-c:' + ((info.cats[e.cat] || {}).color || '#888') },
          h('div', null, h('b', null, e.title), e.src && /^https:\/\//.test(e.src) ? [' ', h('a', { href: e.src, target: '_blank', rel: 'noopener noreferrer' }, '↗')] : null),
          h('div', { cls: 'tm-ev-dim' }, [e.time, e.doors ? 'doors ' + e.doors : '', e.venue].filter(Boolean).join(' · ')),
          e.staff ? h('div', null, e.staff) : null,
          e.note ? h('div', { cls: 'tm-ev-dim' }, e.note) : null);
      }),
      h('div', { cls: 'tm-ev-dim' }, h('a', { href: BOARD_URL.replace(/events\.json$/, ''), target: '_blank', rel: 'noopener noreferrer' }, 'Open the event board ↗')));
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect(), pw = p.offsetWidth;
    p.style.left = Math.max(8, Math.min(innerWidth - pw - 8, r.left)) + 'px';
    p.style.top = Math.min(r.bottom + 4, Math.max(8, innerHeight - p.offsetHeight - 8)) + 'px';
    popFor = anchor;
  }
  document.addEventListener('click', e => {
    const strip = e.target.closest && e.target.closest('.tm-ev');
    if (strip) { e.preventDefault(); e.stopPropagation(); if (popFor === strip) return closePop(); const info = strip._tmInfo; if (info) openPop(strip, info); return; }
    if (popFor && !(e.target.closest && e.target.closest('#tm-sq-evpop'))) closePop();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && popFor) closePop(); }, true);

  function putStrip(parent, info, cls, before) {
    let el = parent.querySelector(':scope > .tm-ev');
    const sig = JSON.stringify([info.main.map(e => e.title + e.time), info.wx, info.short, !!info.need, info.events.length]);
    if (el && el.dataset.sig === sig) { el._tmInfo = info; return el; }
    if (!el) { el = h('div', { cls: 'tm-ev ' + cls, role: 'button', tabindex: '0', title: 'Events and staffing (click for details)' }); before ? parent.insertBefore(el, before) : parent.appendChild(el); }
    el.dataset.sig = sig;
    el._tmInfo = info;
    el.textContent = '';
    stripKids(info).forEach(k => k && el.appendChild(k));
    return el;
  }

  function renderEvents(table, timeline) {
    const want = S.events && onPage();
    const data = want ? loadBoard() : null;
    if (!want || !data) { document.querySelectorAll('.tm-ev').forEach(el => el.remove()); if (!want) closePop(); return; }
    if (table) {
      table.querySelectorAll('thead th.schedule-table__date-header').forEach(th => {
        const m = th.textContent.match(/(\d{1,2}\/\d{1,2})/);
        if (!m) return;
        const btns = [...table.querySelectorAll(`tbody td[data-test-weekday-column="${m[1]}"] .schedule-cell-button--existing`)]
          .filter(b => !b.closest('.schedule-table__row--open-shift') && !/--(deleted|availability|time-off)\b/.test(b.className));
        putStrip(th, dayInfo(data, isoFromMD(m[1]), shiftSpans(btns)), 'tm-ev-week');
      });
    } else if (timeline) {
      const iso = dayDate();
      if (!iso) return;
      const strip = putStrip(timeline.parentElement, dayInfo(data, iso, dayButtons(timeline).map(daySpan).filter(Boolean)), 'tm-ev-day', timeline);
      const ds = document.querySelector('.tm-co-dayspark');
      if (ds && strip.nextElementSibling !== ds) strip.after(ds);
    }
  }

  // ---- Right-click helper menu + undo ------------------------------------------------
  // The first right-click on the schedule opens this menu; a second one while it is open lets the
  // browser's own menu through. Items that change the schedule (delete, paste, duplicate, restore,
  // undo/redo) run only on a click here or Ctrl+Z/Y, and only drive Square's own shift sheet
  // (its Save, Delete and Restore buttons), the same as doing it by hand. Nothing is ever published.
  // Square has no undo, so changes made here or in Square's sheet are kept in a per-tab history.
  const HIST_KEY = 'sqFocusUndo', CLIP_KEY = 'sqFocusClip', HIST_MAX = 30;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function waitFor(fn, ms = 4000) {
    const t0 = Date.now();
    for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(50); }
  }
  const fmt = m => { m = ((m % 1440) + 1440) % 1440; const hh = Math.floor(m / 60); return (hh % 12 || 12) + ':' + pad2(m % 60) + ' ' + (hh < 12 ? 'am' : 'pm'); };
  const ssGet = (k, d) => { try { return JSON.parse(sessionStorage.getItem(k)) || d; } catch (e) { return d; } };
  const ssSet = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  let hist = ssGet(HIST_KEY, { undo: [], redo: [] }), clip = ssGet(CLIP_KEY, null);
  const saveHist = () => ssSet(HIST_KEY, hist);
  function pushHist(x) { hist.undo.push(x); if (hist.undo.length > HIST_MAX) hist.undo.shift(); hist.redo = []; saveHist(); }
  const VERB = { delete: 'delete', create: 'add', edit: 'edit', restore: 'restore' };
  const describe = x => { const r = x.to || x.rec; return VERB[x.kind] + ' ' + range(r.s, r.e) + ' ' + r.md; };

  // Week grid: a shift record is {who: row title, md: "11/30", s, e: minutes, job, notes}
  // A person with overlapping shifts gets extra rows (--without-header) under their titled row.
  const ownerRow = tr => { while (tr && tr.classList.contains('schedule-table__row--without-header')) tr = tr.previousElementSibling; return tr; };
  const rowKey = tr => ((ownerRow(tr) && ownerRow(tr).querySelector('.schedule-table__row__cell--header__title')) || {}).textContent?.trim() || '';
  const tdOf = el => el && el.closest && el.closest('.schedule-table td[data-test-weekday-column]');
  const mdOf = td => td.getAttribute('data-test-weekday-column');
  const spanOf = b => shiftSpans([b])[0];
  function recOf(btn) {
    const td = tdOf(btn), sp = spanOf(btn);
    return td && sp && { who: rowKey(td.closest('tr')), md: mdOf(td), s: sp[0], e: sp[1] };
  }
  // Every cell of rec's person on rec's day (their titled row plus its extra rows). Records saved
  // by v2.7.0 from an extra row have no person (who ''): those search the whole day.
  function cellsOf(rec) {
    const t = document.querySelector('.schedule-table table');
    const tds = t && t.tBodies[0] ? [...t.tBodies[0].rows].filter(r => !r.classList.contains('schedule-table__row--open-shift') && (!rec.who || rowKey(r) === rec.who))
      .map(r => r.querySelector(`td[data-test-weekday-column="${rec.md}"]`)).filter(Boolean) : [];
    if (!tds.length) throw new Error(rec.md + " isn't on screen (open that week in Week view)");
    return tds;
  }
  const cellOf = rec => cellsOf(rec)[0];
  const matches = (rec, deleted) => cellsOf(rec).flatMap(td => [...td.querySelectorAll('.schedule-cell-button--existing')]).filter(b =>
    b.classList.contains('schedule-cell-button--deleted') === !!deleted && (sp => sp && sp[0] === rec.s && sp[1] === rec.e)(spanOf(b)));
  function findShift(rec, deleted) {
    const all = matches(rec, deleted);
    if (!rec.who && all.length > 1) throw new Error('more than one ' + range(rec.s, rec.e) + ' shift on ' + rec.md + ', change it by hand');
    const b = all[0];
    if (!b) throw new Error((deleted ? 'deleted shift ' : 'shift ') + range(rec.s, rec.e) + ' not found on ' + rec.md);
    return b;
  }

  // Square's shift sheet (mapped live 2026-12-05). Time boxes are FieldKit fields: a value only takes
  // when wrapped in focus/blur events, so those are dispatched around a native value set.
  const dlgTitle = d => ((d.querySelector('[data-test-dialog-title]') || {}).textContent || '').trim();
  const openDialogs = () => [...document.querySelectorAll('.dialog--modal')];
  const findDialog = title => openDialogs().find(d => dlgTitle(d) === title);
  function timeParts(dlg, which) {
    const box = dlg.querySelector(`[data-test-shift-modal-${which}-time]`);
    const inp = box && (box.matches('input') ? box : box.querySelector('input.field-input-time__hour-input'));
    let sel = null;
    for (let a = inp && inp.parentElement, i = 0; a && i < 5 && !sel; a = a.parentElement, i++) sel = a.querySelector('.field-input-time__period-select select');
    return { inp, sel };
  }
  function readTime(dlg, which) {
    const { inp, sel } = timeParts(dlg, which);
    const m = inp && /^\s*(\d{1,2}):(\d{2})\s*$/.exec(inp.value);
    return m && sel ? (+m[1] % 12) * 60 + +m[2] + (sel.value === 'PM' ? 720 : 0) : null;
  }
  function dateText(dlg, which) {
    const b = dlg.querySelector(`[data-test-shift-modal-${which}-date]`);
    const l = b && (b.matches('.form-field-date__label') ? b : b.querySelector('.form-field-date__label') || b);
    return l ? l.textContent.trim() : '';
  }
  function readSheet(dlg) {
    const job = dlg.querySelector('input.form-field-input-searchable__input'), notes = dlg.querySelector('textarea.form-field__textarea');
    const s = readTime(dlg, 'start'), sd = dateText(dlg, 'start'), ed = dateText(dlg, 'end');
    let e = readTime(dlg, 'end');
    if (s != null && e != null && (e <= s || (sd && ed && sd !== ed))) e += 1440;
    return { job: job ? job.value.trim() : '', s, e, notes: notes ? notes.value : '', sd, ed };
  }
  function setVal(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.dispatchEvent(new FocusEvent('focus')); el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    if (el instanceof HTMLTextAreaElement) el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur')); el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }
  async function setTime(dlg, which, min) {
    const { inp, sel } = timeParts(dlg, which);
    if (!inp || !sel) throw new Error('Square changed its shift sheet (no ' + which + ' time)');
    min = ((min % 1440) + 1440) % 1440;
    const hh = Math.floor(min / 60), per = hh < 12 ? 'AM' : 'PM';
    setVal(inp, (hh % 12 || 12) + ':' + pad2(min % 60));
    if (sel.value !== per) { sel.value = per; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    if (!await waitFor(() => readTime(dlg, which) === min, 800)) throw new Error('the ' + which + " time didn't take");
  }
  async function setJob(dlg, job) {
    const inp = dlg.querySelector('input.form-field-input-searchable__input');
    if (!inp) throw new Error('Square changed its shift sheet (no Job box)');
    if (inp.value.trim() === job) return;
    inp.dispatchEvent(new FocusEvent('focus')); inp.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); inp.click();
    const opt = await waitFor(() => document.querySelector(`.form-field-input-searchable__popover.popover--is-active .form-field-input-searchable__option[data-test-searchable-option="${CSS.escape(job)}"]`), 2000);
    if (!opt) throw new Error('job "' + job + '" is not offered for this person');
    ['mousedown', 'mouseup', 'click'].forEach(t => opt.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })));
    if (!await waitFor(() => inp.value.trim() === job, 1500)) throw new Error("the job didn't take");
  }
  async function fill(dlg, rec) {
    if (rec.job) await setJob(dlg, rec.job);
    await setTime(dlg, 'start', rec.s);
    await setTime(dlg, 'end', rec.e);
    const n = dlg.querySelector('textarea.form-field__textarea');
    if (n && n.value !== (rec.notes || '')) setVal(n, rec.notes || '');
    const got = readSheet(dlg);
    if (got.s !== rec.s || got.e !== rec.e || (rec.job && got.job !== rec.job)) throw new Error('the sheet shows other values than intended');
  }
  async function openSheet(btn, title) {
    btn.click();
    const dlg = await waitFor(() => findDialog(title));
    if (!dlg) throw new Error('Square\'s "' + title + '" sheet didn\'t open');
    await waitFor(() => title !== 'Edit shift' || readTime(dlg, 'start') != null, 1500);
    return dlg;
  }
  async function pressAndWait(dlg, sel) {
    const b = dlg.querySelector(sel);
    if (!b) throw new Error('Square changed its shift sheet (button missing)');
    b.click();
    if (!await waitFor(() => !dlg.isConnected, 5000)) {
      const msg = [...dlg.querySelectorAll('[class*="error"]')].map(x => x.textContent.trim()).filter(Boolean)[0];
      throw new Error("Square didn't accept it" + (msg ? ': ' + msg.slice(0, 120) : ''));
    }
  }
  // Abort path: close with X, and if Square asks about unsaved changes, Discard (never Save Changes).
  async function discard(dlg) {
    if (!dlg.isConnected) return;
    const x = dlg.querySelector('[data-test-dialog-close-icon]');
    if (x) x.click();
    const d = await waitFor(() => document.querySelector('[data-test-discard-changes]') || (!dlg.isConnected && 'gone'), 2000);
    if (d && d !== 'gone') d.click();
    await waitFor(() => !dlg.isConnected, 2000);
  }

  async function opCreate(rec) {
    if (rec.e > 1440) throw new Error('overnight shifts need the End Date, add this one by hand');
    if (!rec.who) throw new Error("this entry doesn't know whose shift it was, add it by hand");
    const b = cellsOf(rec).map(td => td.querySelector('.schedule-cell-button--create:not([disabled])')).find(Boolean);
    if (!b) throw new Error('no free slot on ' + rec.md + ' (past day, or the cell has no add button)');
    const dlg = await openSheet(b, 'Add shift');
    if (dlg.querySelectorAll('input[type=checkbox]:checked:not(.color-swatch)').length > 1) throw new Error('"Repeat shift" is preset in the sheet');
    await fill(dlg, rec);
    await pressAndWait(dlg, '[data-test-modal-button=primary]');
  }
  async function opDelete(rec) {
    const dlg = await openSheet(findShift(rec), 'Edit shift');
    const got = readSheet(dlg);
    if (got.s !== rec.s || got.e !== rec.e) throw new Error('the sheet opened a different shift');
    const before = matches(rec, true).length;
    await pressAndWait(dlg, '[data-test-modal-button=secondary].button--destructive');
    // A published shift stays as a staged deletion (undo = Restore); an unpublished one is gone (undo = add again)
    const pub = !!await waitFor(() => matches(rec, true).length > before, 1500);
    return { rec: Object.assign({}, rec, { job: got.job, notes: got.notes }), pub };
  }
  async function opRestore(rec) {
    findShift(rec, true).click();
    const dlg = await waitFor(() => openDialogs()[0]);
    if (!dlg) throw new Error("Square's sheet didn't open");
    const r = await waitFor(() => [...dlg.querySelectorAll('button')].find(x => /restore/i.test(x.textContent)), 2000);
    if (!r) throw new Error('no Restore button in the sheet');
    r.click();
    if (!await waitFor(() => !dlg.isConnected, 2500)) throw new Error('Restore needs another click in the sheet, do it by hand');
    if (!await waitFor(() => matches(rec, false).length, 2000)) throw new Error("the shift didn't come back");
  }
  async function opUpdate(from, to) {
    const dlg = await openSheet(findShift(from), 'Edit shift');
    await fill(dlg, to);
    await pressAndWait(dlg, '[data-test-modal-button=primary]');
  }
  const OPS = {
    delete: { undo: x => (x.pub ? opRestore(x.rec) : opCreate(x.rec)), redo: async x => { x.pub = (await opDelete(x.rec)).pub; } },
    create: { undo: x => opDelete(x.rec), redo: x => opCreate(x.rec) },
    restore: { undo: x => opDelete(x.rec), redo: x => opRestore(x.rec) },
    edit: { undo: x => opUpdate(x.to, x.from), redo: x => opUpdate(x.from, x.to) },
  };

  // One sheet-driving action at a time; on any failure close what we opened (Discard) and say why.
  let driving = false;
  async function drive(label, fn, onFail) {
    if (driving) { toast('Still working on the last change…', true); return false; }
    if (openDialogs().length) { toast("Close Square's open sheet first", true); return false; }
    driving = true;
    try { await fn(); return true; }
    catch (err) {
      for (const d of openDialogs()) await discard(d);
      toast(label + ' failed: ' + (err && err.message || err), true, onFail);
      return false;
    } finally { driving = false; }
  }
  const undoBtn = ['Undo', () => undoRedo(false)];
  async function undoRedo(redo) {
    const from = redo ? hist.redo : hist.undo, to = redo ? hist.undo : hist.redo, x = from[from.length - 1];
    if (!x) return toast(redo ? 'Nothing to redo' : 'Nothing to undo');
    if (!document.querySelector('.schedule-table')) return toast('Undo and redo work in Week view', true);
    const skip = ['Skip it', () => { if (from[from.length - 1] === x) { from.pop(); saveHist(); toast('Removed from history: ' + describe(x)); } }];
    if (await drive(redo ? 'Redo' : 'Undo', () => OPS[x.kind][redo ? 'redo' : 'undo'](x), skip)) {
      from.pop(); to.push(x); saveHist();
      toast((redo ? 'Redone: ' : 'Undone: ') + describe(x), false, redo ? undoBtn : ['Redo', () => undoRedo(true)]);
    }
  }

  function readCopy(btn) {
    return drive('Copy', async () => {
      const r = recOf(btn);
      let got = { job: (btn.querySelector('.schedule-cell-button__title') || {}).textContent?.trim() || '', notes: '' };
      if (!/--in-past/.test(btn.className) && !btn.disabled) { const dlg = await openSheet(btn, 'Edit shift'); got = readSheet(dlg); await discard(dlg); }
      clip = { job: got.job, s: r.s, e: r.e, notes: got.notes || '' };
      ssSet(CLIP_KEY, clip);
    });
  }
  async function copyShift(btn) { if (await readCopy(btn)) toast('Copied ' + range(clip.s, clip.e) + (clip.job ? ' · ' + clip.job : '') + '. Right-click an empty cell to paste.'); }
  function pasteInto(td, rec, label) {
    const r = Object.assign({}, rec, { who: rowKey(td.closest('tr')), md: mdOf(td) });
    return drive(label, async () => { await opCreate(r); pushHist({ kind: 'create', rec: r }); toast('Added ' + range(r.s, r.e) + ' ' + r.md, false, undoBtn); });
  }
  async function duplicateNext(btn) {
    const next = tdOf(btn).nextElementSibling;
    if (await readCopy(btn)) await pasteInto(next, clip, 'Duplicate');
  }
  function deleteShift(btn) {
    return drive('Delete', async () => {
      const r = await opDelete(recOf(btn));
      pushHist({ kind: 'delete', rec: r.rec, pub: r.pub });
      toast('Deleted ' + range(r.rec.s, r.rec.e) + ' ' + r.rec.md, false, undoBtn);
    });
  }
  function restoreShift(btn) {
    return drive('Restore', async () => { const r = recOf(btn); await opRestore(r); pushHist({ kind: 'restore', rec: r }); toast('Restored ' + range(r.s, r.e) + ' ' + r.md, false, undoBtn); });
  }
  function copyText(btn) {
    const sp = spanOf(btn);
    if (!sp) return;
    const txt = fmt(sp[0]) + ' – ' + fmt(sp[1]);
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('Copied "' + txt + '"'), () => toast("The browser didn't allow the clipboard", true));
  }

  // Edits made by hand in Square's own sheet also go into the history (read when the sheet opens
  // and when Save/Delete is clicked). Week view only, one shift at a time; repeats and date moves are skipped.
  let manual = null;
  document.addEventListener('click', e => {
    if (driving || !e.target.closest) return;
    const cellBtn = e.target.closest('.schedule-table .schedule-cell-button');
    if (cellBtn) {
      const td = tdOf(cellBtn);
      if (!td || cellBtn.disabled) return;
      const m = manual = { who: rowKey(td.closest('tr')), md: mdOf(td) };
      openSheetWatch(m);
      return;
    }
    const fb = e.target.closest('[data-test-modal-button]');
    const m = manual;
    if (!fb || !m || !m.dlg || !m.dlg.contains(fb) || !m.before) return;
    const add = dlgTitle(m.dlg) === 'Add shift', del = fb.matches('.button--destructive');
    if (!add && !del && fb.getAttribute('data-test-modal-button') !== 'primary') return;
    const after = readSheet(m.dlg), repeat = m.dlg.querySelectorAll('input[type=checkbox]:checked:not(.color-swatch)').length > 1;
    const rec = v => ({ who: m.who, md: m.md, job: v.job, s: v.s, e: v.e, notes: v.notes });
    let delBefore = 0;
    try { if (del) delBefore = matches(rec(m.before), true).length; } catch (err) { return; }
    // Save can be clicked again after Square rejects the first try: only the last click records.
    const seq = m.seq = (m.seq || 0) + 1;
    waitFor(() => !m.dlg.isConnected, 6000).then(async gone => {
      if (!gone || driving || seq !== m.seq || m.done) return;
      m.done = true;
      if (del) {
        const r = rec(m.before), pub = !!await waitFor(() => { try { return matches(r, true).length > delBefore; } catch (err) { return false; } }, 1500);
        pushHist({ kind: 'delete', rec: r, pub });
        toast('Deleted ' + range(r.s, r.e) + ' ' + r.md, false, undoBtn);
      } else if (after.s != null && after.e != null && after.sd === m.before.sd && !repeat) {
        if (add) { pushHist({ kind: 'create', rec: rec(after) }); toast('Added ' + range(after.s, after.e) + ' ' + m.md, false, undoBtn); }
        else if (JSON.stringify(rec(after)) !== JSON.stringify(rec(m.before))) { pushHist({ kind: 'edit', from: rec(m.before), to: rec(after) }); toast('Saved ' + range(after.s, after.e) + ' ' + m.md, false, undoBtn); }
      }
    });
  }, true);
  async function openSheetWatch(m) {
    const dlg = await waitFor(() => findDialog('Edit shift') || findDialog('Add shift'), 3000);
    if (!dlg || manual !== m) return;
    if (dlgTitle(dlg) === 'Edit shift') await waitFor(() => readTime(dlg, 'start') != null, 1500);
    m.dlg = dlg; m.before = readSheet(dlg);
  }

  document.addEventListener('keydown', e => {
    if (!document.documentElement.classList.contains('tm-sq-on') || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase(), t = e.target;
    if ((k !== 'z' && k !== 'y') || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) || openDialogs().length) return;
    e.preventDefault(); e.stopPropagation();
    undoRedo(k === 'y' || e.shiftKey);
  }, true);

  // Toast with an optional action button (e.g. Undo)
  let toastTimer = 0;
  function toast(msg, err, action) {
    let t = document.getElementById('tm-sq-toast');
    if (!t) { t = h('div', { id: 'tm-sq-toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(t); }
    t.className = err ? 'err' : '';
    t.textContent = msg;
    if (action) { const b = h('button', { type: 'button' }, action[0]); b.addEventListener('click', () => { t.remove(); action[1](); }); t.appendChild(b); }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), err ? 10000 : 7000);
  }

  // The menu itself
  let ctx = null;
  function closeCtx() { if (ctx) { ctx.remove(); ctx = null; } }
  function openCtx(x, y, t) {
    const items = [];
    const add = (label, fn, o = {}) => items.push({ label, fn, ...o });
    const sep = () => items.length && items[items.length - 1] !== '-' && items.push('-');
    const week = !!document.querySelector('.schedule-table');
    const shift = t.closest('.schedule-cell-button--existing, .timeline-schedule-cell-button--existing');
    const td = tdOf(t), th = t.closest('th.schedule-table__date-header');
    const wk = { title: 'Week view only' };
    if (shift) {
      const inWeek = !!tdOf(shift), past = /--in-past/.test(shift.className) || shift.disabled, del = shift.classList.contains('schedule-cell-button--deleted');
      const sp = spanOf(shift), next = inWeek && tdOf(shift).nextElementSibling;
      if (sp) add(range(sp[0], sp[1]), null, { head: true });
      add('Edit…', () => (shift.querySelector('.timeline-schedule-cell-button__time-entry') || shift).click(), { dis: shift.disabled });
      if (del) add('Restore shift', () => restoreShift(shift), { dis: !inWeek || shift.disabled, ...wk });
      add('Copy shift', () => copyShift(shift), { dis: !inWeek, ...wk });
      add('Copy times as text', () => copyText(shift), { dis: !sp });
      add('Duplicate to next day', () => duplicateNext(shift), { dis: !inWeek || !next || !next.matches('td[data-test-weekday-column]'), title: 'Same person, the next day (this week only)' });
      add('Delete shift', () => deleteShift(shift), { dis: !inWeek || past || del, danger: true, title: inWeek ? 'Undo brings it back' : wk.title });
    } else if (td) {
      const create = td.querySelector('.schedule-cell-button--create:not([disabled])');
      add('Paste shift' + (clip ? ' ' + range(clip.s, clip.e) : ''), () => pasteInto(td, clip, 'Paste'), { dis: !clip || !create, title: clip ? (create ? clip.job : 'No add button here (past day?)') : 'Copy a shift first' });
      add('Add shift here…', () => create.click(), { dis: !create });
    } else if (th) {
      const col = (headerDays(th.closest('.schedule-table')) || []).find(c => c.th === th);
      const strip = th.querySelector('.tm-ev');
      if (col) {
        add('Hide ' + col.day, () => { S.hidden = S.hidden.concat(col.day); save(); apply(); });
        add('Only ' + col.day, () => { S.hidden = DAYS.filter(d => d !== col.day); save(); apply(); });
      }
      add('Show all days', () => { S.hidden = []; save(); apply(); }, { dis: !S.hidden.length });
      add('Day details', () => openPop(strip, strip._tmInfo), { dis: !strip || !strip._tmInfo, title: strip ? '' : 'Turn on Events' });
    }
    sep();
    const u = hist.undo[hist.undo.length - 1], r = hist.redo[hist.redo.length - 1];
    add('Undo' + (u ? ' ' + describe(u) : ''), () => undoRedo(false), { dis: !u || !week, key: 'Ctrl+Z' });
    add('Redo' + (r ? ' ' + describe(r) : ''), () => undoRedo(true), { dis: !r || !week, key: 'Ctrl+Y' });
    sep();
    const tog = (label, k) => add(label, () => { S[k] = !S[k]; save(); apply(); }, { on: !!S[k] });
    tog('Events', 'events');
    if (week) tog('Fit', 'fit');
    tog('Read', 'read');
    add('Colors…', () => togglePanel(true));

    closeCtx();
    ctx = h('div', { id: 'tm-sq-ctx', role: 'menu', 'aria-label': 'Schedule helper' });
    items.forEach(it => {
      if (it === '-') return ctx.appendChild(h('hr'));
      if (it.head) return ctx.appendChild(h('div', { cls: 'tm-ctx-h' }, it.label));
      const b = h('button', { type: 'button', role: 'menuitem', cls: it.danger ? 'danger' : '' }, h('span', null, (it.on !== undefined ? (it.on ? '✓ ' : '   ') : '') + it.label), it.key ? h('span', { cls: 'k' }, it.key) : null);
      if (it.title) b.title = it.title;
      if (it.dis) b.setAttribute('aria-disabled', 'true');
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (it.dis) return; closeCtx(); it.fn(); });
      ctx.appendChild(b);
    });
    document.body.appendChild(ctx);
    ctx.style.left = Math.max(4, Math.min(innerWidth - ctx.offsetWidth - 4, x)) + 'px';
    ctx.style.top = Math.max(4, Math.min(innerHeight - ctx.offsetHeight - 4, y)) + 'px';
    const first = ctx.querySelector('button:not([aria-disabled])');
    if (first) first.focus({ preventScroll: true });
  }
  document.addEventListener('contextmenu', e => {
    if (ctx) { closeCtx(); return; } // second right-click: the browser's own menu
    const t = e.target;
    if (!document.documentElement.classList.contains('tm-sq-on') || !t.closest) return;
    if (t.closest('input, textarea, select, [contenteditable], a[href], .dialog--modal, .popover, #tm-sq-theme, #tm-sq-evpop, #tm-sq-coach')) return;
    if (!t.closest('.schedule-table, .timeline-table__wrapper, #tm-sq-bar, .tm-ev-day')) return;
    e.preventDefault();
    openCtx(e.clientX, e.clientY, t);
  }, true);
  document.addEventListener('mousedown', e => { if (ctx && e.button !== 2 && !ctx.contains(e.target)) closeCtx(); }, true);
  document.addEventListener('keydown', e => {
    if (!ctx) return;
    if (e.key === 'Escape') { e.preventDefault(); closeCtx(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const bs = [...ctx.querySelectorAll('button:not([aria-disabled])')], i = bs.indexOf(document.activeElement);
    if (bs.length) bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus();
  }, true);
  window.addEventListener('blur', closeCtx);
  window.addEventListener('scroll', closeCtx, true);

  // ---- Coach: schedule checks, hours, coverage sparklines, gap filler, forecast ---------------
  // Reads the Week grid only. The one write is the gap filler's Add button: a user click that goes
  // through the same sheet driver (and undo history) as the right-click menu. Nothing leaves the browser.
  const FC_KEY = 'sqFocusForecast', WK_KEY = 'sqFocusWeeks', WK_MAX = 16, WEEK = 7 * 1440;
  // otStart: -1 = overtime week = the schedule's week, else 0..6 (Sun..Sat) + otHour, like Square's workweek setting
  const CO_DEF = { otWeek: 40, otWarn: 36, maxShift: 10, minShift: 3, minRest: 10, maxStreak: 6, spark: true, splh: 0, otStart: -1, otHour: 0 };
  const CO_FIELDS = [['otWeek', 'Weekly overtime after (h)'], ['otWarn', 'Warn from (h)'], ['maxShift', 'Long shift over (h)'], ['minShift', 'Short shift under (h)'],
    ['minRest', 'Rest between shifts (h)'], ['maxStreak', 'Max days in a row'], ['splh', 'Sales per labor hour (forecast)']];
  const coCfg = () => Object.assign({}, CO_DEF, S.coach || {});
  const SL = 15, NS = 96;
  const fh = x => (Math.round(x * 10) / 10) + ' h';
  const isoAdd = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d); };
  const mdOfIso = iso => +iso.slice(5, 7) + '/' + +iso.slice(8, 10);
  const sameMD = (a, b) => a.split('/').map(Number).join('/') === b.split('/').map(Number).join('/');
  // Checks a forecast pack and keeps only the parts it can use; throws when nothing usable is left.
  function cleanForecast(j) {
    const hrs = a => Array.isArray(a) && a.length === 24 && a.every(v => typeof v === 'number' && isFinite(v) && v >= 0);
    if (!j || typeof j !== 'object' || !j.weekday || typeof j.weekday !== 'object') throw new Error('not a forecast file (needs weekday.{sun..sat}: 24 hourly numbers)');
    const out = { v: j.v, made: typeof j.made === 'string' ? j.made.slice(0, 40) : '', splh: +j.splh > 0 ? +j.splh : 0, weekday: {}, dates: {} };
    WDAY.forEach(k => { if (hrs(j.weekday[k])) out.weekday[k] = j.weekday[k]; });
    const bad = WDAY.filter(k => j.weekday[k] !== undefined && !out.weekday[k]);
    if (bad.length || !Object.keys(out.weekday).length) throw new Error('weekday.' + (bad[0] || 'sun') + ' must be 24 numbers, 0 or more');
    // dates[iso] = {sales, note, lift, why}; an optional days[iso] = {why, note} is merged in
    const obj = o => (o && typeof o === 'object' ? o : {});
    [obj(j.dates), obj(j.days)].forEach(src => Object.keys(src).forEach(iso => {
      const d = src[iso], x = out.dates[iso] || {};
      if (!/^\d{4}-\d\d-\d\d$/.test(iso) || !d || typeof d !== 'object') return;
      if (!x.sales && hrs(d.sales)) x.sales = d.sales;
      ['note', 'why'].forEach(k => { if (!x[k] && typeof d[k] === 'string' && d[k].trim()) x[k] = d[k].trim().slice(0, 300); });
      if (x.lift === undefined && typeof d.lift === 'number' && isFinite(d.lift)) x.lift = d.lift;
      if (Object.keys(x).length) out.dates[iso] = x;
    }));
    // The result is stored and cleaned again on every read, so it keeps the input's shape (target as a percent).
    // labor = {splh_by_weekday_hour: {sun..sat: [24]}, target_labor_pct: 25 or 0.25}; bad parts are dropped
    const lab = obj(j.labor), byH = obj(lab.splh_by_weekday_hour), t = +lab.target_labor_pct;
    const splhH = {};
    WDAY.forEach(k => { if (hrs(byH[k])) splhH[k] = byH[k]; });
    if (Object.keys(splhH).length || (t > 0 && t < 100)) out.labor = { splh_by_weekday_hour: splhH, target_labor_pct: t > 0 && t < 100 ? (t <= 1 ? t * 100 : t) : 0 };
    return out;
  }
  let fcCache = null, fcVer = 0;
  function forecast() {
    if (fcCache === null) { try { fcCache = cleanForecast(JSON.parse(localStorage.getItem(FC_KEY))); } catch (e) { fcCache = false; } fcVer++; }
    return fcCache || null;
  }
  // Last-seen weeks (keyed by the week's first date): hours per day, and each person's shifts under a
  // hash of their row title (no names stored). Used for week-over-week, and for overtime, rest and
  // days-in-a-row checks that cross into the next or previous week. Stays in this browser.
  const hashKey = s => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return 'p' + (x >>> 0).toString(36); };
  let wkMem = null, wkSig = '';
  const wkGet = () => { if (!wkMem) { try { wkMem = JSON.parse(localStorage.getItem(WK_KEY)) || {}; } catch (e) { wkMem = {}; } } return wkMem; };
  function rememberWeek(M) {
    const people = {};
    M.people.forEach(p => { if (p.shifts.length) people[hashKey(p.who)] = p.shifts.map(x => [x.s, x.e, x.e - x.s + x.dst]); });
    const rec = { days: M.days.map(d => Math.round(d.hours * 100) / 100), people };
    const sig = M.iso0 + JSON.stringify(rec);
    if (sig === wkSig) return;
    wkSig = sig;
    const all = wkGet();
    all[M.iso0] = Object.assign(rec, { t: Date.now() });
    Object.keys(all).sort((a, b) => all[b].t - all[a].t).slice(WK_MAX).forEach(k => delete all[k]);
    try { localStorage.setItem(WK_KEY, JSON.stringify(all)); } catch (e) {}
  }
  window.addEventListener('storage', e => {
    if (e.key === FC_KEY) { fcCache = null; schedule(); }
    if (e.key === WK_KEY) { wkMem = null; wkSig = ''; schedule(); }
  });
  // Square's availability text: "Available All day", "Not available", "Available 12:20 – 9 pm",
  // "Available 10 am – 2 pm", "Available 11 – 12 am" (start takes the end's am/pm; an end of 12 am is midnight).
  function parseAvail(txt) {
    txt = (txt || '').replace(/\s+/g, ' ').trim();
    if (/^not available/i.test(txt)) return { none: true };
    if (/all day/i.test(txt)) return { all: true };
    const m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*[–-]\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)/i.exec(txt);
    if (!m) return null;
    const cv = (hh, mm, ap) => (+hh % 12) * 60 + (+mm || 0) + (/pm/i.test(ap) ? 720 : 0);
    const s = cv(m[1], m[2], m[3] || m[6]), e0 = cv(m[4], m[5], m[6]);
    let e = e0 === 0 ? 1440 : e0;
    if (e <= s) e += 1440;
    return { s, e };
  }
  // A shift's times from its <time datetime> pair: s = wall-clock minutes on its start date, e = s + wall
  // length (past 1440 when it crosses midnight), dur = real minutes (differs from e - s only on a DST night).
  function shiftTimes(b) {
    const t = [...b.querySelectorAll('time[datetime]')].map(x => x.getAttribute('datetime')).filter(v => /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v));
    if (t.length < 2) return null;
    const s = toMin(t[0].slice(11, 16)), days = Math.round((Date.parse(t[1].slice(0, 10)) - Date.parse(t[0].slice(0, 10))) / 864e5) || 0;
    let e = toMin(t[1].slice(11, 16)) + 1440 * Math.max(0, days);
    if (e <= s) e += 1440;
    const real = (Date.parse(t[1]) - Date.parse(t[0])) / 60000;
    return { s, e, dur: real > 0 && Math.abs(real - (e - s)) <= 60 ? real : e - s, date: t[0].slice(0, 10) };
  }
  // Minutes from the week's first midnight (wall clock). Shifts from the cached weeks around it sit at -WEEK / +WEEK.
  function weekModel(table) {
    const t = table && table.querySelector('table');
    if (!t || !t.tBodies[0]) return null;
    const hd = headerDays(table), mds = hd.map(c => c.date);
    if (!mds.length) return null;
    const people = new Map(), open = [];
    let staged = 0, deleted = 0, iso0 = null;
    [...t.tBodies[0].rows].forEach(tr => {
      const isOpen = tr.classList.contains('schedule-table__row--open-shift'), who = rowKey(tr);
      if (!isOpen && !who) return;
      let p = null;
      if (!isOpen) { p = people.get(who); if (!p) people.set(who, p = { who, tr: ownerRow(tr), shifts: [], off: new Set(), avail: {}, tds: {} }); }
      tr.querySelectorAll('td[data-test-weekday-column]').forEach(td => {
        const md = mdOf(td), di = mds.indexOf(md);
        if (di < 0) return;
        if (p) (p.tds[di] = p.tds[di] || []).push(td);
        td.querySelectorAll('.schedule-cell-button').forEach(b => {
          const c = b.className;
          if (/--time-off\b/.test(c)) { if (p) p.off.add(di); return; }
          if (/--availability\b/.test(c)) { const a = parseAvail(b.textContent); if (p && a) p.avail[di] = a; return; }
          if (!/--existing\b/.test(c)) return;
          if (/--deleted\b/.test(c)) { deleted++; return; }
          if (/--staged\b/.test(c)) staged++;
          const st = shiftTimes(b);
          if (!st) return;
          if (!iso0) iso0 = isoAdd(st.date, -di);
          const x = { b, td, di, md, s: di * 1440 + st.s, e: di * 1440 + st.e, dst: st.dur - (st.e - st.s), job: b.getAttribute('data-test-schedule-cell-button-title') || '', past: /--in-past\b/.test(c) || b.disabled };
          (p ? p.shifts : open).push(x);
        });
      });
    });
    // Dates with the year: from a shift's own datetime when there is one (so a week across New Year stays one week)
    if (!iso0 || !sameMD(mdOfIso(iso0), mds[0])) iso0 = isoFromMD(mds[0]);
    let isos = mds.map((_, i) => isoAdd(iso0, i));
    if (!isos.every((iso, i) => sameMD(mdOfIso(iso), mds[i]))) isos = mds.map(isoFromMD);
    const cache = wkGet(), prev = cache[isoAdd(iso0, -7)], next = cache[isoAdd(iso0, 7)];
    people.forEach(p => {
      const k = hashKey(p.who);
      p.prev = ghostsOf(prev, -WEEK, k, iso0); p.next = ghostsOf(next, WEEK, k, iso0);
      linkShifts(p, []);
    });
    return { mds, isos, iso0, ths: hd.map(c => c.th), people, open, staged, deleted, prev, next };
  }
  // Shifts of a cached week as read-only "ghosts" (no button), at offset off from the week being checked
  const ghostsOf = (wk, off, k, iso0, skipDay) => ((wk && wk.people && wk.people[k]) || []).filter(([s]) => Math.floor(s / 1440) !== skipDay).map(([s, e, dur]) => {
    const di = Math.floor(s / 1440) + off / 1440;
    return { s: s + off, e: e + off, dst: dur - (e - s), di, md: mdOfIso(isoAdd(iso0, di)), ghost: true };
  });
  function linkShifts(p, same) {
    p.shifts.sort((a, b) => a.s - b.s);
    p.hours = p.shifts.reduce((a, x) => a + (x.e - x.s + x.dst) / 60, 0);
    p.all = p.prev.concat(same, p.shifts, p.next).sort((a, b) => a.s - b.s);
  }
  // Overtime weeks that overlap the shown week: one when the workweek starts with the schedule's week,
  // else the one ending and the one starting inside it (each needs the cached week on that side).
  function otWindows(M, cfg) {
    const k = cfg.otStart >= 0 && cfg.otStart <= 6 ? (Math.round(cfg.otStart) - new Date(M.iso0 + 'T12:00:00').getDay() + 7) % 7 : -1;
    const b = k < 0 ? 0 : k * 1440 + Math.min(23, Math.max(0, Math.round(cfg.otHour) || 0)) * 60;
    return b ? [{ a: b - WEEK, z: b, full: !!M.prev }, { a: b, z: b + WEEK, full: !!M.next }] : [{ a: 0, z: WEEK, full: true }];
  }
  const inWin = (p, w) => p.all.reduce((t, x) => t + Math.max(0, Math.min(x.e, w.z) - Math.max(x.s, w.a)) + (x.s >= w.a && x.s < w.z ? x.dst : 0), 0) / 60;
  function otOf(M, p, cfg) {
    const ws = otWindows(M, cfg).map(w => Object.assign({ hrs: inWin(p, w) }, w));
    return { ws, top: ws.reduce((a, w) => (w.hrs > a.hrs ? w : a)), split: ws.length > 1 };
  }
  const wkLabel = (M, w) => { const di = Math.floor(w.a / 1440), m = w.a - di * 1440; return DAYS[new Date(isoAdd(M.iso0, di) + 'T12:00:00').getDay()] + ' ' + mdOfIso(isoAdd(M.iso0, di)) + (m ? ' ' + clock(m, true) : ''); };
  // Headcount per 15 min across the week (index 0 = the week's first midnight); shifts past midnight
  // count on the next day, and last week's overnight shifts (cached) count on the first morning.
  function weekSlots(M) {
    const s = new Array(7 * NS).fill(0);
    M.people.forEach(p => p.all.forEach(x => { for (let i = Math.max(0, Math.floor(x.s / SL)); i < 7 * NS && i * SL < x.e; i++) s[i]++; }));
    return s;
  }
  // Needed headcount per 15 min: the private forecast first (sales by hour / sales per labor hour), else the event board.
  function fcDay(iso) {
    const f = forecast();
    if (!f) return null;
    const d = (f.dates || {})[iso], wd = WDAY[new Date(iso + 'T12:00:00').getDay()];
    const sales = (d && d.sales) || (f.weekday || {})[wd];
    if (!Array.isArray(sales) || sales.length !== 24) return null;
    // Sales per labor hour for each hour: the panel's own setting, else the pack's hourly table, else its single value
    const own = +coCfg().splh, byH = f.labor && f.labor.splh_by_weekday_hour[wd], one = +f.splh || 0;
    const splhH = sales.map((_, hr) => own || (byH && byH[hr] > 0 ? byH[hr] : one));
    return { sales, total: sales.reduce((a, b) => a + (+b || 0), 0), note: d && d.note, why: d && d.why, lift: d && d.lift, special: !!d, splh: splhH.some(v => v > 0), splhH };
  }
  // Needed headcount per 15 min over the day and the night after it (2 x 96 slots): the private
  // forecast first (sales by hour / sales per labor hour), else the event board's staffing blocks.
  function needSlots(iso) {
    const fc = fcDay(iso), n = new Array(2 * NS).fill(0);
    if (fc && fc.splh) {
      fc.sales.forEach((v, hr) => { const r = fc.splhH[hr], k = v > 0 && r > 0 ? Math.max(1, Math.ceil(v / r)) : 0; for (let i = 0; i < 4; i++) n[hr * 4 + i] = k; });
      return { n, src: 'forecast' };
    }
    const data = S.events ? loadBoard() : null;
    const info = data && dayInfo(data, iso, []);
    if (!info || !info.need || !info.need.blocks.length) return null;
    info.need.blocks.forEach(b => { const a = toMin(b.start); let e = toMin(b.end); if (e <= a) e += 1440; for (let i = Math.floor(a / SL); i < 2 * NS && i * SL < e; i++) n[i] += b.n; });
    return { n, src: info.need.normal ? 'board (normal day)' : 'board' };
  }
  function shortWins(n, s) {
    const out = [];
    for (let i = 0; i < NS; i++) {
      const gap = n[i] - s[i];
      if (gap <= 0) continue;
      const last = out[out.length - 1];
      if (last && last.end === i * SL) { last.end += SL; last.gap = Math.max(last.gap, gap); } else out.push({ start: i * SL, end: (i + 1) * SL, gap });
    }
    return out;
  }
  // Who could cover start..end on day di: free that day around it, available, not on time off, stays under overtime, keeps rest.
  function candidates(M, di, start, end, cfg) {
    const len = Math.max(end - start, cfg.minShift * 60), s = start, e = Math.min(1440, start + len), out = [], rest = cfg.minRest * 60;
    const S0 = di * 1440 + s, E0 = di * 1440 + e;
    M.people.forEach(p => {
      const create = (p.tds[di] || []).map(td => td.querySelector('.schedule-cell-button--create:not([disabled])')).find(Boolean);
      if (!create || p.off.has(di)) return;
      const a = p.avail[di];
      if (a && a.none) return;
      const fits = !a ? null : a.all || (s >= a.s && e <= a.e);
      if (fits === false) return;
      if (p.all.some(x => x.di !== di && x.s < E0 + rest && S0 < x.e + rest)) return;
      if (p.all.some(x => x.s < E0 && S0 < x.e)) return;
      const w = otWindows(M, cfg).find(w => S0 >= w.a && S0 < w.z), hrs = (w ? inWin(p, w) : p.hours) + (e - s) / 60;
      if (hrs > cfg.otWeek) return;
      const jobs = {}; p.shifts.forEach(x => { if (x.job) jobs[x.job] = (jobs[x.job] || 0) + 1; });
      const job = Object.keys(jobs).sort((x, y) => jobs[y] - jobs[x])[0] || '';
      out.push({ p, s, e, hrs, known: fits === true, sameDay: p.shifts.some(x => x.di === di), job });
    });
    return out.sort((x, y) => (y.known - x.known) || (x.sameDay - y.sameDay) || (x.hrs - y.hrs)).slice(0, 3);
  }
  const issueList = () => { const out = []; out.add = (sev, rule, msg, sh, el) => { const it = { sev, rule, msg, sh: [].concat(sh || []).filter(x => !x.ghost), el }; out.push(it); return it; }; return out; };
  function personIssues(M, cfg, add) {
    M.people.forEach(p => {
      const sh = p.shifts, who = p.who;
      p.ot = otOf(M, p, cfg);
      if (M.dayOnly && !M.wk) p.ot.top.hrs = 0;
      const w = p.ot.top, wk = p.ot.split ? ' in workweek from ' + wkLabel(M, w) + (w.full ? '' : ', other week not seen yet') : '';
      if (w.hrs > cfg.otWeek) add('err', 'ot', who + ': ' + fh(w.hrs) + ' (over ' + cfg.otWeek + ')' + wk, sh, p.tr);
      else if (w.hrs >= cfg.otWarn) add('warn', 'ot', who + ': ' + fh(w.hrs) + ' (near ' + cfg.otWeek + ')' + wk, sh, p.tr);
      sh.forEach(x => {
        const L = (x.e - x.s + x.dst) / 60, at = who + ' ' + x.md;
        if (L > cfg.maxShift) add('warn', 'long', at + ': ' + fh(L) + ' shift', x);
        if (L < cfg.minShift) add('info', 'short', at + ': ' + fh(L) + ' shift', x);
        if (p.off.has(x.di)) add('err', 'timeoff', at + ': scheduled on time off', x);
        const a = p.avail[x.di], s0 = x.s - x.di * 1440, e0 = x.e - x.di * 1440;
        if (a && a.none) add('err', 'avail', at + ': not available', x);
        else if (a && !a.all && (s0 < a.s || e0 > a.e)) add('warn', 'avail', at + ': outside availability ' + range(a.s, a.e), x);
      });
      // Pairs in time order against the shift that ends latest so far (a short shift inside a long one is an
      // overlap, not a split). Cached shifts of the weeks around count when the pair touches this week.
      let last = null;
      p.all.forEach(x => {
        if (last && !(x.ghost && last.ghost)) {
          const pair = [last, x], at = who + ' ' + last.md;
          if (x.s < last.e) add('err', 'overlap', at + ': overlapping shifts' + (x.md !== last.md ? ' (' + x.md + ')' : ''), pair);
          else if (x.di === last.di) add('info', 'split', at + ': split shift, ' + fh((x.s - last.e) / 60) + ' gap', pair);
          else if (x.s - last.e < cfg.minRest * 60) add('warn', 'rest', who + ': ' + fh((x.s - last.e) / 60) + ' rest ' + last.md + ' → ' + x.md, pair);
        }
        if (!last || x.e > last.e) last = x;
      });
      const days = [...new Set(p.all.map(x => x.di))].sort((a, b) => a - b);
      let best = 0;
      for (let i = 0, j = 0; i < days.length; i++) {
        if (i && days[i] !== days[i - 1] + 1) j = i;
        const run = i - j + 1;
        if (days[i] >= 0 && days[j] <= 6 && run > best) best = run;
      }
      if (best > cfg.maxStreak) add('warn', 'streak', who + ': ' + best + ' days in a row', sh, p.tr);
    });
  }
  function coachIssues(M, cfg) {
    const out = issueList(), add = out.add;
    personIssues(M, cfg, add);
    const ws = weekSlots(M), wn = new Array(8 * NS).fill(0), src = [];
    M.isos.forEach((iso, di) => { const nd = needSlots(iso); if (nd) { src[di] = nd.src; nd.n.forEach((v, i) => { wn[di * NS + i] += v; }); } });
    M.days = M.mds.map((md, di) => {
      const s = ws.slice(di * NS, (di + 1) * NS), n = wn.slice(di * NS, (di + 1) * NS);
      const need = src[di] || n.some(v => v) ? { n, src: src[di] || src[di - 1] || 'board' } : null, th = M.ths[di];
      const short = need ? shortWins(need.n, s) : [];
      short.forEach(w => add(w.gap > 1 ? 'err' : 'warn', 'cover', md + ': short ' + w.gap + ' · ' + range(w.start, w.end) + ' (' + need.src + ')', null, th)._fill = { di, w });
      const hours = [...M.people.values()].reduce((a, p) => a + p.shifts.filter(x => x.di === di).reduce((b, x) => b + (x.e - x.s + x.dst) / 60, 0), 0);
      return { md, iso: M.isos[di], s, need, short, th, hours, fc: fcDay(M.isos[di]) };
    });
    if (M.open.length) add('info', 'open', M.open.length + ' open shift' + (M.open.length > 1 ? 's' : '') + ' not assigned', M.open);
    if (M.staged || M.deleted) add('info', 'pending', 'Not published yet: ' + M.staged + ' new/changed, ' + M.deleted + ' deletion' + (M.deleted === 1 ? '' : 's'));
    return out;
  }
  const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  function spark(d, lo, hi, max, H = 18) {
    const W = 120, x = i => ((i * SL - lo) / (hi - lo)) * W, y = v => H - (v / max) * (H - 1);
    const a = lo / SL, b = hi / SL;
    let area = 'M' + x(a) + ',' + H, line = '';
    for (let i = a; i < b; i++) area += 'L' + x(i) + ',' + y(d.s[i]) + 'L' + x(i + 1) + ',' + y(d.s[i]);
    area += 'L' + W + ',' + H + 'Z';
    const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    d.short.forEach(w => svg.appendChild(svgEl('rect', { x: x(w.start / SL), y: 0, width: Math.max(1, x(w.end / SL) - x(w.start / SL)), height: H, class: 'tm-co-gap' })));
    svg.appendChild(svgEl('path', { d: area, class: 'tm-co-area' }));
    if (d.need) { for (let i = a; i < b; i++) line += (line ? 'L' : 'M') + x(i) + ',' + y(d.need.n[i]) + 'L' + x(i + 1) + ',' + y(d.need.n[i]); svg.appendChild(svgEl('path', { d: line, class: 'tm-co-need' })); }
    return svg;
  }
  let coach = { issues: [], M: null, count: 0 };
  // ---- Day view: the same checks for the day on screen. Overtime, rest and days in a row use the
  // last-seen Week of that date (cache), since the Day page shows one day only.
  const clockMin = t => { const m = /(\d{1,2})(?::(\d\d))?\s*([ap])\.?m/i.exec(t || ''); return m ? (+m[1] % 12) * 60 + (+m[2] || 0) + (/p/i.test(m[3]) ? 720 : 0) : null; };
  // Day shifts carry their times only in aria-label ("Shift scheduled from 10:30 am to 7:30 pm")
  function daySpan(b) {
    const m = /(\d{1,2}(?::\d\d)?\s*[ap]\.?m)\D+?(\d{1,2}(?::\d\d)?\s*[ap]\.?m)/i.exec(b.getAttribute('aria-label') || '');
    if (!m) return spanOf(b) || null;
    const s = clockMin(m[1]);
    let e = clockMin(m[2]);
    if (e <= s) e += 1440;
    return [s, e];
  }
  function dayDate() {
    const lbl = document.querySelector('[data-test-sq-date-filter-dropdown-trigger]');
    const d = lbl && new Date(lbl.textContent.trim().replace(/^\w+,\s*/, ''));
    return d && !isNaN(d) ? isoOf(d) : null;
  }
  const dayRowKey = tr => { const c = tr.querySelector('.timeline-table__column--left__content--schedule'); const t = c && [...c.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()); return t ? t.textContent.trim() : ''; };
  const dayButtons = timeline => [...timeline.querySelectorAll('.timeline-schedule-cell-button--existing')].filter(b => {
    const tr = b.closest('tr');
    return !/--(deleted|availability|time-off)\b/.test(b.className) && !(tr && (/open-shift/.test(tr.className) || /^open shifts?$/i.test(dayRowKey(tr))));
  });
  function dayModel(timeline) {
    const iso = dayDate();
    if (!iso) return null;
    const cache = wkGet();
    let iso0 = iso, di = 0, wk = null;
    for (let i = 0; i < 7; i++) { const k = isoAdd(iso, -i); if (cache[k]) { iso0 = k; di = i; wk = cache[k]; break; } }
    const md = mdOfIso(iso), people = new Map();
    let staged = 0, deleted = 0;
    timeline.querySelectorAll('tbody tr').forEach(tr => {
      const who = dayRowKey(tr);
      // The Day view's open-shift row has no class of its own: known by its label (English UI)
      if (!who || /open-shift/.test(tr.className) || /^open shifts?$/i.test(who)) return;
      let p = people.get(who);
      if (!p) people.set(who, p = { who, tr, shifts: [], off: new Set(), avail: {}, tds: {} });
      tr.querySelectorAll('.timeline-schedule-cell-button').forEach(b => {
        const c = b.className;
        if (/--time-off\b/.test(c)) { p.off.add(di); return; }
        if (/--availability\b/.test(c)) { const a = parseAvail(b.textContent); if (a) p.avail[di] = a; return; }
        if (!/--existing\b/.test(c)) return;
        if (/--deleted\b/.test(c)) { deleted++; return; }
        if (/--staged\b/.test(c)) staged++;
        const sp = daySpan(b);
        if (sp) p.shifts.push({ b, di, md, s: di * 1440 + sp[0], e: di * 1440 + sp[1], dst: 0, job: '' });
      });
    });
    const prev = cache[isoAdd(iso0, -7)], next = cache[isoAdd(iso0, 7)];
    people.forEach(p => {
      const k = hashKey(p.who);
      p.prev = ghostsOf(prev, -WEEK, k, iso0); p.next = ghostsOf(next, WEEK, k, iso0);
      linkShifts(p, ghostsOf(wk, 0, k, iso0, di));
    });
    return { dayOnly: true, di, wk, mds: [md], isos: [iso], iso0, ths: [], people, open: [], staged, deleted, prev, next };
  }
  function dayIssues(M, cfg) {
    const out = issueList(), add = out.add, di = M.di, iso = M.isos[0], md = M.mds[0];
    personIssues(M, cfg, add);
    const s = new Array(NS).fill(0);
    M.people.forEach(p => p.all.forEach(x => { for (let i = Math.max(0, Math.floor((x.s - di * 1440) / SL)); i < NS && i * SL < x.e - di * 1440; i++) s[i]++; }));
    const nd = needSlots(iso), pd = needSlots(isoAdd(iso, -1)), n = new Array(NS).fill(0);
    if (nd) nd.n.slice(0, NS).forEach((v, i) => { n[i] += v; });
    if (pd) pd.n.slice(NS).forEach((v, i) => { n[i] += v; });
    const need = nd || n.some(v => v) ? { n, src: (nd || pd).src } : null, short = need ? shortWins(n, s) : [];
    const el = document.querySelector('.tm-co-dayspark');
    short.forEach(w => add(w.gap > 1 ? 'err' : 'warn', 'cover', md + ': short ' + w.gap + ' · ' + range(w.start, w.end) + ' (' + need.src + ')', null, el));
    const hours = [...M.people.values()].reduce((a, p) => a + p.hours, 0);
    M.days = [{ md, iso, s, need, short, th: null, hours, fc: fcDay(iso) }];
    if (M.staged || M.deleted) add('info', 'pending', 'Not published yet: ' + M.staged + ' new/changed, ' + M.deleted + ' deletion' + (M.deleted === 1 ? '' : 's'));
    return out;
  }
  const sparkTitle = d => 'Coach: on the floor by 15 min' + (d.need ? ' vs needed (' + d.need.src + ')' : '') + ' · peak ' + Math.max(...d.s) + (Math.max(...d.s) ? ' at ' + fmt(d.s.indexOf(Math.max(...d.s)) * SL) : '') + ' · ' + fh(d.hours) + (d.fc ? ' · forecast $' + Math.round(d.fc.total) + (d.hours ? ', $' + Math.round(d.fc.total / d.hours) + '/labor h' : '') : '');
  // x range: earliest to latest slot with people or need, whole hours
  function sparkRange(days) {
    const all = days.flatMap(d => d.s.map((v, i) => (v || (d.need && d.need.n[i]) ? i : -1)).filter(i => i >= 0));
    return [all.length ? Math.floor(Math.min(...all) / 4) * 60 : 360, all.length ? Math.min(1440, Math.ceil((Math.max(...all) + 1) / 4) * 60) : 1380, Math.max(1, ...days.flatMap(d => d.s.concat(d.need ? d.need.n : [])))];
  }
  function renderDaySpark(timeline, M, issues, cfg) {
    let el = document.querySelector('.tm-co-dayspark');
    if (!M || !cfg.spark) { if (el) el.remove(); return; }
    const d = M.days[0], [lo, hi, max] = sparkRange([d]);
    const err = issues.filter(i => i.sev === 'err').length, warn = issues.filter(i => i.sev === 'warn').length;
    const sig = [lo, hi, max, d.s.join(), d.need ? d.need.n.join() + d.need.src : '', d.hours, d.fc ? d.fc.total : '', err, warn, issues.map(i => i.msg).join()].join('|');
    if (el && el.dataset.sig === sig && el.nextElementSibling === timeline) return;
    if (!el) {
      el = h('div', { cls: 'tm-co-dayspark', role: 'button', tabindex: '0' });
      el.addEventListener('click', () => toggleCoach(true));
      el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCoach(true); } });
    }
    if (el.nextElementSibling !== timeline) timeline.parentElement.insertBefore(el, timeline);
    el.dataset.sig = sig;
    el.title = sparkTitle(d) + ' · click for details';
    el.textContent = '';
    const worst = d.short.reduce((a, b) => (!a || b.gap > a.gap ? b : a), null);
    el.appendChild(h('div', { cls: 'tm-co-dayhead' }, h('b', null, 'Coach'), ' ' + fh(d.hours) + ' · peak ' + Math.max(...d.s),
      d.need ? (worst ? h('span', { cls: 'tm-ev-short' }, ' · Short ' + worst.gap + ' · ' + range(worst.start, worst.end) + (d.short.length > 1 ? ' +' + (d.short.length - 1) : '')) : h('span', { cls: 'tm-ev-ok' }, ' · ✓ covered')) : null,
      err ? h('span', { cls: 'tm-co-cnt tm-co-err' }, ' · ' + err + ' problem' + (err > 1 ? 's' : '')) : null,
      warn ? h('span', { cls: 'tm-co-cnt tm-co-warn' }, ' · ' + warn + ' warning' + (warn > 1 ? 's' : '')) : null));
    el.appendChild(spark(d, lo, hi, max, 26));
    const ticks = h('div', { cls: 'tm-co-ticks' }), step = hi - lo > 720 ? 180 : 120;
    for (let m = Math.ceil(lo / step) * step; m <= hi; m += step) ticks.appendChild(h('span', { style: 'left:' + ((m - lo) / (hi - lo) * 100) + '%' }, clock(m, true)));
    el.appendChild(ticks);
  }
  function renderCoach(table, timeline) {
    const cfg = coCfg();
    const M = !onPage() ? null : table ? weekModel(table) : timeline ? dayModel(timeline) : null;
    if (!M) {
      document.querySelectorAll('[data-tm-co]').forEach(el => el.removeAttribute('data-tm-co'));
      document.querySelectorAll('.tm-co-spark, .tm-co-dayspark').forEach(el => el.remove());
      coach = { issues: [], M: null, count: 0 }; refreshCoach(); return;
    }
    const issues = M.dayOnly ? dayIssues(M, cfg) : coachIssues(M, cfg), rank = { err: 3, warn: 2, info: 1 }, mark = new Map();
    if (!M.dayOnly) rememberWeek(M);
    issues.forEach(it => it.sh.forEach(x => { if (!x.b) return; const cur = mark.get(x.b); if (!cur || rank[it.sev] > rank[cur.sev]) mark.set(x.b, { sev: it.sev, msg: [] }); (mark.get(x.b).msg).push(it.msg); }));
    const DUR = '.schedule-table__row__cell--header__summary__duration, .timeline-table__column--left__content--schedule__summary__duration';
    document.querySelectorAll('[data-tm-co]').forEach(el => { if (!mark.has(el) && !el.matches(DUR)) el.removeAttribute('data-tm-co'); });
    mark.forEach((v, b) => { if (b.getAttribute('data-tm-co') !== v.sev) b.setAttribute('data-tm-co', v.sev); const t = 'Coach: ' + v.msg.join('; '); if (b.title !== t) b.title = t; });
    M.people.forEach(p => {
      const dur = p.tr && p.tr.querySelector(DUR);
      if (!dur) return;
      if (M.dayOnly && !M.wk) { dur.removeAttribute('data-tm-co'); return; }
      const ot = p.ot.top.hrs, lv = ot > cfg.otWeek ? 'err' : ot >= cfg.otWarn ? 'warn' : 'ok';
      if (dur.getAttribute('data-tm-co') !== lv) dur.setAttribute('data-tm-co', lv);
      const t = M.dayOnly ? 'Coach: ' + fh(ot) + ' in the week (last time you opened it in Week view, with this day as shown)' :
        fh(p.hours) + ' incl. unpublished · ' + new Set(p.shifts.map(x => x.di)).size + ' days' + (p.ot.split ? ' · workweek from ' + wkLabel(M, p.ot.top) + ': ' + fh(ot) : '');
      if (dur.title !== t) dur.title = t;
    });
    if (M.dayOnly) renderDaySpark(timeline, M, issues, cfg);
    else {
      // Sparklines share one x range (earliest start to latest end in the week) and one y scale
      const [lo, hi, max] = sparkRange(M.days);
      M.days.forEach(d => {
        if (!d.th) return;
        let el = d.th.querySelector(':scope > .tm-co-spark');
        if (!cfg.spark) { if (el) el.remove(); return; }
        const sig = [lo, hi, max, d.s.join(), d.need ? d.need.n.join() + d.need.src : '', d.hours, d.fc ? d.fc.total : ''].join('|');
        if (el && el.dataset.sig === sig) return;
        if (!el) { el = h('div', { cls: 'tm-co-spark' }); d.th.appendChild(el); }
        el.dataset.sig = sig;
        el.title = sparkTitle(d);
        el.textContent = '';
        el.appendChild(spark(d, lo, hi, max));
      });
    }
    const n = issues.filter(i => i.sev !== 'info').length;
    coach = { issues, M, count: n, cfg };
    refreshCoach();
  }
  function jump(it) {
    // The panel can outlive a re-render of the table: look the issue up again in the latest check
    it = coach.issues.find(i => i.sev === it.sev && i.msg === it.msg) || it;
    const el = (it.sh[0] && it.sh[0].b) || it.el;
    if (!el || !el.isConnected) return;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    el.classList.remove('tm-co-flash'); void el.offsetWidth; el.classList.add('tm-co-flash');
    setTimeout(() => el.classList.remove('tm-co-flash'), 1800);
  }
  function fillGap(c, md) {
    return drive('Add', async () => {
      const rec = { who: c.p.who, md, job: c.job, s: c.s, e: c.e, notes: '' };
      await opCreate(rec);
      pushHist({ kind: 'create', rec });
      toast('Added ' + range(c.s, c.e) + ' ' + md + ' for ' + c.p.who, false, undoBtn);
    });
  }
  function coachPanel() {
    let p = document.getElementById('tm-sq-coach');
    if (!p) { p = h('div', { id: 'tm-sq-coach', role: 'dialog', 'aria-label': 'Schedule coach' }); document.body.appendChild(p); }
    return p;
  }
  function toggleCoach(open) {
    const p = coachPanel(), want = open === undefined ? !p.classList.contains('open') : open;
    p.classList.toggle('open', want);
    if (want) { togglePanel(false); const bar = document.getElementById('tm-sq-bar'); p.style.bottom = ((bar ? bar.getBoundingClientRect().height : 44) + 16) + 'px'; p.dataset.sig = ''; }
    refreshCoach();
    buildBarSafe();
  }
  const fcLine = (fc, iso) => (fc.note || 'special day') + (fc.lift ? ' (' + (fc.lift > 0 ? '+' : '') + Math.round(fc.lift * 100) + '% vs a normal ' + DAYS[new Date(iso + 'T12:00:00').getDay()] + ')' : '');
  // Labor % of forecast sales, from Square's own labor cost on the page (the script hides the $; only the % is shown)
  function laborPct(M, sales) {
    const f = forecast(), target = f && f.labor ? f.labor.target_labor_pct : 0;
    if (!sales) return null;
    const money = el => { const v = el && parseFloat(el.textContent.replace(/[^\d.]/g, '')); return v > 0 ? v : 0; };
    const cost = M.dayOnly ? money(document.querySelector('.timeline-table__footer__labor-cost')) : money(document.querySelector('.schedule-table tfoot .schedule-table__footer__labor-cost'));
    if (!cost && !target) return null;
    if (!cost) return { text: 'Target labor ' + Math.round(target) + '% of sales (labor cost not on the page)', over: false };
    const pct = cost / sales * 100, hrs = M.days.reduce((a, d) => a + d.hours, 0), rate = hrs ? cost / hrs : 0;
    return { over: target > 0 && pct > target,
      text: 'Labor ' + Math.round(pct * 10) / 10 + '% of forecast sales' + (target ? ' · target ' + Math.round(target) + '%' + (rate ? ' ≈ ' + fh(target / 100 * sales / rate) : '') : '') };
  }
  // Week over week, from the previous week as last seen here (Square's own data for it isn't on the page)
  const delta = x => (Math.abs(x) < 0.05 ? '±0' : (x > 0 ? '+' : '−') + fh(Math.abs(x)));
  function wowRows(M, hrs) {
    const pw = M.prev, seen = pw && pw.t ? ' (seen ' + new Date(pw.t).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }) + ')' : '';
    if (!pw || !Array.isArray(pw.days) || pw.days.length !== 7) return M.dayOnly ? [] : [h('div', { cls: 'tm-ev-dim' }, 'Week over week: open the week before once to compare.')];
    if (M.dayOnly) { const was = +pw.days[M.di] || 0; return [h('div', { cls: 'tm-co-wowline' }, 'Same day last week: ' + fh(was) + ' · ' + delta(hrs - was) + seen)]; }
    const last = pw.days.reduce((a, b) => a + (+b || 0), 0);
    const grid = h('div', { cls: 'tm-co-wow', title: 'Scheduled hours by day vs the week before' + seen + '. Unpublished shifts count, deletions do not.' });
    const cell = (t, cls) => grid.appendChild(h('span', cls ? { cls } : null, t));
    cell(''); M.isos.forEach(iso => cell(DAYS[new Date(iso + 'T12:00:00').getDay()], 'tm-co-wowh')); cell('Week', 'tm-co-wowh');
    cell('This'); M.days.forEach(d => cell(String(Math.round(d.hours * 10) / 10))); cell(String(Math.round(hrs * 10) / 10));
    cell('Last'); pw.days.forEach(v => cell(String(Math.round((+v || 0) * 10) / 10))); cell(String(Math.round(last * 10) / 10));
    cell('±');
    M.days.map(d => d.hours).concat(hrs).forEach((v, i) => { const x = v - (i < 7 ? +pw.days[i] || 0 : last); cell(Math.abs(x) < 0.05 ? '·' : (x > 0 ? '+' : '−') + Math.round(Math.abs(x) * 10) / 10, x > 0.05 ? 'tm-co-up' : x < -0.05 ? 'tm-co-down' : ''); });
    return [h('div', { cls: 'tm-co-wowline' }, 'vs last week: ' + fh(last) + ' → ' + fh(hrs) + ' · ' + delta(hrs - last) + seen), grid];
  }
  function refreshCoach() {
    const p = document.getElementById('tm-sq-coach');
    if (!p || !p.classList.contains('open')) return;
    const { issues, M } = coach, cfg = coCfg(), f = forecast();
    const sig = JSON.stringify([issues.map(i => i.sev + i.msg), cfg, fcVer, M && [...M.people.values()].map(p => p.hours), M && M.prev && M.prev.days]);
    if (p.dataset.sig === sig) return;
    p.dataset.sig = sig;
    p.textContent = '';
    const close = h('button', { type: 'button', cls: 'tm-co-x', 'aria-label': 'Close' }, '×');
    close.addEventListener('click', () => toggleCoach(false));
    p.appendChild(h('div', { cls: 'tm-head' }, 'Coach', close));
    if (!M) { p.appendChild(h('div', { cls: 'tm-ev-dim' }, 'Open the Week or Day view to check the schedule.')); return; }
    if (M.dayOnly) p.appendChild(h('div', { cls: 'tm-ev-dim' }, M.wk ? 'Day view: overtime, rest and days in a row use this week as last seen in Week view.' : 'Day view: open this week once in Week view for overtime, rest and days-in-a-row checks.'));
    const hrs = M.days.reduce((a, d) => a + d.hours, 0), sales = M.days.reduce((a, d) => a + (d.fc ? d.fc.total : 0), 0);
    p.appendChild(h('div', { cls: 'tm-co-sum' }, fh(hrs) + ' scheduled · ' + [...M.people.values()].filter(x => x.shifts.length).length + ' people · peak ' + Math.max(...M.days.map(d => Math.max(...d.s))) +
      (sales ? ' · forecast $' + Math.round(sales).toLocaleString() + ' · $' + Math.round(sales / Math.max(1, hrs)) + '/labor h' : '')));
    wowRows(M, hrs).forEach(el => p.appendChild(el));
    if (f) {
      M.days.filter(d => d.fc && d.fc.special).forEach(d => p.appendChild(h('div', { cls: 'tm-co-note' }, d.md + ': ' + fcLine(d.fc, d.iso),
        d.fc.why ? h('div', { cls: 'tm-co-why' }, d.fc.why) : null)));
      const lp = laborPct(M, sales);
      if (lp) p.appendChild(h('div', { cls: 'tm-co-labor' + (lp.over ? ' tm-co-over' : '') }, lp.text));
    }
    const lab = { err: 'Problems', warn: 'Warnings', info: 'Notes' };
    ['err', 'warn', 'info'].forEach(sev => {
      const list = issues.filter(i => i.sev === sev);
      if (!list.length) return;
      p.appendChild(h('div', { cls: 'tm-co-sub tm-co-' + sev }, lab[sev] + ' (' + list.length + ')'));
      list.forEach(it => {
        const row = h('button', { type: 'button', cls: 'tm-co-item tm-co-' + sev }, it.msg);
        row.addEventListener('click', () => jump(it));
        p.appendChild(row);
        if (it._fill && !M.dayOnly) {
          const d = M.days[it._fill.di], cands = candidates(M, it._fill.di, it._fill.w.start, it._fill.w.end, cfg);
          const box = h('div', { cls: 'tm-co-cands' });
          if (!cands.length) box.appendChild(h('span', { cls: 'tm-ev-dim' }, 'Nobody free, available and under ' + cfg.otWeek + ' h'));
          cands.forEach(c => {
            const b = h('button', { type: 'button', title: (c.known ? 'Available' : 'Availability unknown') + ' · ' + fh(c.hrs) + ' after · ' + (c.job || 'their default job') + ' · adds the shift in Square (Undo with Ctrl+Z)' },
              '+ ' + c.p.who.split(/\s+/)[0] + ' ' + range(c.s, c.e) + (c.known ? '' : ' ?'));
            b.addEventListener('click', () => fillGap(c, d.md));
            box.appendChild(b);
          });
          p.appendChild(box);
        }
      });
    });
    if (!issues.length) p.appendChild(h('div', { cls: 'tm-ev-ok' }, '✓ No problems found'));
    const det = h('details', { cls: 'tm-co-set' }, h('summary', null, 'Rules and forecast'));
    CO_FIELDS.forEach(([k, label]) => {
      const inp = h('input', { type: 'number', min: '0', step: k === 'splh' ? '5' : '0.5', value: String(cfg[k]) });
      inp.addEventListener('change', () => { S.coach = Object.assign({}, S.coach, { [k]: Math.max(0, +inp.value || 0) }); save(); apply(); });
      det.appendChild(h('label', null, h('span', null, label), inp));
    });
    const ows = h('select', null, h('option', { value: '-1' }, 'Same as schedule'), DAYS.map((d, i) => h('option', { value: String(i) }, d)));
    ows.value = String(cfg.otStart >= 0 && cfg.otStart <= 6 ? cfg.otStart : -1);
    const owh = h('input', { type: 'number', min: '0', max: '23', step: '1', value: String(cfg.otHour || 0), title: 'Hour the workweek starts (0-23)' });
    const owSet = () => { S.coach = Object.assign({}, S.coach, { otStart: +ows.value, otHour: Math.min(23, Math.max(0, Math.round(+owh.value) || 0)) }); save(); apply(); };
    ows.addEventListener('change', owSet); owh.addEventListener('change', owSet);
    det.appendChild(h('label', { title: "Square's overtime workweek (Team settings). When it starts on another day than the schedule, the week before or after is taken from the last time you opened it here." }, h('span', null, 'Overtime workweek starts'), h('span', { cls: 'tm-co-ow' }, ows, owh)));
    const sp = h('input', { type: 'checkbox' }); sp.checked = !!cfg.spark;
    sp.addEventListener('change', () => { S.coach = Object.assign({}, S.coach, { spark: sp.checked }); save(); apply(); });
    det.appendChild(h('label', null, h('span', null, 'Coverage sparklines'), sp));
    det.appendChild(h('div', { cls: 'tm-ev-dim' }, f ? 'Forecast: made ' + (f.made || '?') + ', ' + Object.keys(f.dates || {}).length + ' special dates' + (f.splh ? ', $' + f.splh + '/labor h' : '') +
      (f.labor && Object.keys(f.labor.splh_by_weekday_hour).length ? ', hourly sales per labor hour' : '') + (f.labor && f.labor.target_labor_pct ? ', target labor ' + Math.round(f.labor.target_labor_pct) + '%' : '') : 'No forecast loaded. A forecast is a private JSON file you make from your own sales history; it stays in this browser.'));
    const file = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
    file.addEventListener('change', () => {
      const fl = file.files && file.files[0];
      if (!fl) return;
      fl.text().then(txt => {
        const j = cleanForecast(JSON.parse(txt));
        localStorage.setItem(FC_KEY, JSON.stringify(j)); fcCache = null; toast('Forecast loaded'); apply();
      }).catch(err => toast('Forecast not loaded: ' + (err.message || err), true)).finally(() => { file.value = ''; });
    });
    const lb = h('button', { type: 'button' }, f ? 'Replace forecast…' : 'Load forecast…');
    lb.addEventListener('click', () => file.click());
    const row = h('div', { cls: 'tm-presets' }, lb, file);
    if (f) { const cb = h('button', { type: 'button' }, 'Remove'); cb.addEventListener('click', () => { localStorage.removeItem(FC_KEY); fcCache = null; apply(); }); row.appendChild(cb); }
    det.appendChild(row);
    p.appendChild(det);
  }
  // Publish preflight: a heads-up only, Square's own publish flow is never blocked
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.filter-bar [data-walkthrough-publish]');
    if (!b || !coach.M) return;
    const err = coach.issues.filter(i => i.sev === 'err').length, warn = coach.issues.filter(i => i.sev === 'warn').length;
    if (err + warn) toast('Before publishing: ' + err + ' problem' + (err === 1 ? '' : 's') + ', ' + warn + ' warning' + (warn === 1 ? '' : 's'), true, ['Review', () => toggleCoach(true)]);
  }, true);

  // ---- Main ------------------------------------------------------------------------
  let busy = false;
  function apply() {
    if (busy) return;
    busy = true;
    try {
      const html = document.documentElement;
      const table = document.querySelector('.schedule-table');
      const timeline = document.querySelector('.timeline-table__wrapper');
      const on = onPage() && !!(table || timeline);
      html.classList.toggle('tm-sq-on', on);
      applySite();
      html.classList.toggle('tm-week', on && !!table);
      html.classList.toggle('tm-day', on && !table && !!timeline);
      applyTheme();
      applyNav();
      if (!on) { document.getElementById('tm-sq-theme')?.classList.remove('open'); document.getElementById('tm-sq-coach')?.classList.remove('open'); renderCoach(null, null); closePop(); closeCtx(); return; }
      ensureFont();
      setText(styleEl('tm-sq-base'), BASE_CSS + COACH_CSS);
      setText(styleEl('tm-sq-themecss'), THEME_CSS + SHIFT_CSS);
      html.classList.toggle('tm-nocost', !SHOW_COST);
      html.classList.toggle('tm-nav-off', !S.nav);
      html.classList.toggle('tm-read', S.read);
      setText(styleEl('tm-sq-days'), dayCss(table));
      lastTable = table;
      captureColors();
      renderCoach(table, timeline);
      buildBar(table);
      renderEvents(table, timeline);
      snapCols(table);
      fit(table);
      watchLayout();
    } finally { busy = false; }
  }

  // Square's filter bar re-wraps after the sidebar/width changes, which moves the
  // table down after fit() already measured it. Re-fit whenever it resizes.
  let watched = null;
  const ro = new ResizeObserver(() => {
    const t = document.querySelector('.schedule-table');
    if (t && document.documentElement.classList.contains('tm-sq-on')) { snapCols(t); fit(t); }
  });
  function watchLayout() {
    const fb = document.querySelector('.filter-bar');
    if (fb && fb !== watched) { if (watched) ro.unobserve(watched); ro.observe(fb); watched = fb; }
  }

  let timer = null;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(apply, 120); };
  new MutationObserver(muts => {
    // ignore changes inside our own bar and panel
    if (muts.every(m => m.target.closest && m.target.closest('#tm-sq-bar, #tm-sq-theme, .tm-ev, #tm-sq-evpop, #tm-sq-ctx, #tm-sq-toast, #tm-sq-coach, .tm-co-spark, .tm-co-dayspark'))) return;
    schedule();
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('popstate', schedule);
  apply();
})();
