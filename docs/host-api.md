# What a plugin can ask Orca for

Read this before you answer "can the plugin do X?" or plan a menu item that changes a workspace or a project. Read from the installed Orca 1.4.263 on 2026-11-19; the method list in Orca's `docs/reference/plugin-host-api.md` is unchanged through the checkout of 2026-12-09 (installed 1.4.300), and the only manifest additions since are `whenHidden`, path icons (both used) and `contributes.mcpServers` (1.4.276, no use for a tree); not run on the live panel except where it says so. Orca's own source is not needed for this.

## Host methods (`orca.host.call`)

| Method | Capability | Notes |
|---|---|---|
| `workspace.list`, `project.list` | `workspace:read` | Both carry `hostId` but omit paired servers on Orca 1.4.311 (checked 2026-12-16; see `decisions.md`, `Rejected`). |
| `workspace.readContext` | `workspace:read` | Id, branch, name, terminal ids of the focused workspace. |
| `workspace.open` | `workspace:write` | Shows a workspace. |
| `workspace.rename` | `workspace:write` | Name only, at most 200 characters, one line. Used by `Edit Details…`. |
| `workspace.create` | `workspace:create` | No UI; `agent` param also needs `agent:launch`. |
| `project.setHidden` | `workspace:write` | Hide or show a project. |
| `terminal.list` | `workspace:read` | |
| `terminal.create`, `terminal.close` | `terminal:send` | `terminal.focus` is `workspace:write`. |
| `terminal.read` | `terminal:read` | |
| `agent.launch`, `agent.resume` | `agent:launch` | Not requested: launching goes through the CLI (`launching.md`). |
| `agent.listSessions` | `history:read` | |
| `agents.list` | `agent:read` | Leaves out native chats; `titles` use the CLI for that. |
| `editor.open` | `workspace:write` | Opens a file in Orca's own editor, not an outside app. |
| `commands.run` | `workspace:write` | Closed list, below. |
| `automation.list/create/update/delete` | `automation:read` / `write` | |
| `appearance.read/apply` | `appearance:write` | |
| `editor.readTypography` | none | |

Also in frames and the worker, not in the table above: `storage.*`, `settings.*`, `shell.openExternal` (only `http`, `https`, `mailto`, needs a user action), `files.*`, `notifications.*`, `statusBar.update`.

`commands.run` ids (`shared/plugins/contributions/plugin-command-actions.js`): `worktree.history.back/forward`, `sidebar.left.toggle`, `sidebar.right.toggle`, `sidebar.sleepingWorkspaces.toggle` (opens the sleeping list, does not sleep a workspace), `floatingWorkspace.maximize`, `tab.rename`, `workspace.rename`, `workspace.openBoard`, `view.tasks`, `sidebar.explorer.toggle`, `sidebar.search.toggle`, `sidebar.sourceControl.toggle`, `sidebar.checks.toggle`, `sidebar.ports.toggle`.

Rebuild the list (names, then capability and `since` beside each name):

```sh
cd /Applications/Orca.app/Contents/Resources/app.asar.unpacked/out
rg -o '"[a-z]+\.[A-Za-z]+(\.[A-Za-z]+)?":k\(\{summary' main/chunks/node-cli-startup-*.js | sort -u
```

By 1.4.304 the method table moved into the bundled `main/chunks/node-cli-startup-*.js` (one `"method":k({summary:…})` entry each); the old `shared/plugins/workers/plugin-host-api-*.js` files hold only a few appearance and typography methods (checked 2026-12-10).

## What has no host method, and what reaches it instead

Checked 2026-11-18 on the CLI help and the bundle; the CLI rows were not run on folder (`folder:`) workspaces or linked worktrees.

