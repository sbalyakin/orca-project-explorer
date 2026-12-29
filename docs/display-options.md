# Display options

The settings of the gear window and of the `Project settings` window, and what each does. Rows and the checks for a changed tree are in `tree.md`; the `Sort by` list is in `sorting.md`; the `Details` setting is in `details.md`. Moved here from `menu.md` on 2026-11-19; facts keep their dates. Nothing here is checked on the live panel unless it says so.

## Adding a setting

Add its key to `DisplayOptions`, a title to `SETTING_TITLES` (`display.ts`; the compiler asks for it), a `###` heading below whose text is the title in backticks (`docs.test.ts` fails without it), and make `parseDisplay` handle old stored values.

## The window

The toolbar gear (to the right of the filter field, since options apply to both `Favorites` and `Projects`) opens a popover titled `Display options` (`src/panel/options-menu.ts`), drawn after Orca's "Workspace options". Not compared pixel by pixel. The user checked the `Title` mode live on 2026-11-18 and it works.

- 2026-12-23, user request: `Group by`, `Folders` and `Tree guides` moved out of the gear into a `Project settings` popover (`buildProjectsMenu`) under a `SlidersHorizontal` button in the `Projects` header, shown only on header hover or keyboard focus; `Sort by` lives in the same window. `Tab` walks either window and closes it only when it would leave. Both popovers share `display:v1`.
- Every setting is Orca's segmented control: `SidebarGroupByToggle.tsx` (`ToggleGroup` outline, `sm`, `h-6`, `text-[10px]`, selected `bg-foreground/10 font-semibold`) in a `px-2 pt-0.5 pb-1` box under a `MENU_LABEL_CLASS` label (`ui/menu-item.ts`, `text-2xs` = 11px per `assets/main.css`). Full names are the tooltip and `aria-label`. The window stays open after a pick, as Orca's does.
- A submenu design (one row with a value and a flyout) was tried and replaced at the user's request, so `menu.ts` has no flyout extension for it.
- In a panel lower than the window, either window scrolls inside (2026-12-28). Not checked on the live panel.
- Storage: `orca.storage` key `display:v1` (`parseDisplay`, `display.ts`); an unknown value gives the setting's default. Titles come from `SETTING_TITLES`.

### `Group by`

2026-11-18, user request; first section, `GroupMode`, stored as `group`, default `None` (was `Folder` until 2026-12-16, user request). Not checked on the live panel.

- `None`: flat list by name. `Folder`: the worker's tree. `Status`: sections `Permission`, `Failed`, `Unread`, `Working`, `Monitoring`, `Idle` by the strongest `Attention` in each project, empty ones hidden, projects by name.
- The panel regroups the worker's tree in `groupTree` (`grouping.ts`); the worker is untouched. Worktrees stay under their project in every mode.
- A section is a `group` node with `section: true`, drawn `title count chevron` (chevron right folded, down open; no folder mark, no status dot). Its folded state is in `collapsed` under `status:<level>`. 10px of margin separates sections.
- The filter never matches a section by its title (`filterNodes`), only the projects below it.
- In `None` and `Status` the folders above a project go into its tooltip (`folder`, set by `groupTree`).
- `Folders` and `Tree guides` show only for `Folder`; guides are also forced off in the other modes.
- Board status (`todo`, `in-review`) is not used (see `agent-status.md`).

### `Folders`

2026-11-18, user request: what marks a group row. Segments `None`, `Arrows` (default), `Icons`, `Both` (`FolderMark`). It only touches group rows.

- A hidden chevron or icon leaves no cell (user request 2026-11-18), so the folder's name moves left: `Arrows` and `Icons` by one cell, `None` by two.
- The indent per level is 20 for folders and projects in every mode (`INDENT` in `layout.ts`, user 2026-11-18), with no extra pull for projects in `None` (a 12 px pull was tried and dropped by the user).
- Not checked: `Both`, `Arrows`, `Icons` on the live panel (see `tree.md`, `Before you change it`).

