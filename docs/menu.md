# The right-click menu

What the menu of a row holds and why. The look of the new-tab menu and its flyout, and the Orca sources to compare with, are in `menu-look.md`. Rows are in `tree.md`, submenus and where a flyout opens in `submenus.md`, the form of `Edit Details…` in `edit-details.md`, `Parent & Children` in `parent-menu.md`, the menu of several workspaces in `selection.md`, the menu of the header's `+` in `add-menu.md`, the gear window in `display-options.md`, the generated icons in `icons.md`.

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

## `Delete with Descendants…` (user request 2026-12-26)

In place of `Delete` for a workspace with others under it in Orca. Without descendants, on another host, or when the links could not be read the item is `Delete`, which takes only that workspace; after unread links its question says that others may be under it and stay. The calls: `workspace-calls.md`, `Deletion`.

- The question names every workspace that goes, and those under it that stay: main checkouts and workspaces on another host, with all under the latter. A linked worktree under a main checkout goes. With only such descendants the item is the same, and the question says that they stay.
- The worker reads the family again before the first deletion. When it differs, nothing is deleted and the question comes back with the new list: the person agreed to other names.
- From the deepest child up, one request each, so that a stop never leaves a child without its parent. It stops at the first refusal, unlike `Sleep`: a parent must not go before a child that stayed.
- The message names what was deleted, what remains and the reason; after a timeout also what may remain. Nothing is repeated, and the tree is read again.
- Known limit: the panel sends the requests, and Orca may close a hidden panel (`platform.md`). A long deletion can then end after the workspace being deleted, without a message. The rest stays and the item can be chosen again. Not saved and resumed: a deletion must not go on without the person seeing it.
- Changed files: the same message with `Force Delete`, for that one workspace only. The rest stays after it, since the person agreed to force for one; the item can be chosen again. Orca too offers force only for refusals it recognises (`canForceDelete`, bundle `delete-worktree-failure-toast-*.js`, checked 2026-12-09).

## `Open in` (user request 2026-12-26)

A submenu with the applications of Orca's own settings, by label and in Orca's order. Where the list comes from and how their commands are run: `open-in.md`.

- After the window items, in the group above `Open in Finder`, which stays a top-level item: the plugin had it there first. Orca keeps Finder inside its submenu, and has `Customize apps...` there, which is out of scope here.
- Absent without applications, when the list cannot be read, and on another host.
- The panel gets ids and labels and sends back an id with the workspace. The worker reads the command and the folder itself, so the panel cannot make it run anything else.
- An application that does not start or fails at once gives a message with its name.
