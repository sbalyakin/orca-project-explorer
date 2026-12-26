# The look of the new-tab menu and its flyout

It copies Orca's new-tab menu (search, icon row, agent rows with a chevron segment, setup flyout). Checked against a screenshot of Orca 1.4.261 on 2026-11-17. The items of a row's menu are in `menu.md`; where a flyout opens is in `submenus.md`.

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
