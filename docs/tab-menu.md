# A tab row's menu, cross and the filter

The rows themselves are in `tab-rows.md`; the calls behind the menu items in `tab-calls.md`; what is asked before a close in `tab-close.md`.

- Menu: `Rename` and `Close` for a chat and a terminal, `Close` for a browser or file tab (file: user request 2026-12-23). None for an unknown kind. Neither item on a terminal without a handle.
  - Also (user request 2026-12-24): `Pin`/`Unpin` on every known kind; `Mark Read`/`Mark Unread`, `Copy Tab ID` (named as in Orca's tab bar) and `Copy Session ID` (the agent's own session) on an agent's tab.
    - `Mark Read`/`Mark Unread` only once the agent's turn is over: the implementer's choice, kept by default, not a user decision. Orca offers it a bit wider, e.g. while the agent waits; here the dot itself needs `done`.
    - `Copy Tab ID` gives the text of Orca's own item. For a chat that is the window's tab id, `structured-agent-session-<session id>`, not the `agent-session:<session id>` of the tab list. 3 of 26 chats in the profile database had another window id (2026-12-24), so there the text differs; Orca's CLI finds the tab by either prefix and by the `orcaSessionId` line.
    - In a split terminal both copies work whichever pane has the agent. `Copy Session ID` looks in other panes only when the shown one has no agent: a shown agent without an ID yet gives an error, not another agent's ID.
  - Groups and their order follow the menu of Orca's own tab (user request 2026-12-24): `Open` (as in Orca's sidebar menu of an agent, same request), mark and pin; the two copies, apart from them (user request 2026-12-24); `Close`; `Rename` and the `Tab Color` row last.
  - `Continue in terminal` was left out: no single call for it (`tab-calls.md`).
- On hover a tab row shows a close cross where other rows show `…`; the menu opens by right click (or `Shift+F10`). The user chose the cross over `…` after seeing the live panel (2026-12-22). A tab without `Close` in its menu has no cross. The cross has no background under the pointer, unlike other buttons; only its colour changes (user request 2026-12-23).
- The filter does not look at tab titles (user decision): it stays a filter of projects and branches. So a filter opens folders but not tabs.
