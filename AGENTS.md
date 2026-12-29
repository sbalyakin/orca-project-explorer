# Project Tree (Orca plugin)

Orca plugin `local.project-explorer`: a project tree in the right sidebar with a right-click menu that opens a workspace, a terminal, or an agent. Usage is in `README.md`. What the code does not show lives in `docs/`.

## Read first

Before a task, read the `docs/` files its trigger names, then open code. Read `platform.md` before touching the manifest, the worker or module names, and `dev-env.md` before the dev loop.

| File | Read when |
|---|---|
| `docs/host-api.md` | Asked "can the plugin do X?"; adding an action that changes a workspace or a project; before you search Orca's source for a method |
| `docs/project-properties.md` | Changing a project's name, icon, colour or settings in Orca |
| `docs/host-data.md` | Changing what `tree.load` returns, ids, project icons |
| `docs/agent-status.md` | Changing how a workspace's agent status is found, read or drawn: monitoring, failed, unread |
| `docs/timing.md` | Changing how rows are rebuilt or reused, or the cost of `applyMonitoring`/`assignMarks`; before measuring render speed |
| `docs/tree.md` | Changing rows, the tree's node kinds, status marks, indent or guides |
| `docs/hidden.md` | Changing the `Hidden` section, or how a project or a group is hidden and shown |
| `docs/groups.md` | Changing project groups: how they are read from Orca and changed there, look, colour, order, their menu items and form |
| `docs/group-drag.md` | Changing how project rows are dragged: drops into, out of and inside groups, a new group by a drop, the insertion line, the drag chip |
| `docs/tab-rows.md` | Changing where tab rows stand, how they fold, or their look: the card, the line, size, hover, the active tab |
| `docs/tab-marks.md` | Changing a tab's icon or marks: pin, colour flag, file icon, git letter, unsaved dot, fork, running terminal; the prompt cache timer |
| `docs/workspace-calls.md` | Changing how a workspace is pinned or muted, how a child worktree is created, or a call for several workspaces; before you pass a workspace id to an internal call |
| `docs/menu-state.md` | Changing what a workspace's menu reads from Orca when it opens (`workspace.menuState`) |
| `docs/deletion.md` | Changing how a workspace is deleted, when `Force Delete` is offered, or the time limits of a deletion |
| `docs/parent-links.md` | Changing how worktrees are nested in the tree, how a workspace's parent is set, or how its parent, its descendants or its possible parents are found |
| `docs/sleep.md` | Changing how a workspace is put to sleep |
| `docs/board-status.md` | Changing how a workspace is moved to a status of Orca's board, or which one its menu marks |
| `docs/edit-details.md` | Changing the `Edit Project…` or `Edit Details…` form, or how a workspace's name, comment and links are saved |
| `docs/windows.md` | Changing how a workspace is moved between Orca's windows or its window is shown |
| `docs/open-in.md` | Changing the `Open in` submenu, where the applications of `Open in` are read, how one is found and started, or what its process gets |
| `docs/tab-menu.md` | Changing a tab row's menu, when it has a cross, or whether the filter sees tabs |
| `docs/tab-close.md` | Changing what is asked before a tab closes |
| `docs/tabs.md` | Changing where tab rows get their data, `tabs.load` or its polling; the tabs vanished after an Orca update |
| `docs/tab-calls.md` | Changing how a tab is opened, renamed or closed, or how a running terminal is told from an idle one |
| `docs/display-options.md` | Changing the Display options window or one of its settings: group by, folder marks, tree guides, density, project colour, activity time and animation, tabs |
| `docs/details.md` | Changing the text after a workspace's name (`Details`): agent titles and replies, how they are matched and cached |
| `docs/sorting.md` | Changing the `Sort by` list, a sort mode or the manual drag order |
| `docs/theme-font.md` | Changing panel colours, theme or font |
| `docs/menu.md` | Changing the items of a row's menu or of the menu of several workspaces, their order, or when one is present |
| `docs/selection.md` | Changing how several workspaces are selected, or their menu |
| `docs/parent-menu.md` | Changing the `Parent & Children` submenu or its list of possible parents |
| `docs/add-menu.md` | Changing the menu of the header's `+` or its project field |
| `docs/menu-look.md` | Changing the look of the new-tab menu or its flyout, or comparing it with Orca's own menu |
| `docs/submenus.md` | Adding a submenu to a row's menu, or changing how one opens, closes or looks; changing where a flyout opens |
| `docs/icons.md` | Adding an icon to the panel, running `build.py`, or after updating the Orca checkout |
| `docs/launching.md` | Changing agent launch, model probes, the model cache, reasoning levels, or after an agent CLI update |
| `docs/platform.md` | Changing the manifest, worker, protocol or imports; the panel is blank; Orca refuses panel requests (`rate_limited`) |
| `docs/platform-limits.md` | Planning something outside the panel's frame, a window, network or native drag; changing the `Create new workspace` shortcut |
| `docs/dev-env.md` | A reload fails; testing on the live panel; reading Orca's source; which Orca and `PATH` the plugin sees; releasing a version |
| `docs/decisions.md` | Before adding a feature or reverting a choice; it lists what was rejected and what is unverified |
| `docs/writing.md` | Before you write or split a file in `docs/` |

