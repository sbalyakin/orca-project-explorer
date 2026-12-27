# Putting a workspace to sleep

The call behind `Sleep` (`src/workspace-calls.ts`). The item: `menu.md`. A workspace's ids and the other calls: `workspace-calls.md`. Tried on the live Orca 1.4.323 on 2026-12-26 with throwaway workspaces, unless a line says otherwise.

- `worktree.sleep` `{worktree}` works for every kind of workspace and took about 0.1 s with a terminal. No command does it.
- It answers `{worktreeId, chatFailed, receipts}`. The `stoppedSessionIds` in a receipt was empty although the terminal's process had stopped, so it proves nothing.
- `chatFailed: true` means Orca could not confirm that a chat stopped, while the terminals may have; the plugin tells it as a failure (read in Orca's source, not seen live).
- `vmSuspendFailure: "<reason>"` is in the answer only when the workspace's virtual machine could not be suspended. The call does not reject then, so the machine still runs; the plugin tells it as a failure with that reason (read in the installed Orca 1.4.323 on 2026-12-27, not seen live).
- An unknown workspace is refused: `selector_not_found`.
- A slept terminal stays in `terminal.list` with `connected: false`, and its tab stays too, maybe with its handle. So open terminals are counted by `status.terminalCount` of the host's `workspace.list`, which has only live ones (read in Orca's source).
- One sleep has the 110 s of a deletion, not the 10 s of other calls: how long a slow stop takes was not seen.
  - A panel request can wait 120 s at most, less than two such sleeps. So a request begins another sleep only in its first 5 s (`START_WINDOW_MS`) and answers the rest as `left`; the panel asks again for those. At 0.1 s each, one request is enough for dozens.
