# Submenus (`Move to group`, 2026-12-10; `Sleep`, `Move to Status`, `Move to Window`, `Open in` and `Parent & Children`, 2026-12-26)

The menu itself is in `menu.md`.

## Flyout placement

A plugin cannot draw outside its frame. `placeFlyout` in `src/panel/menu.ts` (arithmetic in `flyout.ts`, tested) puts the flyout right of the menu, else left, else over it at the panel edge (Orca does the same in a narrow window). It tracks its own height as the list loads.

Menu 288 px + flyout 416 px do not fit side by side in the usual sidebar, so "over it" is the common case (checked live 2026-11-17 at about 630 px). Then (`flyoutCovers`) two things differ from Orca on purpose (user request 2026-11-17): hovering the chevron does not open the flyout, since it would hide the menu under the pointer; and the flyout's search field starts with a back arrow instead of the magnifier, the only way back for a mouse (a click outside closes everything).

## How a submenu works

Copies Orca's own project-menu submenu (user request with a screenshot, 2026-12-10). Not checked live yet. One function serves every submenu, `addSubmenus` in `src/panel/menu.ts` (2026-12-26): an item of `buildPlainMenu` with a list in place of its action gets one. No product submenu has a line between its entries yet; `scripts/submenu-fixture.mjs` shows one to `scripts/menu-scenario.mjs`, together with marked and disabled entries and two submenus side by side.

- Opens on mouse hover over its item (`pointermove`, as the agent chevron), on click, `Enter` and `Right`. `Left` and `Escape` close it and return focus to its item, also when the focus is on another item of the menu. Opened by hover it takes no focus; a click or key then moves focus into it. `Enter` held down opens it and picks nothing: only a new press picks.
- Width: its content (`.popover.submenu`, `max-content`; `fitFlyoutWidth`), not the agent flyout's 416 px, so it usually fits right of the menu. Same `placeFlyout` rules and top as the agent flyout.
- When it would still cover the menu (`flyoutCovers` with the measured width), hover does not open it and it gets a `Back` row on top, as the agent flyout's back arrow.
- An entry can open a list in place of the submenu (`Set Parent Worktree…`), as the project list opens beside its field. While it is open, hover over the menu opens no submenu, which would take the list away; a click does.
- With every entry disabled the submenu still opens, unlike Orca's `Sleep`, so the person sees what is off.
- The rows are plain names, no icon. The item shows a right chevron and keeps the hover wash (`.menu-item.open`) while the submenu is open.
- Entering another item of the menu closes it after 250 ms (`SUBMENU_GRACE_MS`, `menu.ts`) unless the pointer is then over the submenu or its item, so a diagonal path across the next item keeps it open. If the submenu had the focus, its item gets it back. The item of another submenu waits the same time before it opens its own; a click or a key switches at once.
