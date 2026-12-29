# Project Explorer

An [Orca](https://orca.stably.ai) plugin that replaces flat workspace scrolling with a hierarchical project tree in the right sidebar. It groups your repositories and worktrees by folder or agent status, shows live activity at a glance, and lets you open terminals, workspaces, or configured agent sessions on the current Orca runtime.

![Project Explorer icon and title beside light and dark sidebar panels](images/cover.webp)

## Why use it

Orca's built-in sidebar lists projects one by one. When you work across dozens of repositories and linked worktrees, finding a specific project or seeing which agent needs attention takes extra scrolling. Project Explorer puts your workspace hierarchy into a compact tree with filtering, sorting, and Orca's own launcher menu on supported rows.

## Features

### Tree and navigation
- Can group projects under their directory hierarchy (starting from the top-level folder under `~`, such as `~/projects`; projects outside `~` hang off their parent folder).
- Nests linked worktrees under their parent project, with the main checkout as the first child, and each worktree under its parent workspace in Orca when that is in the same project.
- Supports pinning workspaces and project groups to a **Favorites** section above the main tree.
- Shows Orca's own **Project groups** in `Group by: None`, as one flat list, and organizes projects into them via `New group from project`, `Move to group` and `Remove from group` or drag-and-drop; groups can be renamed (`Rename`), coloured (`Group Color`: the colours of Orca's tabs), ungrouped (`Ungroup all projects`), favorited, or hidden as a whole.
  - Groups are shared with Orca: a change here also changes Orca's sidebar, and a change made in Orca shows here within a few seconds. A group that your change leaves empty is deleted in Orca too, unless it has groups or a folder of its own. Groups made in earlier versions of the plugin are not carried over.
  - `Ungroup all projects` deletes the group and leaves its projects in Orca. Orca deletes the groups inside it as well, so the panel asks first when there are any, and says when that shows the projects of a hidden one again or takes those of a favorite one out of **Favorites**. A group that has folder workspaces, itself or in a group inside it, can only be deleted in Orca.
  - The plugin alone knows the order you drag groups and projects into, which groups are folded, and which are in **Favorites** or **Hidden**.
- Supports hiding whole projects (not individual worktrees) in a collapsible **Hidden** section below the project tree, collapsed by default and expandable like **Favorites**. Hide a project via the right-click menu item `Hide` (and show it again via `Unhide`), or drag a project onto **Hidden** to hide it and drag it out to unhide it. Hiding is shared with Orca: `Hide` also hides the project in Orca's own sidebar, and a project hidden in Orca shows in **Hidden** within a few seconds. Its agents and terminals keep running. Only a hidden project group is known to the plugin alone.
- Can list each workspace's open tabs (chats, terminals, browser, files) under its row, in Orca's order, with the agent's status and last activity. A browser tab shows its site's favicon, or a blue globe when there is none. A green pulse mark shows a terminal where something is running, and a grey dot a file with unsaved changes. Tabs start folded: click the space after a workspace's name to open or fold its tabs (a double arrow appears there on hover); click the name to open the workspace. Click a tab to open its workspace and that tab. To hide tabs, turn off **Tabs** in the gear menu; the switches under it hide only the tab icons, terminals, browser pages or files.
- Instant search filter with keyboard navigation (arrow keys, `Home`, `End`, `Enter`, and `Esc` or `×` to clear).
- Highlights the currently open workspace using Orca's active card styling, theme colors, and font.
- Caches the tree and agent text locally so the panel renders immediately on tab switch.

### Live agent status and activity
- Status dots on each row: blue for unread, amber for waiting on permission, and pulsing while an agent is working.
- Folded folders and projects inherit the highest-priority status dot from inside them, and a collapsed **Hidden** header shows the strongest agent attention mark among hidden projects; hovering any row shows the status in a tooltip.
- With `Cache timer` on in Orca (Settings → Agents), shows Orca's prompt cache timer for Claude, but only when it matters: a yellow countdown in the last minute, then a red stopwatch once the cache is gone. It stands on each chat's row, or on the workspace's row while its tabs are folded or hidden (the chat that runs out first). `Cache timer` in the gear menu hides it in the panel.
- Optional relative activity time (`now`, `5m`, `3h`, `2d`) on the right side of each workspace row, updated automatically every 30 seconds.

