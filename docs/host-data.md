# The data the tree is built from

What `workspace.list`, `project.list`, `orca project list` and agent events give, and the quirks in them. Moved out of `platform.md` on 2026-11-19; dates are original. The methods themselves and their capabilities: `host-api.md`.

## Host data

- `project.list` plus `workspace.list({ includeStatus: true })` are the only data sources; no CLI for the tree.
- `project.list` drops the icon and colour. They come from `orca project list --json` (`repoIcon`, `badgeColor`), matched by `sourceRepoIds` (the host `projectId` is a repo uuid; the CLI row id is `repo:<uuid>` or `git:...`). Code: `src/appearance.ts` (checked 2026-11-17).
  - The command takes about 1 s (more with favicon fetches), so `createLooksCache` never waits: every `tree.load` answers from memory and refreshes behind.
  - A worker just started answers `looksPending: true` with no looks; the panel keeps the icons it shows (`keepLooks`) and does not cache that tree.
  - When a refresh brings different looks the worker posts `tree.changed` and the panel reloads, so a new project's icon shows within a second (2026-11-17).
- `repoIcon` types: `lucide` (one of 20 names from Orca's `repo-icon.tsx`, shapes in the generated `src/panel/lucide-data.ts`), `emoji`, `letters` (1–2 character monogram added in Orca 1.4.279, checked 2026-11-27), `image` with `source` `upload` or `file` (data URI, works), `favicon` or `github` (https URL). The panel blocks them (`blocked img-src ... plugin frames have no network`), but the worker has network: `inlineRemoteIcons` fetches them and sends data URIs (checked 2026-11-17). If the fetch fails, or the panel cannot load the image, the row shows the default `Box` in the badge colour. An unknown lucide name still gives `Folder`, as in Orca. Lucide, emoji and default icons sit in a 16 px rounded-square tinted badge matching Orca 1.4.279's `RepoBadgeLabel` (16% badge colour or 8% `--orca-foreground` for `#737373`, 0.5 px inset ring at 25%, 14 px inner icon; checked 2026-11-27).
- No icon (2026-12-10, Orca 1.4.304): the CLI row has no `repoIcon`; Orca generates 1-2 letters from `displayName` (`hacks` -> `HA`) and so does the worker (`src/repo-mark.ts`, ports of `repo-icon-*.js` `F`/`N`/`P`/`C` and `RepoMark-*.js` `h`/`_`). The old `Box` for icon-less projects is dropped: Orca no longer draws a folder there.
  - Uniqueness and colour span all CLI rows, sorted by `addedAt` then `id`. The CLI rows have no `addedAt`, so `createdAt` stands in; if they differ, generated letters or palette colours can differ from Orca's sidebar.
  - User letters are reserved first (uppercased); each icon-less row takes the first candidate not yet taken.
  - Colour: rows are grouped by icon (all letters together, lucide by name; emoji and image keep their own colour or `#737373`). In a group a row whose colour is `#737373`, missing or invalid gets the next of `#ef4444,#f97316,#eab308,#22c55e,#14b8a6,#8b5cf6,#ec4899` round-robin, minus colours other members chose. So a default-coloured lucide project shows a palette colour too.
  - Letters badge: Orca's `mj` (`store-*.js`, `src/panel/mark.ts`): 20% tint background, same-hue text darkened (light) or lightened (dark) to contrast 6, picked by the `dark` class on `<html>`; rounded 22%, semibold, font size `H(text)` x 16 px.
- `workspace.list` ids match `workspace.readContext.workspaceId`: `identity:wt2:local:<uuid>` for worktrees, `<uuid>::<path>` for folders. Host `projectId` is the repository uuid (the CLI reports a shared `git:...` identity instead).
- A project's main checkout is the workspace whose `path` equals the project path. Linked worktrees nest under it. A project with worktrees besides the main checkout is drawn as a folding row (`isProjectFolder`, `types.ts`): it keeps the main checkout's `workspaceId` for menus and the project picker, but shows no status or text and opens nothing; its first child is the main checkout again (`primary`, key `ws:<id>:primary`, home icon, label = project name, branch as text). Any code that looks a workspace up by id or opens one must test `isOpenable(node)` (`types.ts`), which skips the folding row; without it the lookup finds the folding row before the primary.
- Event ids from `workspace.changed` equal the ids in `workspace.list`.

## Timing tree updates

- Rebuilding every visible row vs reusing unchanged rows at the same position (checked 2026-12-14, Orca 1.4.309 browser, real panel with simulated host replies). One workspace changing status and `activeAt` in `Branch`: 1.64 → 0.16 ms at 30 projects, 14.69 → 0.74 ms at 300. One `agent.status.changed` title change in `Title`: 1.43 → 0.10 ms and 14.64 → 0.33 ms. One expanded folder, letter icons, median of 7 batches, including layout but not paint, debounce or host latency.
  - Check a full render after a selection/menu change too: that fast path edits the element outside `renderRows`. A reused tooltip must not retain the whole old view state, which includes the tree.

- Synthetic Node 26.14.0 measurements against `7c96a0a` (checked 2026-12-14, medians of 11 batches, same outputs). `applyMonitoring` on 100 projects with 10 active panes: ~35 → 2.4 µs. `assignMarks` on 1,000 icon-less projects with random two-word names: ~17 → 1.5 ms; on 30: ~80 → 31 µs. Repeated initials leave fewer distinct letters to copy in the old version, so numbered names like `project-1` understate that cost. Neither timing includes Orca calls or rendering; `assignMarks` runs on the background refresh.

## Agent status

- `workspace.list` `status.state` is `working | permission | done | active | inactive`. Orca's sidebar also has `monitoring` (a yellow `Activity` glyph: the main agent finished its turn, a timer or background task still runs); the plugin API folds it into `working` (checked 2026-11-18, `orca agent list` does too).
- Only `agent.status.changed` leaks the difference: combined `state: working` while `mainAgent.state` is `done` (checked live 2026-11-18, agent waiting on a timer). `panel/monitoring.ts` keeps one entry per `paneKey` and marks a `working` workspace `monitoring` when every pane it has heard from only waits.
  - The map lives in the panel, so after a panel reload a waiting agent shows the spinner until its next event.
  - `prunePanes` drops a pane only for a workspace seen in the previous tree and gone from this one, so an event that beats `tree.load` is kept.
  - Known and accepted (2026-11-18): a workspace that appears and vanishes between two loads leaves one pane entry until the panel closes; it never shows, since `applyMonitoring` reads only workspaces in the tree.
- Glyphs and colours copy Orca: working = spinning ring (`AgentWorkingSpinner`; since 1.4.300 a 25% track with a solid top arc in `--agent-working-text`: amber-700 `#b75000`, yellow-400 `#fac800` in dark, read from the bundle 2026-12-09), monitoring = `Activity` (same `--agent-working-text` as the spinner since 1.4.300), permission = `MessageCircleQuestion`; orange-600/500 is `--agent-question`; all these colours are hardcoded in `style.ts` because plugins do not get them.
- A workspace's board status (`workspaceStatus`: `todo`, `in-progress`, `in-review`, `completed`) exists only in the CLI, not in the plugin API. The user chose to show agent status only (2026-11-18).
