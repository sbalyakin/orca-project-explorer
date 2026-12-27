# Several workspaces (user request 2026-12-26)

How several workspaces are selected, and their menu. The menu of one: `menu.md`.

- Cmd-click takes a workspace into the selection or out of it. Shift-click selects from the row last clicked without Shift, in place of the old selection, as Orca's own list does (read in 1.4.323). Neither opens or folds anything, also on a row that cannot be selected.
- The selection (`src/panel/selection.ts`) holds workspace ids, so a workspace shown twice is selected in both rows and counts once. It is not saved. Only a workspace with a row on screen can be in it: an action must not touch what the person does not see.
- A plain click in the list, `Enter`, `Escape`, the start of a drag, and the menu of any other row end it. So does the menu of the only selected workspace. `Escape` in an open menu closes only the menu, and the menu's actions keep the selection.
- `.selected` in the code is another thing: the row of the keys, which has no look. `aria-selected` is the selection; the row of the keys is told by `aria-activedescendant`.
- Look: a grey wash and a ring in `--orca-ring`, Orca's idea for its selected cards but stronger, laid over the hover and the open workspace's card so that both still show. With open tabs the wash and the ring take them in (user report 2026-12-27): tab rows get `in-chosen`, each draws its slice. In the dark theme the ring is thicker and in the text colour: `--orca-ring` (`#737373` there) looked the same as the open card's border (2026-12-27).
- The menu of two or more opens by the right click, `…` and `Shift+F10`, with Orca's words and only what makes sense for all:
  - `Sleep N Workspaces` counts those on this Mac with something open, by the rule of `Sleep` in `menu.md`; off at 0, absent when none is on this Mac. Never the descendants: they are not selected.
  - `Move Statuses To` marks a status only when all share it. Workspaces already there are passed over.
  - The window items and `Remove from Parent`: `menu.md`, `Several workspaces`.
  - One after another; a failure does not stop the rest, and one message names all that failed. Only a new window differs: one call for all.
  - With nothing to offer (only other hosts and no answer from Orca) no menu opens, and a message says that the statuses could not be read.