### `Tree guides`

`none` (default), `subtle`, `visible`: a vertical line through the indent of each ancestor level (`.guide`, `pointer-events: none`). Read from code, not checked on the live panel.

- One line per ancestor level at `GUIDE_CENTER` (8 px) under that ancestor's first mark, so lines of touching rows join up (`layout.ts`).
- The 8 px assumes every ancestor has a 16 px mark cell. With `Folders: None` there is no cell, so the line may fall under empty space; open question.

### `Density`

`compact` / `comfort` (label `Normal`) / `spacious` set the row height through `--row-height` on `.tree[data-density]` in `src/panel/style.ts`: 24 / 28 / 32 px (2026-11-18). The old fixed 24 px is `compact`; the default is `comfort` (28 px).

### `Project colour`

2026-12-28, user request: how a project's colour shows besides its icon, which keeps it in every value. Stored as `projectColor`: `icon` (default), `name`, `stripe`, `block`. Not checked on the live panel.

- The colour is the project's own (`Row.projectColor`), also for worktrees, tabs and a worktree alone in `Favorites`. An unknown colour draws nothing.
- Orca's default grey `#737373` shows only in the icon: no name colour, stripe or tint (user request 2026-12-28). It is the drawn colour that counts: a letters or lucide project left on `Automatic` is drawn in a palette colour (`host-data.md`) and has its marks.
- `Name`: the project's row, and the project's name after a favorite worktree, in shades per theme made as for a group's name (`groups.md`). The main checkout's row under its project keeps the plain colour: it is a workspace.
- `Stripe`: 3px in the row's left margin, so the open workspace's card, the selection ring and the hover do not cover it.
- `Block`: 10% of the colour under the row's own background. Without `isolation` on `.tree` the page's background would hide it.

### `Activity time`

`show` (default) / `hide` (`TimeMode`, 2026-11-19, user request): drawn as a switch row (`role="switch"`, like Orca's Filters) rather than segments. Toggles the age at the right of a workspace row (`now`, `5m`, `1d`; see `tree.md`). `hide` draws no `.age`, so the `…` slot is back in the row's flow. Not checked on the live panel.

### `Activity animation`

`show` (default) / `hide` (`wave`, 2026-12-23, user request): a switch row like `Activity time`. The wave over the name of a row whose agent works (`tree.md`, `timing.md`). Off, the spinner stays and still turns in 15 steps a second.

### `Cache timer`

`show` (default) / `hide` (`cacheTimer`, 2026-12-28, user request): a switch row. `hide` draws no timer whatever Orca's own setting says; with Orca's off there is none either way. See `tab-marks.md`, `Cache timer`.

### `Tabs`

`show` (default since 2026-12-22, user request; `hide` before) / `hide` (`TabsMode`): a switch row like `Activity time`. `show` lists each workspace's open tabs under its row (`tab-rows.md`; data and polling in `tabs.md`). `hide` sends no `tabs.load` at all. The whole display object is saved at once, so anyone who changed any option while the default was `hide` keeps `hide`. The ages on tab rows follow `Activity time`. Not checked on the live panel.

A line separates `Tabs` and its switches from the settings above, as between the sections of Orca's window (2026-12-23, user request). The four switches below stand under `Tabs` and show only while it is on (2026-12-23, user request). Each is `show` (default) / `hide`. They only filter what is drawn: hidden tabs are still read, so a switch applies at once and chat marks stay right. A workspace whose tabs are all hidden does not fold. Not checked on the live panel.

### `Tab icons`

The icon before the title of every tab, whatever its kind (only chats at first; widened the same day, user request). Hidden, it leaves no cell, so the title moves left, as with `Folders`. The tooltip keeps the icon; the pin, fork and git marks stay.

### `Terminal tabs`

Also hides terminals with an agent in them; the agent's status still shows on the workspace's row.

### `Browser tabs`

### `File tabs`

Files and diffs. Tabs of an unknown kind have no switch and always show.
