# Timing tree updates

Render, tree-building and list-reading measurements. Dates are original.

- `orca agent list` and `orca project list` make one runtime call each, `agent.list` and `project.list` with `{}`, and print its answer. The worker makes that call itself (`readList` in `src/orca-link.ts`); nearly all of the CLI's time was starting its process. Medians of 21 reads through the plugin's own code (checked 2026-12-25, live Orca, 23 agents, 22 projects, a 648 KB project list, equal answers): agents 65.6 → 1.3 ms, project looks 71.3 → 3.9 ms.
  - The CLI stays as the fallback for a refused call or another shape of answer, so an Orca update that renames the method costs speed, not data.
  - `orca agent installed` (about 105 ms) still starts the CLI: it filters and names the agents itself, and is read only on a look at the panel.

- Full-size project images in every `tree.load` and `tree.status` answer are left as they are (measured 2026-12-25, live panel, 21 alternating reads, median round trip): 10.2 ms with them (499 KB), 6.2 ms without (10 KB), and `shrinkImages` takes 0.1 ms from its cache. That is about 4 ms per 5 s poll, in the background; sending each image once under an id was rejected, since the panel and a restarted worker would have to agree on which images are known.
- Rebuilding every visible row vs reusing unchanged rows at the same position (checked 2026-12-14, Orca 1.4.309 browser, real panel with simulated host replies). One workspace changing status and `activeAt` in `Branch`: 1.64 → 0.16 ms at 30 projects, 14.69 → 0.74 ms at 300. One `agent.status.changed` title change in `Title`: 1.43 → 0.10 ms and 14.64 → 0.33 ms. One expanded folder, letter icons, median of 7 batches, including layout but not paint, debounce or host latency.
  - Check a full render after a selection/menu change too: that fast path edits the element outside `renderRows`. A reused tooltip must not retain the whole old view state, which includes the tree.

- Matching by position missed a common case: folding one project at the top shifted every row below it. Matching snapshots across the section cut a first-folder toggle from ~1.8 to ~0.14 ms at 30 projects and ~17 to ~0.48 ms at 300. Last-folder control at 300: ~0.4 ms both ways. Checked 2026-12-14 in the same browser setup: three open folders with 1, N−2 and 1 projects, alternating fold/unfold, click handler plus layout, median of 7 batches. Compare with a fresh render, including positional IDs and `aria-activedescendant`.

- Synthetic Node 26.14.0 measurements against `7c96a0a` (checked 2026-12-14, medians of 11 batches, same outputs). `applyMonitoring` on 100 projects with 10 active panes: ~35 → 2.4 µs. `assignMarks` on 1,000 icon-less projects with random two-word names: ~17 → 1.5 ms; on 30: ~80 → 31 µs. Repeated initials leave fewer distinct letters to copy in the old version, so numbered names like `project-1` understate that cost. Neither timing includes Orca calls or rendering; `assignMarks` runs on the background refresh.

