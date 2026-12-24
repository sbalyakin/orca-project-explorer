# Tabs in the tree: data and refresh

Where the tab rows get their data and when it is read. The calls that open, rename and close a tab are in `tab-calls.md`; the rows in `tab-rows.md`, their icons and marks in `tab-marks.md`; the switch in `display-options.md`. Facts checked on live Orca 1.4.317, 2026-12-22, unless marked.

## The link to Orca

- `session.tabs.*` is internal and undocumented: an Orca update can break it. Then the tree stays, without tabs, and one message says why.
- The worker loads the client the CLI uses, `<resources>/app.asar.unpacked/out/cli/runtime/client.js` (`src/orca-link.ts`). `new RuntimeClient(undefined, timeoutMs, null, null)`: the two explicit `null`s keep it on the local runtime, `undefined` lets environment and pairing variables redirect it.
  - `<resources>` is `ORCA_APP_RESOURCES_PATH`, else `process.resourcesPath`. Orca can run the plugin host in `Resources/runtime/bun-aot/orca-runtime` (Bun) instead of Electron, and there only the variable is set (seen live 2026-12-22, 1.4.317 local build `beabd15f621`). Without it the panel said `Could not read tabs: The argument 'filename' must be a file URL object…`.
- `call(method, params)` answers `{id, ok, result, _meta}`; a refused call rejects. About 5 ms, no process started.

## `session.tabs.listAll`

`{}` gives `result.snapshots[]` of `{worktree, activeTabId, tabGroups[].tabOrder, tabs[]}`.

- `worktree` is `<repo id>::<path>`, plus `::workspace:<uuid>` for a folder workspace. The tree's ids differ, so both sides are matched by `agentKey` (real path plus suffix), as agent texts are. A `folder:<uuid>` value also occurs (a workspace of no project) and is dropped.
- `forked: true` on a chat forked from another; absent on the rest. The source chat is not named there.
- Tab types: `agent-session` (chat), `terminal` and `browser` seen live; `file` and `markdown` only read in the bundle.
- `tabOrder` holds a chat's or browser's `id`, but a terminal's `parentTabId`. A snapshot can come without `tabGroups`; then the order of `tabs` is used.
- A split terminal is one entry per pane (`parentTabId`, `leafId`); `parentLayout.activeLeafId` names the pane that stands for the row.
- `activeTabId` of a terminal is `<parentTabId>::<leafId>`, but its pane key in events and `orca agent list` is `<parentTabId>:<leafId>`, one colon.
- `terminal` (the CLI handle) is missing until Orca has started the terminal.
- `faviconUrl` of a `browser` entry is the source of the row's favicon. The worker passes on only `data:image/…`; for anything else, or if an Orca update drops the field, the row shows the globe.
  - Seen live (2026-12-22, Orca 1.4.317): a PNG data URI on a Google tab, the only browser tab open.
  - Only read in Orca's code, not seen live: an `https:` favicon is first the address itself, until Orca has fetched it and put a small PNG data URI in its place; the next tab read picks that up. The value has at most 2048 characters, else it is `null`. A page without an icon gives `null` or Chromium's `data:,`.
  - `localhost` and other loopback pages normally keep the globe: Orca withholds their favicon addresses in this call (only read in the code), though its own tab bar shows the icon.
  - No loading spinner: with a read every 3 s it would show late or turn after the page has loaded. No backing plate, as in Orca, so a dark favicon can be hard to see on a dark theme.

## State, time and last reply

| Tab | State and time | Last reply |
|---|---|---|
| Chat | `chatStatus` of its tab entry; absent before the first turn | `orca agent list`, by `orcaSessionId` |
| Terminal agent | `orca agent list`, by `paneKey` | the same row |

- `chatStatus.updatedAt` moves for idle chats too (nearly all at once after an Orca restart), so a finished chat is dated by `mainAgent.stateStartedAt`.
- Unread dot (2026-12-22, Orca 1.4.317): the tab list has no such field. `agentActivity.marks` `{}` (internal, 4 ms) gives `marks.acknowledgedAgentsByPaneKey`, the time each pane was last looked at.
  - A turn is unread when `mainAgent` is `done` and its `stateStartedAt` is later than that time; no time means never seen. A chat's pane key is in its snapshot's `agentSenderAssociations.associations`.
  - The combined `state` must not decide: with background work still running it stays `working`, yet Orca already shows the title bold (seen live 2026-12-22). The mark is then the work's, not the dot (`decisions.md`).
  - A refused call only drops the dots; the tabs stay.
  - The workspace's dot is a separate flag (`isUnread`), so the two can differ: `Mark Unread` on a workspace marks no tab.
  - Not covered: a working agent marked unread by hand (`manuallyUnreadTurnsByPaneKey`).
  - A terminal's `agentStatus` was only read in the bundle, not seen live.
- Monitoring: a chat's `chatStatus.workingMode` is `monitoring` while only its background work runs (seen live 2026-12-22). `recordChats` puts it into the same pane map the agent events fill, so the workspace's mark is right after a panel reload too, while `Tabs` is on.
  - Orca sends no event when a chat closes, so each list that was read drops the chats it lacks, also one only events told of; `Tabs` going off drops every chat. After `hide`, a chat still working is unknown until its next event, and one closed after such an event stays in the map until `Tabs` is on again.
  - A chat is told by its pane key, `structured-agent-session-<session id>:<uuid>` (all 29 open chats, live and in the bundle, checked 2026-12-22). If Orca renames the prefix, closed chats hold their workspace at `working` again.
  - A failed read drops no chat: it says nothing about which are open.
  - A list read before a turn failed still says `working`; it does not clear the failed mark, since its `activeAt` is not later than the event's `receivedAt` (Orca fills `chatStatus.updatedAt` from the same field; read in the bundle 2026-12-22, not seen on a live failure).
- Failed marks, and a terminal's monitoring mark, come only from agent events (`agent-status.md`).
- What runs in a terminal (`running`): `terminal.inspectProcess` for every started pane at each tab read (`tab-calls.md`), so the mark is up to 3 s late. A check over 1 s is dropped for that read, so a stuck terminal cannot hold up the list.
- The agent list is read by `agents.text`, at its own pace. The tab poll must never start the CLI.

## Refresh

- No plugin event covers tabs: `workspace.changed` also fires for terminals opened, closed or renamed, but only in the focused workspace (`.orca/types`, 2026-12-22), and `session.tabs.subscribeAll` is refused on the local socket (`tab-calls.md`). So the panel polls: every 3 s (`TABS_POLL_MS`) while the switch is on and the panel is visible, plus with every tree reload.
- The poll keeps the worker awake: Orca stops one idle for 5 minutes. Accepted, since a sleeping worker takes seconds to answer.
- One read at a time; a request during a read runs after it, so a tab just closed does not come back from the older answer for long.
- A pressed tab is drawn as active at once, before Orca answers (user request 2026-12-23). Lists that arrive within 2 s after the open (`OPENED_HOLD_MS`), or whose read began before it, do not take the mark back, since they can still name the previous tab; so a tab switched in Orca itself within those 2 s shows at the next poll.
- A failed read is told once, until a read succeeds. `rate_limited` is Orca throttling the panel, not a broken list: the rows stay and nothing is said.
- In demo mode `tabs.load` answers `{}`, so a screenshot cannot leak real titles.
- These read rules are `tabReader` in `tab-rows.ts`, with node tests; `main.ts` only wires it to the panel.
- Not checked on the live panel: the poll, the look of the rows and their favicons, their menus.