| Action in Orca's workspace menu | Plugin route |
|---|---|
| Show one native chat (not a workspace menu item) | No host method or CLI command. Works (checked live 2026-12-22, Orca 1.4.317) as two steps: open the workspace (`workspace.open`; tried with `orca worktree activate`), then the undocumented runtime RPC `session.tabs.activate` `{worktree: 'id:<worktreeId>', tabId: 'agent-session:<sessionId>'}` via `RuntimeClient.call` from `app.asar.unpacked/out/cli/runtime/client.js` (plain Node). Both ids come from `orca agent list --json`. The RPC alone does not switch the workspace; its reply's `activeTabId` can still name the previous tab, so do not read it as failure |
| List every workspace's tabs | No host method (`terminal.list` has terminals only). Internal RPC `session.tabs.listAll` through the same client returned `snapshots[]` of `{worktree, activeTabId, tabGroups[].tabOrder, tabs[]}`, tab types `agent-session` and `terminal` seen (`browser`, `file`, `markdown` in the bundle); a split terminal gives one entry per pane (`parentTabId`, `leafId`). 7 ms, 55 KB for 34 tabs (checked live 2026-12-22, Orca 1.4.317). No live updates: `session.tabs.subscribeAll` over the local unix socket answers `method_not_supported` `requires a streaming transport` (tried 2026-12-22); the websocket transport needs a paired device (read from the CLI code, not tried) |
| Rename or close a tab | CLI `orca chat rename --session`, `orca terminal rename --terminal`, `orca terminal close --terminal <h> --tab` (handle is `terminal` on the `listAll` terminal entry). Chats and other tabs close only through the internal RPC `session.tabs.close` `{worktree, tabId}`. Help text and bundle read 2026-12-22, none tried |
| Edit Details (name) | `workspace.rename`. Comment and links: CLI only, `orca worktree set --comment`, `--issue`, `--pr`. `--display-name` also exists in the CLI (not tried). |
| Mark read / unread | CLI `orca worktree set --read` / `--unread` |
| Parent & Children | CLI `--parent-worktree <selector>` / `--no-parent` |
| Move to Status | CLI `--workspace-status <id>` (defaults `todo`, `in-progress`, `in-review`, `completed`) |
| Delete | CLI `orca worktree rm`; removes user data, only on an explicit request. A worktree with changes is refused with the generic code `runtime_error` and the message `Failed to delete worktree at <path>. <git status --short lines>` (the first line loses its leading space); `deleteFailureText` matches that text, and only then the panel offers `Force Delete` (`--force`). Orca's toast also offers force only for refusals it recognises (`canForceDelete`); unknown errors are a plain error toast (bundle `delete-worktree-failure-toast-*.js`, checked 2026-12-09) |
| Project Group (hide) | `project.setHidden`; CLI `orca repo hide` / `unhide` |
| Project groups (create, rename, delete, move a project) | None: no host method, no CLI, `project.list` has no group field (Orca 1.4.304, checked 2026-12-10). Groups live only in `profile-state.db`, below |
| Sleep | None. `worktree.sleep` exists only in Orca's internal RPC |
| Pin | None. `isPinned` is app-internal |
| Mute Notifications | None. `muteNotifications` is UI-only |
| Copy path or branch | Not needed; the worker knows both |
| Open in → editor or Finder | Detour: `open -a <app> <path>` from the worker; it ignores the app list in Orca's settings (`openInApplications`, only readable from `profile-state.db`) |
| Open project settings | `app.settings` keybinding only: the worker can press it like the create-worktree shortcut, and it opens the general page, not the project's. Orca's `openSettingsTarget` is not exposed. Default binding on macOS is empty; this Mac has `Cmd+,` in `~/.orca/keybindings.json` |

Orca's project groups (checked 2026-12-10, Orca 1.4.304):

- Stored in `~/Library/Application Support/orca/profiles/local-default/profile-state.db`, table `profile_state_documents`, row `domain='projectGroups'`: JSON list of `{id, name, parentPath, parentGroupId, createdFrom, tabOrder, isCollapsed, color, …}`. Membership is on the `repos` row: `projectGroupId`, `projectGroupOrder`.
- The worker could read it with `sqlite3 -readonly` (an undocumented format that can change). Writing it while Orca runs is unsafe: Orca keeps the state in memory and overwrites the file. The plugin's own groups (`decisions.md`) exist for this reason.

Project properties:

- Name, icon (`repoIcon`) and colour (`badgeColor`): read-only through `orca project list --json`; no way to change them.
- CLI that does change a project: `orca repo set-base-ref --ref <ref>`, `orca repo set --external-worktree-visibility show|hide|inherit`, `orca repo set --browser-profile <id>|inherit`. `orca project setup-update --display-name` is a host setup name; not checked whether it changes what the tree shows.
