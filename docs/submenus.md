# Submenus (`Move to group`, 2026-12-10; `Sleep`, 2026-12-26)

The menu itself is in `menu.md`, with the placement of its flyouts (`Flyout placement`).

Copies Orca's own project-menu submenu (user request with a screenshot, 2026-12-10). Not checked live yet. One function serves every submenu, `addSubmenus` in `src/panel/menu.ts` (2026-12-26): an item of `buildPlainMenu` with a list in place of its action gets one. No product menu has marked choices yet; `scripts/submenu-fixture.mjs` shows them, two submenus side by side and disabled entries to `scripts/menu-scenario.mjs`.

- Opens on mouse hover over its item (`pointermove`, as the agent chevron), on click, `Enter` and `Right`. `Left` and `Escape` close it and return focus to its item, also when the focus is on another item of the menu. Opened by hover it takes no focus; a click or key then moves focus into it. `Enter` held down opens it and picks nothing: only a new press picks.
- Width: its content (`.popover.submenu`, `max-content`; `fitFlyoutWidth`), not the agent flyout's 416 px, so it usually fits right of the menu. Same `placeFlyout` rules and top as the agent flyout.
- When it would still cover the menu (`flyoutCovers` with the measured width), hover does not open it and it gets a `Back` row on top, as the agent flyout's back arrow.
- With every entry disabled the submenu still opens, unlike Orca's `Sleep`, so the person sees what is off.
- The rows are plain names, no icon. The item shows a right chevron and keeps the hover wash (`.menu-item.open`) while the submenu is open.
- Entering another item of the menu closes it after 250 ms (`SUBMENU_GRACE_MS`, `menu.ts`) unless the pointer is then over the submenu or its item, so a diagonal path across the next item keeps it open. If the submenu had the focus, its item gets it back. The item of another submenu waits the same time before it opens its own; a click or a key switches at once.
