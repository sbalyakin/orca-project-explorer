# Agent status

Where a workspace's status mark comes from. Facts keep their original dates. A chat's or terminal's own state in the tab list: `tabs.md`.

- `workspace.list` `status.state` is `working | permission | done | active | inactive`. Orca's sidebar also has `monitoring` (a yellow `Activity` glyph: the main agent finished its turn, a timer or background task still runs); the plugin API folds it into `working` (checked 2026-11-18, `orca agent list` does too).
- No plugin event was found for an already open workspace being marked read (seen 2026-12-22, Orca 1.4.317): the panel kept the blue dot while `orca worktree list --json` gave `isUnread: false`. So a visible panel re-reads the marks every 5 s (`STATUS_POLL_MS`), with `Tabs` on or off.
  - It asks `tree.status`, not `tree.load`, because each `tree.load` starts `orca project list` for the icons. It also skips the agent texts, live panes and sidebar looks.
  - A failed timed read is silent; the next tick asks again. The rules are `treeReader` in `tree-reader.ts`. Not checked on the live panel.
  - It keeps the worker awake while the panel is visible.
- Only `agent.status.changed` leaks the difference: combined `state: working` while `mainAgent.state` is `done` (checked live 2026-11-18, agent waiting on a timer). `panel/monitoring.ts` keeps one entry per `paneKey` and marks a `working` workspace `monitoring` when every pane it has heard from only waits.
  - The map lives in the panel, so after a panel reload a waiting agent shows the spinner until its next event; with `Tabs` on, a chat's comes from the tab list (`tabs.md`).
  - `prunePanes` drops a pane only for a workspace seen in the previous tree and gone from this one, so an event that beats `tree.load` is kept.
  - Known and accepted (2026-11-18): a workspace that appears and vanishes between two loads leaves one pane entry until the panel closes; it never shows, since `applyMonitoring` reads only workspaces in the tree.
- Orca's red `Failed` card badge (`sidebar.cardSlot.failed`, tooltip `Last turn failed`, Lucide `CircleX` in `text-destructive`; read from Orca 1.4.311's `app.asar`, 2026-12-16). Not checked on a live failure or pane close.
  - Meaning: the main agent's turn ended with `mainAgent.outcome` `failure` or `interruption`; `cancellation` and `superseded` do not count, and a permission/blocked/waiting state outranks it.
  - Source: `workspace.list` and `orca agent list` drop `outcome`, so the workspace only shows `unread`; only the `agent.status.changed` schema carries `mainAgent.outcome`. `panel/monitoring.ts` keeps the failed pane until its next event.
  - Prune: Orca drops a pane's status when the pane closes or its workspace sleeps, with no plugin event. So while a failed mark is shown, the panel asks `agents.panes` (`orca agent list --json` `paneKey`s, built from live panes in `getWorktreePs`) after a `reload`, at most once per `TITLES_MIN_MS`, and drops failed panes not listed. The tree is applied first and never waits for the CLI (0.16-0.24 s, up to the 15 s timeout).
  - Accepted limitation: a panel opened or reloaded after the failure still shows `unread`, since the outcome comes only with the event.
  - Unverified (a): after a failed turn the user quits the agent CLI but keeps the pane. Orca 1.4.311 drops that pane from `orca agent list`, so the panel clears the mark; whether Orca's card keeps `Failed` is unknown. Accepted, no code for it (2026-12-16).
  - Unverified (b): a slept workspace's pane may stay in `orca agent list` through its sleep record, so the mark may stay while Orca's card shows none. Accepted, no code for it (2026-12-16).
- Glyphs and colours copy Orca (except that the ring turns in 15 steps a second, see `timing.md`): working = spinning ring (`AgentWorkingSpinner`; since 1.4.300 a 25% track with a solid top arc in `--agent-working-text`: amber-700 `#b75000`, yellow-400 `#fac800` in dark, read from the bundle 2026-12-09), monitoring = `Activity` (same `--agent-working-text` as the spinner since 1.4.300), permission = `MessageCircleQuestion`; orange-600/500 is `--agent-question`; all these colours are hardcoded in `style.ts` because plugins do not get them.
- A workspace's board status (`workspaceStatus`: `todo`, `in-progress`, `in-review`, `completed`) exists only in the CLI, not in the plugin API. The user chose to show agent status only (2026-11-18).
