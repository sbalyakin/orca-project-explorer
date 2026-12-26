# The right-click menu

What the menu of a row holds and why. The look of the new-tab menu and its flyout, and the Orca sources to compare with, are in `menu-look.md`. Rows are in `tree.md`, submenus and where a flyout opens in `submenus.md`, the menu of the header's `+` in `add-menu.md`, the gear window in `display-options.md`, the generated icons in `icons.md`.

## Workspace items from Orca's own menu (user request 2026-12-26)

- Only on rows that open a workspace: a project that only folds has none of them. Order, with a line between groups: the plugin's own items; `Sleep`, read mark, mute; `Edit Details…`, `Pin`, `Move to Status`; `Show Window`, `Open in New Window`, `Move to Window`, `Open in`; `Open in Finder` and the copies; the red items last.
- `Pin`/`Unpin` is Orca's pin; the plugin's `Favorites` is separate, and neither changes the other. `Mute Notifications`/`Unmute Notifications` has Orca's icons, unlike those of the read mark. The tree shows neither state. The calls: `workspace-calls.md`.
- `Sleep` closes what is open in the workspace, without a question, as in Orca. Absent on another host (not tried there).
  - With descendants: a submenu, `This Workspace` and `With Descendants (N)`. The worker finds them again at the click. Unread links leave the plain item.
  - Off when nothing is open: no live terminal, chat or page. What the panel cannot know (`Tabs` off or unreadable, no row in the tree) counts as open. A chat already asleep does too: the tab list does not tell it.
- `Move to Status` lists the columns of the person's Orca board in its order, with a dot at the one Orca shows the workspace under, stored or not (`workspace-calls.md`, `Board status`).
  - Not `Group by: Status`, which is what the agents are doing. The tree does not show the board status.
  - Picking the marked one only closes the menu: Orca would store it on a workspace that has none.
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

## `Edit Details…` (2026-12-26)

Fields: name, comment, GitHub issue, GitHub pull request. The calls: `workspace-calls.md`.

- No name on a main checkout: its row draws the project's name, so a rename would not show. No links on a folder workspace (`folder:` and `::workspace:`): Orca refuses them on the first.
- A field whose present value Orca did not give is absent, else saving could wipe a value the person never saw. The name comes from the tree, so a linked worktree always has it. Without any field there is no item.
- Only changed fields are sent: the name first, then the rest in one command, so only the name can be saved alone. Then the message says `Saved: name. Failed: …`, and another `Save` sends only the rest.
- A failure keeps the form open. If it was closed meanwhile, the reason goes under the tree. A failed change may still have reached Orca, so the next `Save` sends its field even with the old value typed back.
- Leaving the panel, resizing it or a new theme does not close the form, unlike a menu (`holdsText`): the person may go to copy a number, and the typed text must stay. After a resize it moves back into view. `Esc` and a press elsewhere in the panel close it.
  - Nor does a question that comes with a late answer (a delete refused over changed files, a tab with unsaved edits, a busy terminal). It is not asked: nothing is deleted or closed, the reason (no file list) goes under the tree, and the person can repeat it after the form.

## `Copy Path` and `Open in Finder` of a workspace (user request 2026-12-25)

- On every project and worktree row, between separators (user request 2026-12-25). A folding project row gives its main checkout's folder.
- `Open in Finder` selects the folder in its parent (`open -R`, `src/reveal.ts`), as Orca's `Open in` → Finder does (`showItemInFolder` in `app.asar`, read 2026-12-25). Absent for a workspace on another host.

## `Remove Project from Orca` (2026-12-26)

Red, last on a project row, also one that only folds. Absent on another host: `repo.rm` was not tried there.

- What `repo.rm` does (tried live 2026-12-26, Orca 1.4.323, throwaway repository): the repository, its untracked files and its linked worktrees stay on disk and in git; the project's running terminals are stopped. It took 0.3 s. An unknown project is refused: `repo_not_found`. The question says both what stays and what stops.
- A failed call has no fallback. `orca project setup-delete` also removes a project, but takes a setup id and without `--force` refuses while the project has open terminals or saved workspace details (`--help`, Orca 1.4.323, 2026-12-26; not tried live).
- After a timeout or a connection lost midway (`mayHaveHappened` in `src/orca-link.ts`) Orca may still be removing it: the call is not repeated, the tree is read again and the message says so.
- The project's saved settings (favorites, group, order, `Hidden`) stay, as for any project that leaves the tree (`decisions.md`, `Rejected`).

## `Open in` (user request 2026-12-26)

A submenu with the applications of Orca's own settings, by label and in Orca's order. Where the list comes from and how their commands are run: `open-in.md`.

- After the window items, in the group above `Open in Finder`, which stays a top-level item: the plugin had it there first. Orca keeps Finder inside its submenu, and has `Customize apps...` there, which is out of scope here.
- Absent without applications, when the list cannot be read, and on another host.
- The panel gets ids and labels and sends back an id with the workspace. The worker reads the command and the folder itself, so the panel cannot make it run anything else.
- An application that does not start or fails at once gives a message with its name.
