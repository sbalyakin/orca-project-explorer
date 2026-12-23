# Sorting

The `Sort by` list and the manual order. Split from `display-options.md` on 2026-12-15 when that file passed 8 KB; facts keep their dates.

## Sort list

2026-12-23, user request: the `Sort by` list is a section of the `Project settings` window (`sortSection`, `options-menu.ts`; see `display-options.md`). The separate `ArrowUpDown` header button and its menu (2026-11-19) were dropped. The choice is stored in `display:v1` as `sort` (`SortMode`, default `name`) and `sortDir` (`SortDirection`, default `asc` for `name`, `desc` for `recent` and `status`). The old separate menu was checked on the live panel 2026-11-19; the list inside `Project settings` is not checked.

- Items `Name`, `Recent`, `Status`, `Manual`. Picking an inactive item applies its default direction; clicking an active directional item toggles `asc` / `desc` (`ArrowUp` / `ArrowDown` on the right) and keeps the window open.
- `Name`: alphabetical by label (`Intl.Collator`), reversed in `desc`.
- `Recent`: by `activeAt` (`lastActivityAt`; max across a project's worktrees); rows without `activeAt` always stay last by `Name`, even in `asc`.
- `Status`: by strongest `Attention` (`permission` → `failed` → `unread` → `working` → `monitoring` → `none`, reversed in `asc`), ties broken by `Recent` (`desc`), then `Name`.
- `Manual` (2026-11-19, user request): drag-and-drop project rows within their current container (folders stay above projects alphabetically; worktrees stay alphabetical; a drop on a worktree or tab row goes after its project (2026-12-23, ignored before); a drop that would leave the project in its place draws no line and saves nothing (`dropMovesNothing`, user request 2026-12-24); dragging is disabled while a filter is active; in `Group by: None`, dragging a project into or out of a user group also works in every other sort mode without writing `manualOrder`). No direction arrow or toggle. Stored in `orca.storage` under `manualOrder:v1` as two buckets: `folder` for `Folder` grouping and `flat` shared by `None` and `Status`. Unseen projects fall to the end alphabetically; projects absent from the tree keep their saved place (why: `decisions.md`). `Reset manual order` (with `ListX` icon) always appears under a separator in the `Sort by` list, disabled when the current bucket has no saved order, and clears that bucket at once. Checked live by the user 2026-11-19 (the always-visible `Reset manual order` item not re-checked).
- In `Folder` mode, folders stay above projects in alphabetical order; projects inside each folder and linked worktrees inside each project are sorted by the active rule (except `Manual`, where linked worktrees stay alphabetical), while `primary` always stays first (user request 2026-11-24).
