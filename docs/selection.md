# Several workspaces (user request 2026-12-26)

How several workspaces are selected, and their menu. The menu of one: `menu.md`.

- Cmd-click takes a workspace into the selection or out of it. Shift-click selects from the row last clicked without Shift, in place of the old selection, as Orca's own list does (read in 1.4.323). Neither opens or folds anything, also on a row that cannot be selected.
- The selection (`src/panel/selection.ts`) holds workspace ids, so a workspace shown twice is selected in both rows and counts once. It is not saved. Only a workspace with a row on screen can be in it: an action must not touch what the person does not see.
- A plain click in the list, `Enter`, `Escape`, the start of a drag, and the menu of any other row end it. So does the menu of the only selected workspace. `Escape` in an open menu closes only the menu, and the menu's actions keep the selection.
- `.selected` in the code is another thing: the row of the keys, which has no look. `aria-selected` is the selection; the row of the keys is told by `aria-activedescendant`.
- Look: a light blue wash and a 1px blue ring (user choice 2026-12-27, after trying the wash alone): a grey wash with a grey ring read as the open workspace's card. Laid over the hover and that card so that both still show. It is as large as the open workspace's card (user report 2026-12-27); only where it would touch another ring it is 2px short on that side, or the two made one thick line (user report 2026-12-27). The open workspace, selected, shows the blue ring over its card's fill, with no blue wash and no card ring (user choice 2026-12-27, of five drawn variants). That fill gets 8% of the card's border colour: the user's theme's own wash could not be seen (user report 2026-12-27). With open tabs both take them in: tab rows get `in-chosen`, each draws its slice. Turned down: a left bar, a check in place of the icon, a dashed ring, solid blue.
- The menu of two or more opens by the right click, `…` and `Shift+F10`, with Orca's words and only what makes sense for all:
  - `Sleep N Workspaces` counts those on this Mac with something open, by the rule of `Sleep` in `menu.md`; off at 0, absent when none is on this Mac. Never the descendants: they are not selected.
  - `Move Statuses To` marks a status only when all share it. Workspaces already there are passed over.
  - The window items and `Remove from Parent`: `menu.md`, `Several workspaces`.
  - One after another; a failure does not stop the rest, and one message names all that failed. Only a new window differs: one call for all.
  - With nothing to offer (only other hosts and no answer from Orca) no menu opens, and a message says that the statuses could not be read.
