# The right-click menu

What the menu of a row holds and why. The look of the new-tab menu and its flyout, and the Orca sources to compare with, are in `menu-look.md`. Rows are in `tree.md`, submenus and where a flyout opens in `submenus.md`, the form of `Edit Details…` in `edit-details.md`, `Open in` in `open-in.md`, `Parent & Children` in `parent-menu.md`, how several workspaces are selected in `selection.md`, the menu of the header's `+` in `add-menu.md`, the gear window in `display-options.md`, the generated icons in `icons.md`.

## Workspace items from Orca's own menu (user request 2026-12-26)

- Only on rows that open a workspace: a project that only folds has none of them. Order, with a line between groups: the plugin's own items; `Sleep`, read mark, mute; `Edit Details…`, `Pin`, `Move to Status`; `Show Window`, `Open in New Window`, `Move to Window`, `Open in`; `Open in Finder` and the copies; `Parent & Children`; the red items last.
- `Pin`/`Unpin` is Orca's pin; the plugin's `Favorites` is separate, and neither changes the other. `Mute Notifications`/`Unmute Notifications` has Orca's icons, unlike those of the read mark. The tree shows neither state. The calls: `workspace-calls.md`.
- `Sleep` closes what is open in the workspace, without a question, as in Orca. Absent on another host (not tried there). The call: `sleep.md`.
  - With descendants: a submenu, `This Workspace` and `With Descendants (N)`. The worker finds them again at the click. Unread links leave the plain item.
  - Off when nothing is open: no live terminal, chat or page. What the panel cannot know (`Tabs` off or unreadable, no row in the tree) counts as open. A chat already asleep does too: the tab list does not tell it.
- `Move to Status` lists the columns of the person's Orca board in its order, with a dot at the one Orca shows the workspace under, stored or not (`board-status.md`).
  - Not `Group by: Status`, which is what the agents are doing. The tree does not show the board status.
  - Picking the marked one only closes the menu: Orca would store it on a workspace that has none.
  - Moves, of one workspace or several, wait for each other, so the last choice wins. A menu opened before a move ended may mark the old status, so there the marked one is sent too.
  - Plain labels, without Orca's coloured icons, as in the plugin's other submenus.
- The window items follow Orca's `window.destinations` (`windows.md`); the plugin does not work out by itself what is allowed. Absent on another host: the calls are sent with `hostId: "local"`.
  - `Show Window` only when a window other than the main one holds the workspace.
  - `Open in New Window` only when Orca allows it (`canOpenInNewWindow`).
  - `Move to Window` lists Orca's destinations by their labels and in their order, the main window among them when Orca offers it. Without destinations the item is absent.
  - A destination Orca marks as disabled stays in the list, dimmed, so the person sees that the window exists.
  - A refusal is told in the plugin's words, since Orca mostly gives only a code; an unknown code gets a general sentence.
- `Copy Name` copies the workspace's own name. A main checkout is labelled with its project's name, so the tree carries the other one as `name`.
- `Copy Auto-Name Error` stands only on a workspace whose automatic name failed, and copies Orca's text.
- What the items name is read when the menu opens (`workspace.menuState`), not with the tree, which is read every 5 s.
  - The menu waits for it at most 150 ms (`STATE_WAIT_MS`). After that, or on a failure, it opens without the items that need it, and with no message.
  - Nothing is inserted into an open menu: an item would move under the pointer.
  - A press, a key or leaving the panel meanwhile drops the menu that waits. The key does nothing else: `Enter` meant for the menu must not open the workspace. `Shift+F10` and the Menu key start the menu again.
  - One request for all parts. A part Orca did not give removes only its own items.

## `Copy Path` and `Open in Finder` of a workspace (user request 2026-12-25)

- On every project and worktree row, between separators (user request 2026-12-25). A folding project row gives its main checkout's folder.
- `Open in Finder` selects the folder in its parent (`open -R`, `src/reveal.ts`), as Orca's `Open in` → Finder does (`showItemInFolder` in `app.asar`, read 2026-12-25). Absent for a workspace on another host.

## `Remove Project from Orca` (2026-12-26)

Red, last on a project row, also one that only folds. Absent on another host: `repo.rm` was not tried there.

- What `repo.rm` does (tried live 2026-12-26, Orca 1.4.323, throwaway repository): the repository, its untracked files and its linked worktrees stay on disk and in git; the project's running terminals are stopped. It took 0.3 s. An unknown project is refused: `repo_not_found`. The question says both what stays and what stops.
- A failed call has no fallback. `orca project setup-delete` also removes a project, but takes a setup id and without `--force` refuses while the project has open terminals or saved workspace details (`--help`, Orca 1.4.323, 2026-12-26; not tried live).
- After a timeout or a connection lost midway (`mayHaveHappened` in `src/orca-link.ts`) Orca may still be removing it: the call is not repeated, the tree is read again and the message says so.
- The project's saved settings (favorites, group, order, `Hidden`) stay, as for any project that leaves the tree (`decisions.md`, `Rejected`).

## Several workspaces (user request 2026-12-26)

The menu of a selection, in the order of a row's own menu and with Orca's words. How workspaces are selected, `Sleep N Workspaces` and `Move Statuses To`: `selection.md`. The calls: `workspace-calls.md`, `Several workspaces`.

- `Open N Workspaces in New Window` makes one window for all by one call. It counts those on this Mac that can have a window, also one alone in its own, which Orca denies another (`canOpenInNewWindow`). Absent when it would only swap that window for a new one.
- `Show Window` and `Move to Main Window` stand in its place when one window, not the main one, holds all. With one elsewhere or on another host they are absent.
  - A child without a claim of its own leaves with its parent. When its parent is not selected, Orca keeps the child there, and the message says so.
- `Remove from Parent` is there when one of them has a parent, also one that is gone, and asks Orca only for those. A failure does not stop the rest.
- `Delete N Workspaces` counts what `Delete` of a single row can take, so no main checkouts; off at 0.
  - Only the selected ones go: the question names them, and those under them that stay. `Delete with Descendants…` is the item for a whole family.
  - Selected children before selected parents, one request each. It stops, reports and offers `Force Delete` for one workspace as `Delete with Descendants…` does (`delete-descendants.md`).
  - Absent when Orca did not tell in time what is under each: neither the order nor what stays is known. `Delete` of a single row still works then.
  - The family is not read again after the question: only the named workspaces go, whatever has changed.
- After each action the tree is read again, and a workspace that is gone leaves the selection with its row.

## `Delete with Descendants…`

In place of `Delete` for a workspace with others under it: `delete-descendants.md`.

## `New Child Worktree…` (user request 2026-12-26)

First in `Parent & Children`, on git worktrees and main checkouts on this Mac. A form of the plugin's own with only a name: Orca's window cannot be opened with a parent chosen. The call: `workspace-calls.md`, `Child worktree`.

- It needs no menu state (`git` in the tree), so it stays when the links are unread.
- The child starts from the parent's branch. It is opened when ready, also if the form was closed meanwhile; a message of another action under the tree then stays.
- A failure keeps the form and the name; after a timeout only the person tries again.
- A child Orca created without recording its parent or running the setup is opened too, and Orca's warning is shown under the tree.
