// ==UserScript==
// @name         Square Schedule – Focus View
// @namespace    vince.square.schedule
// @version      2.7.1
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
      return m ? { idx: i + 2, day: m[1], date: m[2] } : null;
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
    if (want) {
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
    const sig = [week, order.join(), S.hidden.join(), S.nav, S.fit, S.read, S.events, S.theme, panelOpen].join('|');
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
      const lbl = document.querySelector('[data-test-sq-date-filter-dropdown-trigger]');
      const d = lbl && new Date(lbl.textContent.trim().replace(/^\w+,\s*/, ''));
      if (!d || isNaN(d)) return;
      const btns = [...timeline.querySelectorAll('.timeline-schedule-cell-button--existing')].filter(b => !/--(deleted|availability|time-off)\b/.test(b.className));
      putStrip(timeline.parentElement, dayInfo(data, isoOf(d), shiftSpans(btns)), 'tm-ev-day', timeline);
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
      const col = (headerDays(th.closest('.schedule-table')) || []).find(c => th.textContent.includes(c.date));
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
    if (t.closest('input, textarea, select, [contenteditable], a[href], .dialog--modal, .popover, #tm-sq-theme, #tm-sq-evpop')) return;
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
      if (!on) { document.getElementById('tm-sq-theme')?.classList.remove('open'); closePop(); closeCtx(); return; }
      ensureFont();
      setText(styleEl('tm-sq-base'), BASE_CSS);
      setText(styleEl('tm-sq-themecss'), THEME_CSS + SHIFT_CSS);
      html.classList.toggle('tm-nocost', !SHOW_COST);
      html.classList.toggle('tm-nav-off', !S.nav);
      html.classList.toggle('tm-read', S.read);
      setText(styleEl('tm-sq-days'), dayCss(table));
      lastTable = table;
      captureColors();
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
    if (muts.every(m => m.target.closest && m.target.closest('#tm-sq-bar, #tm-sq-theme, .tm-ev, #tm-sq-evpop, #tm-sq-ctx, #tm-sq-toast'))) return;
    schedule();
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('popstate', schedule);
  apply();
})();
