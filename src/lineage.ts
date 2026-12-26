// The parent links between workspaces. Pure: no Orca calls.

/** A workspace with its parent; `key` is Orca's workspace key, `worktree:<id>` or `folder:<uuid>`. */
export type LinkedWorkspace = { key: string; parentKey: string | null; hostId: string; archived?: boolean }

const onHostOf = <T extends LinkedWorkspace>({ hostId }: T, workspaces: readonly T[]): T[] => workspaces.filter((workspace) => workspace.hostId === hostId)

/** Every workspace under `root` at any depth, a parent before its children. One on another host is left out with all that hangs under it. */
export function descendantsOf<T extends LinkedWorkspace>(root: T, workspaces: readonly T[]): T[] {
  return allUnder(root, onHostOf(root, workspaces))
}

/** The workspaces that can be the parent of `child`, its present parent among them. The rest would close a loop, or are archived or on another host. */
export function parentsFor<T extends LinkedWorkspace>(child: T, workspaces: readonly T[]): T[] {
  // `allUnder` leaves out the child itself.
  const barred = new Set([child, ...allUnder(child, workspaces)].map(({ key }) => key))
  return onHostOf(child, workspaces).filter(({ key, archived }) => !barred.has(key) && !archived)
}

function allUnder<T extends LinkedWorkspace>(root: T, candidates: readonly T[]): T[] {
  // The loop also visits what is added on the way. A key already in the map is not visited again, so a loop in the links ends.
  const found = new Map([[root.key, root]])
  for (const parentKey of found.keys()) {
    for (const workspace of candidates) if (workspace.parentKey === parentKey) found.set(workspace.key, workspace)
  }
  found.delete(root.key)
  return [...found.values()]
}
