// The parent links between workspaces. Pure: no Orca calls.

/** A workspace with its parent; `key` is Orca's workspace key, `worktree:<id>` or `folder:<uuid>`. */
export type LinkedWorkspace = { key: string; parentKey: string | null; hostId: string }

/** Every workspace under `root` at any depth, a parent before its children. One on another host is left out with all that hangs under it. */
export function descendantsOf<T extends LinkedWorkspace>(root: T, workspaces: readonly T[]): T[] {
  const candidates = workspaces.filter(({ hostId }) => hostId === root.hostId)
  // The loop also visits what is added on the way. A key already in the map is not visited again, so a loop in the links ends.
  const found = new Map([[root.key, root]])
  for (const parentKey of found.keys()) {
    for (const workspace of candidates) if (workspace.parentKey === parentKey) found.set(workspace.key, workspace)
  }
  found.delete(root.key)
  return [...found.values()]
}
