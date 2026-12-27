# How a workspace is deleted

The command behind `Delete`, `Delete with Descendants…` and `Delete N Workspaces` (`src/worktree.ts`, `src/workspace-calls.ts`). The items and their questions: `menu.md`, `delete-descendants.md`. A workspace's ids and the other calls: `workspace-calls.md`.

`orca worktree rm --worktree <selector>` deletes one workspace, by any id of the table in `workspace-calls.md`, `Ids`.

- Tried live on 2026-12-26, Orca 1.4.323: a dirty child was refused with `Worktree has uncommitted or untracked changes.` and its files, then `--force` removed it. Its parent stayed. Deleting a folder workspace kept its files.
- An entry of a folder project with Git checkouts of its own loses them from disk (`orca worktree rm --help`, 1.4.323, 2026-12-26; not tried live). Without `--force` Orca refuses over uncommitted changes there, but not over ignored files.
  - They are in `taskFolderMembers` of `worktree.list`, `[{kind, checkoutPath, …}]`; only those with `kind: "git"` are deleted (read in the bundle). The plan marks such an entry with `hasCheckouts`, and the question names it.
- The refusal has the code `runtime_error`, so its text is the only sign. Only for these two does the panel offer `Force Delete` (`deleteFailureText`):
  - 1.4.323: that sentence, the path and the `git status --short` lines, each on its own line (read in the bundle). `…changes, and it contains submodules.` is another refusal: force would also delete unpushed work in them, so it is only shown.
  - 1.4.300 (2026-12-09): `Failed to delete worktree at <path>. <git status --short lines>`; the first line loses its leading space.
- A workspace kept over a checkout at its path answers `ok: true` with `replacementCheckoutAtPath: true` and exit code 1 (`worktree-removal-outcome.js`, 1.4.323, 2026-12-26): a refusal too.
- `removing: true` (exit code 0, same file, not seen live): not gone yet. `Delete with Descendants…` and `Delete N Workspaces` stop as after a timeout; `Delete` takes it as done.
- A command that ended without Orca's answer may still have deleted.
- `isMainWorktree` in `worktree.list` marks the main checkouts and the root of a folder project; all 29 entries had it (2026-12-26). A folder workspace has no such field.
- `--force` also goes on when Orca cannot prove that the sessions ended (`--help`, 1.4.323), so such a refusal gets no `Force Delete`.
- Time limits: the command gets 110 s, since a large worktree takes longer than the 15 s of other commands. The panel's request gets 120 s, the most Orca allows (`timeoutMs` in `plugins/types/orca-services.d.ts`, default 30 s, checked 2026-12-23).
  - The panel's limit must stay above the worker's, else the worker's reason is lost.
  - So one request deletes one workspace, also in `Delete with Descendants…` and `Delete N Workspaces` (`workspace.deleteStep`). The first one of the former also reads the descendants again, and deletes only if 110 s are left.
  - Whether Orca goes on deleting after a timeout was not seen. So the tree is read again, without a `Force Delete`.
