# Square Schedule – Focus View

A Tampermonkey userscript for the **Square Dashboard → Staff → Scheduling** page (Week and Day views). It changes only how the page looks in your own browser and never saves anything to Square by itself.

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

The only network request the script makes is a read of the board's public `events.json` (`BOARD_URL` at the top of the script), at most once an hour, cached in localStorage. Nothing from Square leaves the browser: coverage is counted in the page. The script declares `@connect baianced.github.io` for this, so Tampermonkey may ask you to confirm the update.

## Testing without touching Square
`test_snapshot.py` loads a saved copy of the schedule page in headless Chrome, runs the script with given settings, and prints what changed. It needs Python, `pip install playwright`, and Chrome. Snapshots contain real staff data, so they live **outside** this repo (default `../private/square-snapshots`, or set `SQ_SNAPSHOT_DIR`).

```
python test_snapshot.py week "{\"theme\":\"warm\",\"shape\":\"mix\",\"fillPct\":25}" --shot test.png
python test_snapshot.py week "{}" --board events.json   # stub the event board with a local file
```

## Notes
- Built against Square's page as of November 2026. If Square redesigns the page, parts of the script stop applying; the page itself keeps working.
- Not affiliated with Square or Block, Inc.
