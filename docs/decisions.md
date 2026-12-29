# Decisions, rejected options, open items

## Decisions

- Own plugin, not a fork of `woodfishhhh/better-project-tree`. Same tree behaviour (folder grouping, filter, refresh, collapse and expand, status dots), own right-click menu. The left sidebar toggle button and the toolbar refresh button were dropped at the user's request (2026-11-17); the tree reloads on events and when the panel is looked at, and its marks also every 5 s (2026-12-22, see `agent-status.md`). The user removed better-project-tree from Orca (2026-11-17).
- The menu lives in the right-sidebar HTML panel because the platform has no hook in the left list (see `platform-limits.md`).
- Folder layout: the first folder under `~` is the root (`~/Space`), then every folder down to the project; a project outside `~` hangs off its parent folder. Folders first, then projects, via `Intl.Collator`. A row's own mark: permission > failed > working > unread, as on Orca's card; a result not yet read then shows only as the bold name (user request 2026-12-22, replaces unread > working). Between rows a folded folder sums `unread` over `working`, also as Orca.
- Launch through the `orca` CLI so model, effort, prompt and surface fit in one call.
- Menu fidelity to Orca beats extra features: the flyout has no refresh button and no workspace subtitle, because Orca's has neither. Background refresh keeps lists fresh. One exception, when the flyout covers the menu: no hover-open and a back arrow (see `submenus.md`, 2026-11-17).
- Row states, the project-with-worktrees row, full row rebuilds and error lifetime are in `tree.md`.

## Rejected

- Demo mode in the plugin (the `.orca/demo` flag, dropped 2026-12-25): it existed only so `orca plugin shot` could photograph made-up projects, and that command cannot click in an HTML panel, so menus and drags were out of reach. The headless panel draws the store images now; `src/demo.ts` holds its data.
- Each store screenshot in both themes (dropped 2026-12-25, user decision): with a limit of 6 it left room for only 3 scenes.
- Hook or settings hack to choose model and effort: unnecessary, `orca agent launch` takes them.
- Loading remote favicons (Google) over the network from the panel: it has no network. Orca's ready images (data URIs) work, and browser tab rows use them (`tabs.md`, `faviconUrl`).
- Fast toggle: no CLI flag.
- Projects on other hosts (paired Orca servers, SSH), dropped 2026-12-17 at the user's request after two days in the tree (`2399791`, `dfc1183`): the plugin read servers through `orca repo list` / `orca worktree list --environment <id>` and split `Projects` into host sections with a `Hosts` filter. Dropped because nothing could open a server workspace from the panel:
  - `workspace.open` knows only this runtime's ids; `orca worktree activate --help` says `Folder workspaces cannot be activated from the CLI yet; open them from the Orca sidebar.`
  - `--focus` does not reach the desktop: `orca terminal create --environment <id> --worktree id:… --focus` answered `surface: visible`, but Orca on the Mac stayed on its workspace (checked 2026-12-17, Orca 1.4.311). An agent or terminal started from the menu ran out of sight.
  - Orca's own sidebar already lists server workspaces with the host name. Revisit only if `workspace.list` starts returning server rows or the CLI gains a way to open them here; the code is in git history.
- Hiding projects in the plugin only (`hidden:v1`, 2026-12-04), dropped 2026-12-28 at the user's request for Orca's own flag (`hidden.md`): a project hidden in Orca was missing from the tree, even from `Hidden`. The permission it was meant to save, `workspace:write`, had been in the manifest since 2026-11-17.
  - Projects hidden in the plugin before are not moved to Orca (user decision): they are back in `Projects` until hidden again.
- Cleaning saved settings on tree load, dropped 2026-12-23: favorites, groups, `Hidden`, the manual order and agent texts lost every key missing from Orca's answer, so a project hidden in Orca and shown again, or one empty or partial answer, wiped what the user had arranged.
  - Do not add it back, nor a delay, a count of misses or a "project was deleted" check: no Orca event tells a deleted project from an absent one.
  - Accepted: keys of projects deleted for good stay in storage (under about 100 bytes each; a value may take 256 KiB). No removal by hand or by age.
- `Delete with Descendants…` and `Delete N Workspaces`, removed 2026-12-27 at the user's request, a day after they were added: Orca has no call for deleting several workspaces, so the plugin had to copy Orca's rules (children first, the stop at a refusal, the family read again). Such deletions are done in Orca's own sidebar. `Delete` of one workspace stays.
- Project groups of the plugin's own (`groups:v1`, 2026-12-09), dropped 2026-12-29 at the user's request for Orca's groups (`groups.md`): they existed because Orca's could not be written; its internal calls can (`host-api.md`).
  - Groups made in the plugin before are not moved to Orca (user decision); the old entry is ignored.
  - Nested groups are not supported (user decision, 2026-12-29): they can only be made by an internal Orca method or a folder import. All groups are one flat list; drawing them nested was built and removed the same day.
  - Not synced with Orca: manual order, folding, `Favorites`, `Hidden`.
- Project groups, how they look and are made:
  - Folder icon for groups: initially rejected in favour of Lucide `LayoutGrid`, reversed at the user's request on 2026-12-10 (groups use Lucide `Folder`).
  - Creating a group by dropping a project onto another project: initially rejected, reversed at the user's request on 2026-12-10 (middle band of an ungrouped project row in `Projects`, `Group by: None`, opens the `New group` name field); in `Favorites` too since 2026-12-24 (user request).
  - Showing groups in `Folder` and `Status` modes: rejected; in `Projects`, groups appear only in `Group by: None` so they do not conflict with folder hierarchy or status sections (favorited and hidden groups still apply in every mode).

## Not verified


- Dark theme of the panel: checked live 2026-11-17 for the filter ring, `×`, the menu and the panel colour (see `theme-font.md`). Not checked there: row hover (the pointer did not reach the panel in that session), the unread dot's blue, the back arrow.
- Launching Claude, Codex, OpenCode and Cursor from the menu on the live panel (Pi is verified).
- Which surface Orca treats as default for each agent; the plugin draws chat as primary.

## Project menu (2026-11-17)

- Right-click or `…` on a project (a main checkout, `linked: false`) shows two items, New tab and New workspace. A folder row has no menu.
  - A linked worktree row shows New tab only (user request, 2026-11-17). New tab opens the workspace menu for it (checked live by the user, 2026-11-18).
  - New tab on a project replaces the project menu with the workspace menu of the main checkout (same point). New workspace shows that checkout (`workspace.open`) and then sends Orca's create-worktree shortcut (see `platform-limits.md`).
  - `Edit Details…` (2026-11-18, user request) began as a name field only; since 2026-12-26 it has the comment and the GitHub links too: `edit-details.md`.
- Orca's window starts on the shown project (checked by the user, 2026-11-17), so the `workspace.open` step is how the project is passed in; there is no API for it.
- Accepted: the worker sends the shortcut right after `workspace.open` without waiting for Orca to switch. A race (window on the previous project) was not seen; add a short wait or a poll of the active workspace only if it shows up, e.g. on a cold start. If the shortcut step fails, the switch to the project's workspace stays; the panel shows the error.
