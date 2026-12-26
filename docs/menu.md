# The right-click menu

It copies Orca's new-tab menu (search, icon row, agent rows with a chevron segment, setup flyout). Checked against a screenshot of Orca 1.4.261 on 2026-11-17 (installed now: 1.4.321). Rows are in `tree.md`, the gear window in `display-options.md`, the generated icons in `icons.md`.

## Orca sources to compare with

Under `~/Space/Development/_external/orca/src/renderer/src/components` (a checkout at `v1.4.261`, behind the installed app; see `dev-env.md`, `Machine environment`):

- `tab-bar/create-menu/TabBarCreateRow.tsx` and `TabBarCreateRowIcons.tsx`: the search field, icon row, separators.
- `agent/AgentLaunchPickerMenuRow.tsx` and `AgentLaunchSetupSubmenu.tsx`: the agent row and its chevron segment (hover opens, click opens, `Right` opens, `Left` and `Escape` close).
- `agent/AgentLaunchSetupPanel.tsx` and `AgentLaunchSetupFooter.tsx`: the flyout (search, list, levels, prompt, buttons).
- `ui/menu-item.ts`, `ui/menu-surface.ts`, `ui/command.tsx`, `ui/button.tsx`, `ui/toggle.tsx`: the Tailwind classes behind every size, radius and state.
- Agent icons: `agent/icons/AgentIcon.tsx`, `agent-icon-glyphs.tsx`, `agent-favicon-assets.ts`, `status-bar/accounts/provider-icons.tsx`.

## Where the code and the screen disagree

- The source gives the model rows and the search field `h-9`; the screenshot shows about 30 px rows and a 40 px field. The plugin follows the screenshot. If Orca is updated, re-measure before trusting either.
- The composer box below the levels has no top border on screen although the source has one; the plugin follows the screen.

## Highlights in dark themes