- The name wave is a mask the compositor moves, in 15 steps a second together with the spinner (user's choice 2026-12-23). It replaced a gradient painted through the text (`background-clip: text`), which repaints on every update; the table's `linear` and `steps` rows are that gradient. CPU instructions of all browser processes, with `linear` at 60 Hz as 100% (checked 2026-12-23, `chrome-headless-shell` with Metal on an M4 Max, real panel CSS on a stand-in page, two passes within 3%, a 72px wave in 1.6 s; not measured in Orca or at 120 Hz):

  | Variant | 3 rows | 10 rows | 30 rows |
  |---|---|---|---|
  | `linear` | 100% | 100% | 100% |
  | `steps(48)`, 30 a second | 64% | 59% | 55% |
  | `steps(24)`, 15 a second | 43% | 38% | 33% |
  | Moving mask on the compositor, 60 / 30 / 15 a second | 66 / 51 / 46% | 75 / 53 / 49% | 83 / 58 / 51% |
  | Spinner only | 13% | 8% | 6% |

  - In this table the spinner turns smoothly, and then the mask gains nothing at the same rate. WebGL was rejected unmeasured: it needs its own text drawing and a script call per frame.
  - Compare instructions (`proc_pid_rusage`), not CPU time: the same variant gave 13% and 38% of a core in two passes.
  - Turning the spinner in 15 steps a second too saves only 14-17% of wave plus spinner (3-10 rows, about 0.01 W of CPU, checked 2026-12-23) while the text is repainted; the ring then jumps 22° at a time.
  - With the spinner also at 15 steps a second, on the same ticks, the mask wins, so both stay on one clock: 100 / 270 / 790 M instructions a second at 3 / 10 / 30 rows, against 217 / 480 / 1220 for the painted wave with a smooth spinner, 180 / 410 / 1045 for that wave with a stepped one, and 227 / 645 / 1845 for the mask with a smooth spinner, 2.3 times more (checked 2026-12-23, 96px wave, same setup; the glint since 2026-12-25, whose period follows the name's width, keeps the 15 steps a second but is not measured). Any smooth animation in the same page takes the gain away; whether Orca's own spinners outside the panel do so is not checked.

- Lighting a workspace's group from CSS made hover quadratic: selectors like `.row:has(~ .row.tab:hover):not(:has(~ .row:not(.tab) ~ .row.tab:hover))` are checked for every row against all rows after it, at every pointer move and row change. Do not bring `:has(~ …)` back over sibling rows; `:has(+ …)` costs nothing noticeable. The class `lit` set by `lightGroups` replaced them.
  - Style, layout and script per pointer move, before → after (checked 2026-12-25, headless Chromium, `Group by: None`, all tabs open): 0.91 → 0.32 ms at 88 rows, 3.5 → 0.5 ms at 300, 11.6 → 0.7 ms at 600. Folding one workspace's tabs, with layout: 0.8 → 0.6, 3.9 → 1.6 and 12.9 → 3.0 ms.

- Pinning the spinner and wave animations by calling `getAnimations()` in every `animationstart` was quadratic: each call walks all animations of the page, and every label has one (`cut-text`). `pinAnimations` in `main.ts` makes one pass per frame instead.
  - `Collapse all` / `Expand all` at 499 rows with 10 working chats: `getAnimations` 174 → 3.5 ms of CPU per click, all main-thread work 165 → 43 ms in a separate run. At 40 rows with one working chat nothing changes (5.8 and 5.6 ms). Checked 2026-12-25, headless Chromium, live data multiplied by 10.
- A host event waited for 300 ms of quiet before the tree was read, and each further event restarted the wait: events every 200 ms gave 0 event reloads in 4 s, leaving only the timed polls. `reloadPace` reads at once when the last such read is 1 s old, and still reads 300 ms after the last event, since Orca may send an event before its lists change. A hidden panel makes only that last read, to save CPU.
  - Event to redrawn row: 304 → under 1 ms with stand-in instant answers; a real read adds its own time, about 10 ms (checked 2026-12-25, headless Chromium). Live 2026-12-25, one chat's whole turn: `tabs.load` asked at the event already had its new state (`working`, then `done`), and it and `tree.load` together answered in 10-25 ms. The workspace mark (`tree.load`) was not seen changing, another chat kept it at `working`; if it is late, the mark still changes with the read 300 ms after the last event.
  - An early tree read is skipped while another tree read runs (`treeReader`): replacing it dropped its answer, so with 1.2 s reads and events every 200 ms nothing was drawn in 12 s (2 draws before `reloadPace`). The read after the quiet time still replaces a running one.
  - The early read takes the tree and tabs only. `agents.text` and `agents.panes` wait for the read after the quiet time: they are read at most once per `TITLES_MIN_MS`, so asking early, before Orca's lists change, would leave titles and replies old for 3 s.
