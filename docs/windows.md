# Moving a workspace between Orca's windows

The internal calls behind `Show Window`, `Open in New Window` and `Move to Window` (`src/workspace-calls.ts`). When each item is present: `menu.md`. The other calls on a workspace, and its ids: `workspace-calls.md`. Everything here was tried on the live Orca 1.4.323 on 2026-12-26 with throwaway workspaces, unless a line says otherwise.

The item in every call: `{kind: "workspace", hostId: "local", workspaceKey}`, the key being the `worktree.list` id or `folder:<uuid>`. A window's key is `main` or a uuid.

- `window.destinations` `{item}` → `{currentOwnerWindowKey, canOpenInNewWindow, destinations: [{kind, windowKey, label, action, releaseWindowKey?, disabled?}]}`. `action` is `claim` or `release`; `disabled: true` is only on a `claim` (read in the bundle).
- A new window: `window.claim` `{item, target: "new-window"}` → `{ok: true, windowKey}`. An open window: `target: {windowKey}`.
- Back to the main window: `window.release` `{windowKey: <releaseWindowKey>, item}` → `{ok: true, windowKey: "main"}`.
- A refusal is a successful answer, `{ok: false, code}`. Codes: `item_not_found`, `invalid_target`; read in the bundle: `busy`, `workspace_archived`, `target_failed`, `commit_failed`, `host_outdated`.
- `window.focus` `{windowKey}` → `{focused: boolean}`.
- Focus afterwards: `window.list` still reported the main window as focused after a claim and after a release. Both were sent without `cause` and `select`: the plugin then counts as `agent`, so the window is shown without focus and an open one does not switch to the workspace.
- So a claim now has `cause: "user", select: true` and a release `select: true` (it takes no `cause`, so no focus). Read in the bundle, not tried live.
- A child belongs to its parent's window without a claim of its own: claiming both made one window with a claim for the parent only. `window.release` `{items, sourceWindowKey}` answered `invalid_target` when one item had no claim, so the plugin releases one `item`. How several are moved: `workspace-calls.md`, `Several workspaces`.
- Commands as fallback (`--help` only, not run): `orca open --new-window --worktree <selector>`, `orca window focus --window <key>`. None moves to an open window or back.