A doc is a starting point, not proof. Every fact has a date or a version; check the live file, command or Orca build before you rely on it, and fix the doc when reality differs. Orca's behaviour is read from the installed app (`dev-env.md`, `Machine environment`); the `~/Space/Development/_external/orca` checkout lags it.

## Layout

- `src/worker.ts`, `launch.ts`, `catalog/`: trusted worker (Node). Reads the host API, runs the `orca` CLI; model lists come from `orca agent models`.
- `src/panel/`: the HTML panel (an iframe in Orca). `main.ts` wires state; `src/panel/drag.ts` holds pointer dragging of rows (the press, chip, autoscroll, insertion line and highlights, the drop), its rules are in `drag-drop.ts` and `drop-settings.ts`; `src/panel/row-menus.ts` opens and wires the menus and forms (of a row, a tab, a group, `+`, the two settings windows, the launch menu; rename, edit, close and delete) and holds the actions only they use; `view.ts` and `layout.ts` draw rows and place their marks; `menu.ts`, `launcher.ts` and `options-menu.ts` draw the menus, the setup flyout and the settings windows.
- `src/types.ts` and `src/protocol.ts`: the one contract between the two halves. Change a request there first, then both sides.
- `src/panel/agent-icon-data.ts`, `lucide-data.ts`: generated by `build.py` from Orca's sources and its pinned `lucide-react`. Rerun the script, never edit the files.

## Commands

```sh
scripts/check.sh                      # tsc + `orca plugin test .` + the icon generator's tests (`build_test.py`) + the four scenarios below; run before every commit
node scripts/panel.mjs shot.png light  # the real panel in headless Chromium on demo data; import `openPanel` from it for clicks and drags
node scripts/tree-scenario.mjs         # uses the tree of the headless panel: grouping, sorting, filter, folding, keys, sections, tab rows, marks
node scripts/drag-scenario.mjs         # drags rows of the headless panel and checks what is drawn and saved
node scripts/menu-scenario.mjs         # opens the menus and forms of the headless panel and checks their items, what they save and request
node scripts/reload-scenario.mjs       # sends host events to the headless panel and checks what it reads and when
node scripts/screenshots.mjs [scene]    # redraws the store images in `images/` from the headless panel; run after a visible change to a scene it shows
scripts/orca-grep.sh <pattern>         # search the installed Orca's code (app.asar and app.asar.unpacked/out); prints each match with its file
scripts/orca-call.cjs <method> [json]  # call an internal method of the running Orca, print its result as JSON; read-only methods only, it is the user's live app
git config core.hooksPath .githooks   # once per clone: the pre-commit hook runs check.sh
orca plugin logs local.project-explorer   # first stop when the panel is blank
```

Orca reloads the plugin when its files change, so no manual reload is needed. `plugin shot` and live-panel testing are in `docs/dev-env.md`.

## Rules

- Test the panel by use cases: a new behaviour gets a case in one of `scripts/*-scenario.mjs`, written as what a person does and then sees or has saved. Add a node test only for what a case cannot reach: broken saved settings, timing and races, row reuse, arithmetic. Do not test the same rule in both. The worker gets node tests, since the scenarios replace it with a stand-in.
- Put new arithmetic or decisions of the panel in its pure modules (`rows.ts`, `grouping.ts`, `drag-drop.ts` and the like), not in `view.ts`. Do not write another harness; check the look with `scripts/panel.mjs` and on the live panel.
- After a change to how the panel looks or to dragging, take a screenshot with `scripts/panel.mjs`, with the changed state reproduced in it (`openPanel` for clicks, hover and drags), and open the image and look at it before you report.
- A change to a menu or a setting updates `README.md` in the same edit.
- Never put secrets in code or docs. Never close or delete a user's tabs, sessions or data except test tabs you opened.

## Keeping docs current

Update `docs/` in the same session that teaches you something lasting. Do not postpone it.
Read `docs/writing.md` first: what to write, where and how.

## Agent skills

### Issue tracker

Issues and specs are local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, written as a `Status:` line in the issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context. `GLOSSARY.md` at the repo root and the ADR folder (`adr/` in `docs/`) do not exist yet; decisions are in `docs/decisions.md`. See `docs/agents/domain.md`.