The agent row (the split variant, `ui/menu-item.ts:81`), the model row (`ui/command.tsx`), the effort toggle and `Button` hover all use `--accent`, so the plugin uses `--orca-accent` too. In some dark themes (the user's, 2026-11-17) that is nearly the menu's colour, and Orca's own menu looks the same. A stronger white overlay was tried and reverted at the user's request: match Orca, not the contrast. Only `white/14` rows (`ROW_FOCUS`, the icon buttons) are a different Orca variant.

## Not reproducible with the plugin API

Browser and new-file icons, the gear, `Agent settings...`, row shortcut hints (`Cmd+Alt+T`), `No chat on this host`, and `/` and `@` in the prompt (the real one is Orca's chat composer). The panel's tooltips copy `ui/tooltip.tsx` (inverted bubble, arrow, 600 ms delay; `src/panel/tooltip.ts`, opt in with `data-tip`). They have no shortcut chips, since the panel has no shortcuts (checked live 2026-11-17: the bubble opens under the fold button, since there is no room above; not compared pixel by pixel). `pointerenter` fires inside the panel iframe (checked 2026-11-17).

## Flyout placement

A plugin cannot draw outside its frame. `placeFlyout` in `src/panel/menu.ts` (arithmetic in `flyout.ts`, tested) puts the flyout right of the menu, else left, else over it at the panel edge (Orca does the same in a narrow window). It tracks its own height as the list loads.

Menu 288 px + flyout 416 px do not fit side by side in the usual sidebar, so "over it" is the common case (checked live 2026-11-17 at about 630 px). Then (`flyoutCovers`) two things differ from Orca on purpose (user request 2026-11-17): hovering the chevron does not open the flyout, since it would hide the menu under the pointer; and the flyout's search field starts with a back arrow instead of the magnifier, the only way back for a mouse (a click outside closes everything).

## `Copy Path` and `Open in Finder` of a workspace (user request 2026-12-25)

- On every project and worktree row, between separators (user request 2026-12-25). A folding project row gives its main checkout's folder.
- `Open in Finder` selects the folder in its parent (`open -R`, `src/reveal.ts`), as Orca's `Open in` → Finder does (`showItemInFolder` in `app.asar`, read 2026-12-25). Absent for a workspace on another host.

## `Remove Project from Orca` (2026-12-26)

Red, last on a project row, also one that only folds. Absent on another host: `repo.rm` was not tried there.

- What `repo.rm` does (tried live 2026-12-26, Orca 1.4.323, throwaway repository): the repository, its untracked files and its linked worktrees stay on disk and in git; the project's running terminals are stopped. It took 0.3 s. An unknown project is refused: `repo_not_found`. The question says both what stays and what stops.
- A failed call has no fallback. `orca project setup-delete` also removes a project, but takes a setup id and without `--force` refuses while the project has open terminals or saved workspace details (`--help`, Orca 1.4.323, 2026-12-26; not tried live).
- After a timeout or a connection lost midway (`mayHaveHappened` in `src/orca-link.ts`) Orca may still be removing it: the call is not repeated, the tree is read again and the message says so.
- The project's saved settings (favorites, group, order, `Hidden`) stay, as for any project that leaves the tree (`decisions.md`, `Rejected`).

## The `Move to group` submenu (2026-12-10)

Copies Orca's own project-menu submenu (user request with a screenshot, 2026-12-10). Not checked live yet.

- Opens on mouse hover over `Move to group` (`pointermove`, as the agent chevron), on click, `Enter` and `Right`. `Left` and `Escape` close it and return focus to the item. Opened by hover it takes no focus; a click or key then moves focus into it.
- Width: its content (`.popover.submenu`, `max-content`; `fitFlyoutWidth`), not the agent flyout's 416 px, so it usually fits right of the menu. Same `placeFlyout` rules and top as the agent flyout.
- When it would still cover the menu (`flyoutCovers` with the measured width), hover does not open it and it gets a `Back` row on top, as the agent flyout's back arrow.
- Rows are plain group names, no icon. The item shows a right chevron and keeps the hover wash (`.menu-item.open`) while the submenu is open.
- Entering another item of the menu closes it after 250 ms (`SUBMENU_GRACE_MS`, `row-menus.ts`) unless the pointer is then over the submenu, so a diagonal path across the next item keeps it open.

## The `New group` form (2026-12-10)

`buildEditForm` in `menu.ts` with `color` set. Not checked live yet. A group's `Rename` is the same form without colours, as a tab's; its colour is picked in the menu (`groups.md`).

- Opened by `New group from project` and the create-group drop onto a project row (title `New group`, button `Create`, `None` preselected).
- Below `Name`: a `Color` label and the swatches of the `Tab Color` row (`TAB_COLORS`, `None` first).
- A `radiogroup` of `radio` buttons (`aria-checked`, `aria-label` = colour name) with a roving tab stop on the selected swatch. Left/Right move the selection (wrapping). A click only selects; `Create` or Enter (also on a swatch) saves name and colour; Escape closes and changes nothing.
- Tab / Shift+Tab cycle name field -> selected swatch -> `Create` (skipped while disabled) and never close the form. The forms without `color` close on Tab.

## The `+` menu (2026-11-18)

The header `+` opens a two-item menu (`showAddMenu`, `row-menus.ts`): `Create new workspace` (Orca's own window, which picks the project itself) and `Create new tab`. The second replaces it with the workspace menu plus a project field above the agent search (`buildMainMenu({ project })`, list in `project-picker.ts`).

- The field's project is the open workspace's, else the selected row's, else none. With none, the terminal, open and agent items are off until one is picked.
- The target is the project's main checkout (`projectsOf` in `rows.ts`); linked worktrees are not listed (user decision). The list is a flyout like the model list, so it follows `placeFlyout` and has the same back arrow when it covers the menu.
- Checked live 2026-11-18: both menus open, the filter narrows the list, picking a project enables the items. No tab was launched during the check.

## The gear

The Display options window is in `display-options.md`.
