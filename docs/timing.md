# Timing tree updates

Render and tree-building measurements. Moved out of `host-data.md` on 2026-12-16; dates are original.

- Rebuilding every visible row vs reusing unchanged rows at the same position (checked 2026-12-14, Orca 1.4.309 browser, real panel with simulated host replies). One workspace changing status and `activeAt` in `Branch`: 1.64 → 0.16 ms at 30 projects, 14.69 → 0.74 ms at 300. One `agent.status.changed` title change in `Title`: 1.43 → 0.10 ms and 14.64 → 0.33 ms. One expanded folder, letter icons, median of 7 batches, including layout but not paint, debounce or host latency.
  - Check a full render after a selection/menu change too: that fast path edits the element outside `renderRows`. A reused tooltip must not retain the whole old view state, which includes the tree.

- Matching by position missed a common case: folding one project at the top shifted every row below it. Matching snapshots across the section cut a first-folder toggle from ~1.8 to ~0.14 ms at 30 projects and ~17 to ~0.48 ms at 300. Last-folder control at 300: ~0.4 ms both ways. Checked 2026-12-14 in the same browser setup: three open folders with 1, N−2 and 1 projects, alternating fold/unfold, click handler plus layout, median of 7 batches. Compare with a fresh render, including positional IDs and `aria-activedescendant`.

- Synthetic Node 26.14.0 measurements against `7c96a0a` (checked 2026-12-14, medians of 11 batches, same outputs). `applyMonitoring` on 100 projects with 10 active panes: ~35 → 2.4 µs. `assignMarks` on 1,000 icon-less projects with random two-word names: ~17 → 1.5 ms; on 30: ~80 → 31 µs. Repeated initials leave fewer distinct letters to copy in the old version, so numbered names like `project-1` understate that cost. Neither timing includes Orca calls or rendering; `assignMarks` runs on the background refresh.
