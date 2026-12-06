# Square Schedule – Focus View

A Tampermonkey userscript for the **Square Dashboard → Staff → Scheduling** page (Week and Day views). It changes how the page looks in your own browser. It saves to Square only when you click a change item in its right-click menu (or press Ctrl+Z/Ctrl+Y), and then only by pressing Square's own buttons in Square's shift sheet. It never publishes.

## Install
1. Install [Tampermonkey](https://www.tampermonkey.net/) in Chrome. On newer Chrome versions, also turn on **Allow User Scripts** in Tampermonkey's extension details page.
2. Open the [script file](https://raw.githubusercontent.com/BaIanced/square-schedule-focus/main/square-schedule-focus.user.js). Tampermonkey shows an install page; click **Install**.
3. Updates install automatically when the version number goes up.

## What it does
A button bar at the bottom right of the schedule:
- **Day buttons** (Week view): hide any days, e.g. show only Mon–Wed. **All** brings every day back.
- **Menu**: show or hide Square's sidebar.
- **Fit** (Week view): shrinks rows so every team member fits on screen.
- **Events**: under each date (or above the Day timeline), a strip with that day's main events, weather and staffing coverage from the public [Warehouse Event Board](https://baianced.github.io/warehouse-event-board/). Coverage compares the board's needed headcount with the shifts on the page in 15-minute steps, e.g. "Short 2 · 7:30–9:30p" or "✓ covered". Click a strip for every event, the staffing blocks and the hours needed vs scheduled.
- **Read**: Atkinson Hyperlegible font, extra letter spacing, row stripes and a highlight on the row under your mouse.
- **Colors**: themes (Square, Dark, Dim, Midnight, Warm, Contrast, Custom), color pickers (page, cells, text, lines, accent, shifts, Publish button, filter controls, today highlight, warning icons, unpublished outline, time off), shift style (Fill, Outline or Mix with a fill-opacity slider), and an option to use one color for all shifts instead of Square's job colors.

**Right-click menu** (on the schedule; right-click again for the browser's own menu, Esc closes it):
- On a shift: Edit, Copy shift, Copy times as text, Duplicate to next day, Delete shift.
- On an empty cell: Paste shift, Add shift here.
- On a date header: Hide this day, Only this day, Show all days, Day details.
- Anywhere: Undo / Redo (also **Ctrl+Z**, **Ctrl+Y** or Ctrl+Shift+Z), and the Events, Fit, Read and Colors switches.

Square has no undo, so the script keeps a history in the tab of changes made from the menu and of shifts you add, edit or delete in Square's own sheet in Week view. Undo of a delete restores the shift (published) or adds it again (unpublished). Paste, duplicate and undo fill in Square's Add/Edit shift sheet and press Save; if a value doesn't take, the script closes the sheet with **Discard** and says why. Publish stays a manual click. Overnight shifts can't be pasted or re-added yet.

It also:
- highlights **unpublished shifts** with a solid border and tint (amber by default; the color is "Unpublished highlight" in Custom, and a checkbox turns it off);
- colors **time off** (Square shows it as a near-white bar) with a violet tint and edge, also with the Square theme ("Time off" in Custom);
- shows shift **times first and bold**, with the job name smaller after them;
- hides labor cost (set `SHOW_COST = true` at the top of the script to show it);
- on dark themes, darkens Square's sidebar, pop-ups and the add/edit shift sheet, and highlights today's column in Week view;
- keeps grid lines evenly sharp at any display scaling or browser zoom;
- hides the grid of "+" icons on empty slots; only the slot under your mouse shows one;
- fixes Square's shift editor time box, where typing a time like 5:30 can drop digits.

Settings are saved in your browser (localStorage), per computer.

## Coach (experimental branch)
**Coach** in the bar checks the schedule on the page and opens a panel. The number on the button counts problems and warnings. Everything is computed in the browser from the shifts on screen; nothing is sent anywhere.
- **Checks**: weekly overtime (over 40 h, warning from 36 h), long shifts (over 10 h), short shifts (under 3 h), less than 10 h rest between shifts, overlapping shifts, split shifts, shifts on time off or outside availability, more than 6 days in a row, unassigned open shifts and unpublished changes. Unpublished shifts count; staged deletions don't. Thresholds are under **Rules and forecast** in the panel.
- **Overtime workweek**: by default the overtime week is the week the schedule shows. If Square's workweek (Team settings) starts on another day or hour, set it under Rules. The other part of that workweek comes from the last time you opened the week before or after in this browser; until then the panel says so.
- **Badges**: a dot on each shift with an issue (red problem, amber warning, blue note; hover for the reason), and each person's hours turn amber or red near or over overtime. Click an issue in the panel to jump to the shift.
- **Coverage sparklines**: under each date, people on the floor by 15 minutes, with the needed headcount as a dashed line and short windows in red. Shifts past midnight count on the next morning. The need comes from your forecast pack if one is loaded, else from the Events board's staffing blocks.
- **Gap filler**: under each "short" issue, up to three people who are free, available (or availability unknown, marked "?"), not on time off, stay under overtime and keep their rest. Their button adds the shift through Square's own Add-shift sheet, the same as the right-click menu (Ctrl+Z undoes it).
- **Week over week**: total and per-day scheduled hours vs the week before, as you last saw it in this browser (Square's page doesn't hold the other week, and the script makes no extra requests to Square). Open the week before once to fill it in. In Day view: the same day last week. Compare weeks with the same team/job filter.
- **Day view**: a coverage sparkline above the timeline (hours, peak, short windows, problem count; click it for the panel), the same dots on shifts, and the same checks for that day. Overtime, rest and days in a row there use the week as you last saw it in Week view. The gap filler is Week view only.
- **Publish heads-up**: clicking Publish with open problems shows a toast with a link to the panel. Publishing itself is never blocked or changed.

### Forecast pack
An optional JSON file with expected sales by hour, which you make yourself from your own sales history (for example with a private script). Load it with **Rules and forecast → Load forecast…**. Needed headcount per hour = sales that hour ÷ sales per labor hour, at least 1 when there are any sales.

```json
{
  "v": 1,
  "made": "2026-12-05",
  "splh": 90,
  "weekday": { "sun": [24 numbers], "mon": [...], "tue": [...], "wed": [...], "thu": [...], "fri": [...], "sat": [...] },
  "dates": { "2026-12-31": { "sales": [24 numbers], "note": "New Year's Eve", "lift": 0.35, "why": "Thursday NYE ran +35% the last 3 years" } },
  "days": { "2027-01-01": { "why": "closed early last year" } },
  "labor": { "splh_by_weekday_hour": { "sun": [24 numbers], "...": [], "sat": [24 numbers] }, "target_labor_pct": 25 }
}
```
- `weekday`: expected sales for each hour (0 = midnight to 1 am) of a normal day. Days left out get no forecast. Values must be numbers ≥ 0; a file with a bad weekday list is refused and the loaded pack stays.
- `dates` (optional): special dates (`YYYY-MM-DD`). `sales` replaces the weekday curve for that date (a bad list falls back to the weekday curve), `note` is shown in the panel, `lift` is the change vs a normal same weekday (0.35 = +35%), `why` is a longer explanation shown under the note in the Coach panel and in Day details. `days` (optional) is the same per-date block, e.g. for a `why` only.
- `splh` (optional): sales per labor hour. The panel's own setting overrides it. Without either, the forecast only shows totals.
- `labor` (optional): `splh_by_weekday_hour` gives sales per labor hour for each weekday and hour (used instead of `splh` where it is above 0; the panel's own setting still wins). `target_labor_pct` (25 or 0.25) shows labor as a % of forecast sales against the target, and about how many hours the target allows. The % uses Square's own labor cost on the page; the dollar amounts stay hidden. Bad parts of `labor` are ignored, and packs without it work as before.

**Privacy**: the file is read in the browser and kept in this browser's localStorage (`sqFocusForecast`). It is never uploaded, and the script contains no sales data. **Remove** deletes it. The Coach also keeps the last 16 weeks it has seen (hours per day, and each person's shift times under a hash of their name, no names) in localStorage (`sqFocusWeeks`) for week-over-week and the overtime-workweek and cross-week checks.

The only network request the script makes is a read of the board's public `events.json` (`BOARD_URL` at the top of the script), at most once an hour, cached in localStorage. Nothing from Square leaves the browser: coverage is counted in the page. The script declares `@connect baianced.github.io` for this, so Tampermonkey may ask you to confirm the update.

## Testing without touching Square
`test_snapshot.py` loads a saved copy of the schedule page in headless Chrome, runs the script with given settings, and prints what changed. It needs Python, `pip install playwright`, and Chrome. Snapshots contain real staff data, so they live **outside** this repo (default `../private/square-snapshots`, or set `SQ_SNAPSHOT_DIR`).

```
python test_snapshot.py week "{\"theme\":\"warm\",\"shape\":\"mix\",\"fillPct\":25}" --shot test.png
python test_snapshot.py week "{}" --board events.json   # stub the event board with a local file
python test_snapshot.py week "{}" --js "($(cat test_menu_mock.js))()"   # right-click menu against a mock shift sheet (bash)
python test_snapshot.py week "{}" --js "($(cat test_coach_mock.js))()"   # Coach checks on synthetic shifts (bash)
python test_snapshot.py day "{}" --js "($(cat test_coach_day_mock.js))()"   # Day-view Coach (bash)
```

## Notes
- Built against Square's page as of November 2026. If Square redesigns the page, parts of the script stop applying; the page itself keeps working.
- Not affiliated with Square or Block, Inc.
