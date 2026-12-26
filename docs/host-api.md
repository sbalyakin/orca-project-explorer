# What a plugin can ask Orca for

Read this before you answer "can the plugin do X?" or plan a menu item that changes a workspace or a project. Read from the installed Orca 1.4.263 on 2026-11-19; the method list in Orca's `~/Space/Development/_external/orca/docs/reference/plugin-host-api.md` is unchanged through the checkout of 2026-12-09 (installed 1.4.300), and the only manifest additions since are `whenHidden`, path icons (both used) and `contributes.mcpServers` (1.4.276, no use for a tree); not run on the live panel except where it says so. Orca's own source is not needed for this.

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
| List, show, rename or close a tab | No host method (`terminal.list` has terminals only). Internal RPC and CLI, see `tab-calls.md` |
| Edit Details (name) | `workspace.rename`. Comment and links: CLI only, `orca worktree set --comment`, `--issue`, `--pr`. `--display-name` also exists in the CLI (not tried). |
| Mark read / unread | Internal `worktree.set` `{worktree, isUnread}`, fallback CLI `orca worktree set --read` / `--unread`; a `folder:` workspace by the CLI only |
| Parent & Children | CLI `--parent-worktree <selector>` / `--no-parent` |
| Move to Status | CLI `--workspace-status <id>` (defaults `todo`, `in-progress`, `in-review`, `completed`) |
| Delete | CLI `orca worktree rm`; removes user data, only on an explicit request. A worktree with changes is refused with the generic code `runtime_error` and the message `Failed to delete worktree at <path>. <git status --short lines>` (the first line loses its leading space); `deleteFailureText` matches that text, and only then the panel offers `Force Delete` (`--force`). Orca's toast also offers force only for refusals it recognises (`canForceDelete`); unknown errors are a plain error toast (bundle `delete-worktree-failure-toast-*.js`, checked 2026-12-09). Time limits: see `Deletion time limits` below |
| Remove Project from Orca | Internal `repo.rm` `{repo: "id:<repoId>"}` → `{removed: true}`; tried live 2026-12-26 on Orca 1.4.323 with a throwaway repository, effects and why not the CLI in `menu.md` |
| Project Group (hide) | `project.setHidden`; CLI `orca repo hide` / `unhide` |
| Project groups (create, rename, delete, move a project) | No host method, no CLI. Internal `projectGroup.list/create/update/delete/moveProject` † |
| Sleep | Internal `worktree.sleep` `{worktree}` †; one workspace per call |
| Pin | Internal `worktree.set` `{worktree, isPinned}` (`workspace-calls.md`). Tabs: `session.tabs.setTabProps` (`tab-calls.md`) |
| Mute Notifications | Internal `ui.setWorkspaceNotificationMuted` `{worktreeId, muted}` (`workspace-calls.md`) |
| Open in New Window, Move to Window | Internal `window.claim`, `window.release`, `window.focus` † |
| Copy path or branch | Not needed; `tree.load` carries both |
| Reveal a file or a workspace's folder in Finder | `open -R <path>` from the worker (`src/reveal.ts`) |
| Open in → editor or Finder | Detour: `open -a <app> <path>` from the worker; it ignores the app list in Orca's settings (`openInApplications`; internal `settings.get` does not return it, 1.4.323, 2026-12-26) |
| Open project settings | `app.settings` keybinding only: the worker can press it like the create-worktree shortcut, and it opens the general page, not the project's. Orca's `openSettingsTarget` is not exposed. Default binding on macOS is empty; this Mac has `Cmd+,` in `~/.orca/keybindings.json` |

† Found in the installed 1.4.323 bundle, 2026-12-26; the change itself was not tried live.

## Deletion time limits

- The worker gives `orca worktree rm` 110 s and the panel gives its `workspace.delete` request 120 s, the most Orca allows a panel request (`timeoutMs` in `plugins/types/orca-services.d.ts`, default 30 s, checked 2026-12-23). A large worktree takes longer than the 15 s other commands get.
- Keep the panel's limit above the worker's: otherwise the person gets Orca's request timeout, not the worker's reason.
- Not checked: whether Orca goes on deleting after the command is stopped. So the tree is reread after every failed deletion except a refusal over changed files, and a timeout never offers `Force Delete`.

## Project groups and properties

Orca's project groups (checked 2026-12-10, Orca 1.4.304):

- Stored in `~/Library/Application Support/orca/profiles/local-default/profile-state.db`, table `profile_state_documents`, row `domain='projectGroups'`: JSON list of `{id, name, parentPath, parentGroupId, createdFrom, tabOrder, isCollapsed, color, …}`. Membership is on the `repos` row: `projectGroupId`, `projectGroupOrder`.
- The worker could read it with `sqlite3 -readonly` (an undocumented format that can change). Writing it while Orca runs is unsafe: Orca keeps the state in memory and overwrites the file. The plugin's own groups (`decisions.md`) exist for this reason.

Project properties:

- Name, icon (`repoIcon`) and colour (`badgeColor`): read-only through `orca project list --json`; no way to change them.
- CLI that does change a project: `orca repo set-base-ref --ref <ref>`, `orca repo set --external-worktree-visibility show|hide|inherit`, `orca repo set --browser-profile <id>|inherit`. `orca project setup-update --display-name` is a host setup name; not checked whether it changes what the tree shows.