### Right-click menu and agent launcher
- Open the menu by right-clicking a row, clicking the `…` button of a workspace, project or group row, or pressing `Shift+F10` / the Menu key.
- Mirrors Orca's new-tab menu: quick search, icon actions (Terminal, Open workspace), and your installed agents from Orca's Settings -> Agents.
- Click an agent to launch it immediately with the last model and reasoning effort you used.
- Open an agent's setup panel (via its chevron or `→`) to search models, pick a reasoning level, write a prompt, and launch either a chat (`Enter`) or a terminal (`Cmd+Enter`).
- Reads model lists through `orca agent models`. Lists are cached for 6 hours and refreshed in the background. For other agents, you can type any model id.
- Launches agents through `orca agent launch` in a single call. Progress and errors appear in a dismissible strip below the tree.

### Workspace actions and the `+` menu
- Rename workspaces, mark them read or unread, and delete linked worktrees or non-root folder workspaces directly from the tree. `Delete` asks first and takes only that one workspace: the question says when others are under it (Orca's parent and child workspaces), and they stay. Before a workspace with Git checkouts of its own (a folder workspace, or a worktree of a Multi-Repo Project) is deleted, the question says that they go from disk; when Orca did not tell in time whether it has any, the question warns of that too. `Force Delete` is offered only after Orca refused over changed files. `Copy Path` copies the path of the workspace's folder, and `Open in Finder` shows that folder in Finder when it is on this Mac.
- `Edit Details…` changes a workspace's name, comment, GitHub issue and GitHub pull request (by number) in Orca. An emptied comment, issue or pull request is removed. A project's main checkout has no name field, and a folder workspace has only the name and the comment. `Tab` moves between the fields and `Save`, `Enter` saves (in the comment it adds a line), `Esc` cancels. When Orca refuses a change, the form stays open with your text and the reason.
- On a project row, the items about the project's own workspace (`Sleep`, read mark, notifications, `Edit Details…`, `Pin`, `Move to Status`, windows, `Open in`, Finder, copies, `Parent & Children`) are behind `Main Workspace`. It opens in place of the menu; `Back`, `Left` or `Esc` returns.
- `Edit Project…` on a project row changes the project's name and colour in Orca. The form has seven colours and `Automatic`, with which Orca picks a colour that keeps the project distinct from the others. Any other colour stays unless you pick one of these. It is offered for projects on this Mac.
- `Remove Project from Orca` on a project row makes Orca forget the project, after a confirmation. The project's files and worktrees stay on disk, and its running terminals are stopped. It is offered for projects on this Mac.
- Right-click a workspace to `Pin` / `Unpin` it in Orca (separate from the plugin's **Favorites**), to `Mute Notifications` / `Unmute Notifications` of it, or to `Copy Name`. When Orca could not name a workspace by itself, `Copy Auto-Name Error` copies the reason. A project row that only folds has none of these: use the rows inside it.
- `Sleep` closes the terminals, chats and browser pages open in a workspace to free memory and CPU, without asking first, as in Orca. For a workspace with others under it (Orca's parent and child workspaces) it is a submenu: `This Workspace` or `With Descendants (N)`. It is dimmed when nothing is open, and offered for workspaces on this Mac.
- `Move to Status` in the same menu moves a workspace to another column of your Orca board. It lists your own statuses in board order, with a dot at the current one. These are not the sections of `Group by: Status`, which show what the agents are doing.
- Select several workspaces to act on them at once: `Cmd`-click adds a workspace or takes it out, `Shift`-click selects all from the row you clicked last. Right-click a selected row for their menu: `Sleep N Workspaces` (N is how many have something open), `Move Statuses To`, and the items below. A plain click or `Esc` clears the selection, and a workspace that is filtered out or folded away leaves it.
  - `Open N Workspaces in New Window` moves them to one new window together. When one window other than the main one already holds them all, `Show Window` and `Move to Main Window` are there instead. The item is missing when it would only replace the window they already have.
  - `Remove from Parent` removes the link of each selected workspace that has a parent.
- `Open in` opens a workspace's folder in one of the applications from Orca's own settings (the list of Orca's `Open in` menu). It is there when that list has applications, for workspaces on this Mac. An application that does not start is reported by name.
- For a workspace on this Mac the menu also has Orca's window actions, each only when Orca allows it. `Open in New Window` gives the workspace a window of its own. `Move to Window` lists the windows it can move to, the main one included; a window that cannot take it now is dimmed. `Show Window` brings forward the window that holds the workspace, when that is not the main one.
- `Parent & Children` hangs a worktree or a main checkout under another workspace, as in Orca. `Set Parent Worktree…` (`Change Parent Worktree…` when it has one) opens a searchable list of the workspaces that can be its parent, `Open Parent Worktree` shows the parent, and `Remove from Parent` removes the link. A folder workspace can be a parent but cannot have one. `New Child Worktree…` asks for a name and creates a worktree under the chosen one, from its branch, then opens it, with a warning when it starts from another commit than its parent's; whether the project's setup runs follows the project's setting in Orca. If Orca refuses, the form stays open with the name and the reason. The tree itself does not show parents.
- Close a tab with the cross that appears when you hover its row, or with a middle click on the row. Right-click the row for its menu: `Open`, `Pin` / `Unpin`, `Copy Tab ID` (Orca's ID, so an agent can find the tab) and `Close` for every tab, and `Rename` for a chat or a terminal (a terminal Orca has not started yet has no `Close` or `Rename`). A chat or a terminal also has `Tab Color`, the same colors as in Orca's own tab menu; the color shows as a small flag on the line to the left of the tab. A file also has `Copy Path`, `Copy Relative Path` (from the workspace's folder) and, when it is on this Mac, `Reveal in Finder`; a tab with the changes of many files has none of the three. A tab with an agent also has `Copy Session ID` (the agent's own ID, as `claude --resume` takes it), and `Mark Read` / `Mark Unread` once the agent has finished its turn. Closing a terminal where something is running, or a chat whose agent is working or waiting for you, asks first. So does closing a file with unsaved changes: `Don’t Save` drops them, `Show File` opens the file so you can save it. Closing a pinned tab always asks.
- The header `+` button lets you trigger Orca's **Create new workspace** dialog or **Create new tab** with an inline project picker.

### Grouping, sorting, and display options
- **Sort by** (in the `Project settings` window): sort by `Name`, `Recent` (last activity), `Status` (attention priority), or `Manual` (drag-and-drop projects with separate saved orders for folder and flat views, plus a reset option).
- **Group by** (settings button that appears on hover over the `Projects` header): `None` (flat list, the default), `Folder` (directory tree), or `Status` (collapsible sections for Permission, Failed, Unread, Working, Monitoring, and Idle: what the agents are doing, not the statuses of your Orca board).
- **Details**: choose what appears after each workspace name (`None`, git `Branch`, latest agent `Title`, or latest agent `Message` as a single line).
- **Project colour** (gear menu): choose how a project's colour shows in the tree: `Icon` (only its icon, the default), `Name` (also the project's name), `Stripe` (a stripe along the left edge of the project with its worktrees and tabs), or `Block` (a light tint behind them). The icon keeps its colour in all four. Orca's default grey shows only in the icon.
- **Visual tuning**: configure folder markers (`None`, `Arrows`, `Icons`, `Both`), `Tree guides` (`none`, `subtle`, `visible`), row `Density` (`compact`, `normal`, `spacious`), `Activity time` visibility, `Activity animation` over the names of working agents, the `Cache timer` of Claude, and `Tabs` under each workspace, with switches for tab icons and for terminal, browser and file tabs.

## Privacy

The plugin collects no data and sends nothing anywhere. Its only network requests download the project icons Orca shows from web addresses (favicons, avatars), from the same addresses Orca uses, because the panel itself has no network access.

## Install

Requires Orca `>=1.4.300`.

Install from GitHub:

```sh
orca plugin install https://github.com/sbalyakin/orca-project-explorer.git
```

Or load a local clone in development mode:

```sh
orca plugin dev load .
```

The first load prints an approval fingerprint; pass it back with `--approve <fingerprint>`.

## Develop

```sh
orca plugin dev reload . --approve <fingerprint>
orca plugin open local.project-explorer --panel project-explorer
orca plugin shot local.project-explorer --panel project-explorer --width 360   # needs the window hidden for --theme
scripts/check.sh              # type-check (tsc) + orca plugin test . + icon generator tests (build_test.py) + scenarios in headless Chromium
orca plugin validate .        # validate manifest and images
python3 build.py              # regenerate agent icons from an Orca checkout (ORCA_SRC)
```

## License

[MIT](LICENSE)
