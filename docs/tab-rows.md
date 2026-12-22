# Tab rows

How the tabs under a workspace look and what they offer. Moved out of `tree.md` on 2026-12-22.

2026-12-22, user request; shown by the `Tabs` switch, on by default. Data and refresh: `tabs.md`.

- Tabs are not `children` of a workspace node: a workspace with children is a project that only folds (`isProjectFolder`), so it would stop opening on a click. They are a separate map by workspace id, and `visibleRows` puts them right after their workspace's row.
- The chevron after the workspace name folds them (`.tabs-fold`), and only it: the row still opens the workspace. No arrow cell at the left (the user's earlier request, `tree.md`).
  - It shows only while its row is hovered or has its menu open, folded or not, and nothing else marks a row with folded tabs (user request 2026-12-22: always visible, it was noise). The chevrons of projects with worktrees, groups and sections stay visible.
  - It takes no room: it lies over the text 6px after the name, or over the end of a name that leaves no room. CSS anchor positioning places it, since nothing else in CSS knows where a cut name ends.
  - Its background is the highlighted row's colour (`--row-tint` over `--panel-bg`, so also the open workspace's wash), and it fades in. The bare panel colour and no gap after the name were tried and dropped (user requests 2026-12-22, seen on the live panel in dark).
  - The text after the name fades in from under the button (user request 2026-12-22). Cut text in rows fades out: `tree.md`, `Rows and states`.
  - A click on it rebuilds the row under the pointer, so without the `rebuilt` class (`renderRows`) it would blink. `.tabs-fold:hover { transition: none }` is not enough: it also drops the fade when the pointer enters the row right on the button.
  - Checked 2026-12-22 in headless Chromium with stand-in theme colours, light and dark. The gap, background and fade are not checked on the live panel.
- Tabs start folded (user request 2026-12-22), so `collapsed` lists the workspaces whose tabs are open, as `tabs-open:<row key>` (`foldKey`); each section's copy folds by itself. A bare workspace key there is left from when tabs started open, and is ignored.
- A tab row has no favourite button and no drag. A drop on it does what a drop on a worktree row does.
- Look (2026-12-22, user request): a workspace's tabs are one shaded block under its name, with a smaller font and lower rows. Drawn as plain tree rows they were confused with worktrees.
  - They are still separate rows, so keys, arrows, reuse and drops work as before; each row draws its slice of the backing (`.tab-panel`), and CSS sibling selectors round the block's ends. So the row itself must keep no background: hover and the active tab fill a pill inside the slice.
  - The block starts level with its workspace's icon (user request 2026-12-22), so a tab is laid out at its workspace's depth, though `Row.depth` and `aria-level` stay one deeper.
  - A tab's status mark replaces its age at the right (`.tab-status`, user request 2026-12-22), also when `Activity time` is off; an idle tab shows the age. Other rows keep the mark at the left.
  - An unread tab's title is semibold, as an unread workspace's name is (user request 2026-12-22).
  - On hover the cross takes the place of the mark or age, in one cell (`.tab-end`), so nothing moves (user decision 2026-12-22). A cross to the left of the mark looked wrong; a column of its own would shorten every title; a mark over the 12 px icon would be unreadable. A tab without a cross keeps its mark or age on hover.
  - The row height follows `Density` (`--row-height` minus 6 px).
  - Checked 2026-12-22 with `orca plugin shot`, light theme, guides off: the block, its ends, the status marks, the active tab's pill. Not checked: dark theme, guides, hover, a drop on a tab.
- The open workspace's active tab gets a fill without the card border of `current`, so it does not read as a second open workspace.
- A pinned tab has a pin before its title, before the fork mark, and `Pinned` in its tooltip (2026-12-22, user request). The plugin cannot pin or unpin (`host-api.md`).
- A diff (`mode: 'diff'` of a `file` entry, seen live 2026-12-22 for `unstaged`) has Orca's `GitCompareArrows` instead of the file icon. The entry's title is the bare file name, so the worker adds Orca's suffix: `(diff)` for `unstaged`/`staged`, `(branch diff)`, `(commit diff)`; none for `combined-*` (read in the 1.4.317 bundle).
- A file tab (not a diff) has the icon of the icon theme chosen in Orca (2026-12-22, user request; `src/icontheme.ts`). The choice is `pluginIconTheme` (`plugin:<key>/<theme id>`) in the profile database; the theme file maps `fileNames` and `fileExtensions` to images, with paths from the plugin's root. Without a theme, or for an image that does not load, the tab has Orca's lucide icon by name and extension (`src/panel/file-type-icons.ts`, copied from `FileTypeIcon` in the 1.4.317 bundle; user request 2026-12-22).
- A file tab, a diff too, has the git mark of its file (2026-12-22, user request; `src/gitstatus.ts`): the letter after the title, the title in Orca's `--git-decoration-*` colour. Orca's tab list has no such field, so the worker runs `git status` once per workspace with a file tab, at each tab read, 1 s limit (9 ms in this repo, measured once). One mark per path, `D` > `M` > `A`/`U` > `R` > `C`, as Orca's `git-path-decoration`; a conflict is `M`, `DD` is `D`.
  - None for `combined-*`, projects on another host, or a workspace without its own `.git`: inside a larger repository git prints paths from that repository's root, so marks there would be wrong, not just missing. Limiting git to the folder (`-- .`) is not enough: `pkg/README.md` would still match the tab of `pkg/pkg/README.md`.
  - A repository over the 1 s or 4 MB limit has no marks and is asked again after 60 s; `orca plugin logs` says `No git marks for <root>` once.
- A file tab with unsaved edits has Orca's grey dot at the right, in the cell of the status or age (2026-12-23, user request). It is `isDirty` of the tab's entry, seen live `true` on a `markdown` tab; up to 3 s late, and Orca's autosave can clear it before it shows.
- A forked chat has Orca's `GitFork` mark between the agent's icon and the title, as on Orca's own tab (user request 2026-12-22).
- Terminals (user decision 2026-12-22): the icon is always Orca's black tile (`GenericTerminalIcon`), in both themes; something running is a green play mark at the right, in the place of the status or age, and the tooltip names the program. Dropped: telling busy from idle by the icon (filled or outline, or coloured), since Orca's tab bar uses the tile for every terminal.
  - Only in a terminal without a known agent: the agent is itself a running program, and its status or age says more.
  - The mark needs proof of work, the close without a question needs proof of none; a failed check gives neither.
- Menu: `Rename` and `Close` for a chat and a terminal, `Close` for a browser tab. None for a file (a close could drop unsaved edits) or an unknown kind. No `Close` on a pinned tab, and neither item on a terminal without a handle.
- On hover a tab row shows a close cross where other rows show `…`; the menu opens by right click (or `Shift+F10`). The user chose the cross over `…` after seeing the live panel (2026-12-22). A tab without `Close` in its menu has no cross.
- Closing, by the cross or the menu, asks first for a chat that works or waits, and for a terminal unless Orca proves nothing runs in any of its panes (user decision 2026-12-22; it asked for every terminal before).
  - The check (`tab.activity`) runs at the click, not in the poll, and the question names the program. A failed check asks too.
  - Closing a busy terminal is not forbidden on purpose: a hung program could then not be closed from the tree.
- The filter does not look at tab titles (user decision): it stays a filter of projects and branches. So a filter opens folders but not tabs.
