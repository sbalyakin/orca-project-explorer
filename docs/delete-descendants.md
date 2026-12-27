# `Delete with Descendants…` (user request 2026-12-26)

In place of `Delete` for a workspace with others under it in Orca (`menu.md`, which also has `Delete N Workspaces` of a selection). Without descendants, on another host, or when the links could not be read the item is `Delete`, which takes only that workspace; after unread links its question says that others may be under it and stay. The calls: `deletion.md`.

- The question names every workspace that goes, and those under it that stay: main checkouts and workspaces on another host, with all under the latter. A linked worktree under a main checkout goes. With only such descendants the item is the same, and the question says that they stay.
- The worker reads the family again before the first deletion. When it differs, nothing is deleted and the question comes back with the new list: the person agreed to other names.
- From the deepest child up, one request each, so that a stop never leaves a child without its parent. It stops at the first refusal, unlike `Sleep`: a parent must not go before a child that stayed.
- The message names what was deleted, what remains and the reason; after a timeout also what may remain. Nothing is repeated, and the tree is read again.
- Known limit: the panel sends the requests, and Orca may close a hidden panel (`platform.md`). A long deletion can then end after the workspace being deleted, without a message. The rest stays and the item can be chosen again. Not saved and resumed: a deletion must not go on without the person seeing it.
- Changed files: the same message with `Force Delete`, for that one workspace only. The rest stays after it, since the person agreed to force for one; the item can be chosen again. Orca too offers force only for refusals it recognises (`canForceDelete`, bundle `delete-worktree-failure-toast-*.js`, checked 2026-12-09).
