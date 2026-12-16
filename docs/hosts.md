# Hosts

Projects on other machines and how the tree splits by host. Added 2026-12-15, Orca 1.4.310, user request. Checked 2026-12-16, Orca 1.4.311: the live panel showed the Mac and a paired Windows server with its `~` folder after adding separate server reads.

## Data

- `project.list` and `workspace.list` carry `hostId`: `local`, `ssh:…` or `runtime:…` (summary text in `renderer/assets/plugin-host-api-workspace-methods-*.js`, read 2026-12-15). The tree keeps it as `WorkspaceNode.host` on a project row, absent for `local`, so existing local keys still work in `tree:v2`.
- Despite the API descriptions saying “every host”, the live worker got no remote rows in either list (`truncated: false` for both) with a reachable paired server. Before separate server reads, `tree.load` returned only 23 local projects. `orca worktree list --json` named the server in `result.hostScope.omittedHostIds` as `runtime:<id>` (checked 2026-12-16, Orca 1.4.311).
  - `orca repo list --environment <id> --json` and `orca worktree list --environment <id> --json` returned the server's folder project and workspace. The workspace reports `hostId: local` relative to the server. `orca worktree activate --help` excludes folder workspaces; it points to Orca's sidebar instead.
- No host method gives names or connection state. `orca host list --json` returns `{ kind, name, id, selector, machineName?, connected? }` (checked 2026-12-16).
  - Local and SSH: strip `--host ` from `selector` (`ssh:ssh-1786…`, while `id` is `ssh-1786…`). A saved SSH target alone is not a project.
  - Paired server: `kind: environment`, `selector` is `--environment <name>` with shell quoting, not a host id. Use the raw `id` with `--environment` and `runtime:<id>` for the host key. `host list` lists pairings, not whether a server is reachable.
- Dropped the rule “no host CLI for a local-only tree”: it made the first pairing undiscoverable. `src/paired.ts` refreshes in the background on `tree.load` (30 s between runs, earlier for a new visible native host, 60 s after failed discovery). No periodic wake-up. The existing `tree.changed` event lets fast servers appear without waiting for slower ones.
  - Don't prune favorites, groups, hidden rows or manual order against a partial tree (`remoteIncomplete`): the worker starts with no server rows and a server can be offline. On failure keep its last good snapshot in memory; removing the pairing drops it. Treat a truncated worktree list as a failed read, not a deletion.
  - Project and workspace ids on different machines can collide. Only CLI-sourced rows have synthetic `paired:<id>:` ids, including linked worktrees. Never pass these to local workspace commands. New tab and New workspace resolve them against the worker snapshot. Use the original workspace id (including Windows backslashes), not the normalised tree path. Open existing workspaces in Orca's sidebar.
  - Checked 2026-12-16: `agent installed` and `agent models --agent pi` accepted `--environment <id> --worktree id:<repoId>::<Windows path>` for the paired folder. Don't mix local model updates or saved choices into a remote launch. `worktree create` takes `--repo id:<repoId>` for Git only; use `--no-parent` to avoid attaching to the caller. Remote creation and `--focus` on the desktop are unverified.
  - `ProjectTree.hosts` is `{ id: name }`. Name: `machineName`, else `name` (`local` has `name: "this machine"`), else the id.
  - `plugin.request` waits 30 s by default, **120 s maximum** (`.orca/types/orca-services/index.d.ts`, `PluginRequestOptions`; renderer schema `use-plugin-frame-entry-*.js`, Orca 1.4.311, checked 2026-12-16). This includes worker startup and discovery. A CLI timeout is not a rollback: refresh even on failure and don't automatically retry creation.
- Not used: connection state (`connected`), and host actions. Orca's host header menu (Check connection, Disconnect, Rename, Remove, Manage, Re-pair) has no host method; the CLI has only `orca host list` and `orca host rm` (deletes the saved host; not offered).
- Unverified: whether `workspace.list` returns workspaces of a disconnected SSH target.

## Tree

- `Projects` splits into one section per host (`splitByHost`, `src/panel/hosts.ts`) only when the whole tree, `Favorites` and `Hidden` included, has projects on two or more hosts; otherwise nothing changes. This machine first, then by name. Each section is drawn like a `Status` section (`section: true`, key `host:<id>`, folded state in `collapsed`) and holds that host's tree in the current `Group by` mode, so `Status` mode nests status sections inside it.
- `Monitor` for this machine and `Server` for remote hosts (both headers checked live 2026-12-16). Don't match the `host:` prefix alone: in `Status` mode even a nested `Idle` header on another machine has it.
- Folder and status keys under a non-local host get `host:<id>/` in front, so two hosts never share a row key; `local` keeps its keys and its saved folding.
- A user group is not split: it sits whole under the host most of its projects are on, a tie going to this machine, then the smaller id. Rejected: the host of its first project, because under `Sort by: Recent` or `Status` the first project changes and the group jumped between sections (review 2026-12-15). A group can mix hosts: drag-and-drop does not stop it.
- Dropped project counts from host headers at the user's request (2026-12-16). Status sections still show their counts, even under a remote host.
- The panel caches `hosts` with the nodes in `tree:v2`, and the tree signature covers both, so a change of host names alone redraws.
- `Favorites` and `Hidden` stay one list across hosts (user request) and ignore the host filter.
- Drag-and-drop under host sections:
  - Top level: a row directly under a host section counts as top level (`isTopContainer`), so creating a group and leaving a group work as without sections. The manual order of a new group is seeded from `topLevelKeys`, the rows inside the host sections, never the section keys.
  - `Folder` and `Status`: a folder or status section under a host (`host:<id>/…`) is not top level, so these modes offer no `New group`. Reordering stays within one host.
  - Leaving a group: a project leaves its group only onto a row of its own host section (`DragSource.groupContainer`, `groupDropContainer`), which in a mixed group may differ from the group's section.
  - `None`: the rows are no longer `flat` while sections show (they sit at depth 1).
- `resolveReveal` gets the same host view, so revealing opens a folded host section. A workspace on a turned-off host is not revealed.
