// Which workspaces are selected for one menu. A selection holds workspace ids, so one shown twice (as in Favorites) counts once.
// Pure: no DOM. The cursor of the keys is another thing: `RowMarks.selectedKey`.
import { isOpenable, type Deletion, type SleepTarget, type WorkspaceMenuState, type WorkspaceNode } from '../types'
import { canRename, type Row } from './rows'
import type { RowNode } from './tab-rows'

export type Chosen = ReadonlySet<string>

const isChoosable = (node: RowNode): node is WorkspaceNode => node.kind !== 'tab' && isOpenable(node)

export function isChosen(node: RowNode, chosen: Chosen): node is WorkspaceNode {
  return isChoosable(node) && chosen.has(node.workspaceId)
}

/** The selected workspaces in the order of the rows, each by its first row. */
export function chosenNodes(rows: readonly Row[], chosen: Chosen): WorkspaceNode[] {
  const found = new Map<string, WorkspaceNode>()
  for (const { node } of rows) if (isChosen(node, chosen) && !found.has(node.workspaceId)) found.set(node.workspaceId, node)
  return [...found.values()]
}

/** Adds the row's workspace or takes it out; a row that opens none changes nothing. */
export function toggleChosen(chosen: Chosen, node: RowNode): Chosen {
  if (!isChoosable(node)) return chosen
  const next = new Set(chosen)
  if (!next.delete(node.workspaceId)) next.add(node.workspaceId)
  return next
}

/** The workspaces of the rows from one to the other, both of `rows`; rows that open none are skipped. */
export function chosenRange(rows: readonly Row[], from: Row, to: Row): Chosen {
  const [first, last] = [rows.indexOf(from), rows.indexOf(to)].sort((a, b) => a - b)
  return new Set(rows.slice(first, last + 1).flatMap(({ node }) => (isChoosable(node) ? [node.workspaceId] : [])))
}

/** What deleting the selected workspaces takes and what stays under them; null when Orca did not tell what is under one, so the order is not known. */
export function deletionOf(chosen: readonly WorkspaceNode[], states: Readonly<Record<string, WorkspaceMenuState>>): Deletion | null {
  const removable = chosen.filter(canRename)
  if (removable.some(({ workspaceId }) => !states[workspaceId]?.descendants)) return null
  /** The workspace itself with all under it, on any host; empty with nothing under it. */
  const family = ({ workspaceId }: WorkspaceNode): SleepTarget[] => {
    const plan = states[workspaceId].deletion
    return plan ? [...plan.goes, ...plan.stays] : []
  }
  // All under a child is also under its parent, so the parent has the larger family. Reversed, so that the question can name them in the order of the rows.
  const inOrder = removable.reverse().sort((a, b) => family(a).length - family(b).length)
  const goes = inOrder.map(({ workspaceId, label }) => ({ workspaceId, name: label, ...(states[workspaceId].hasCheckouts ? { hasCheckouts: true as const } : {}) }))
  const under = new Map(inOrder.flatMap(family).map(({ workspaceId, name }) => [workspaceId, { workspaceId, name }]))
  for (const { workspaceId } of goes) under.delete(workspaceId)
  return { goes, stays: [...under.values()] }
}

/** The selection without the workspaces that no longer have a row; the same set when all have one. */
export function stillChosen(rows: readonly Row[], chosen: Chosen): Chosen {
  const left = chosenNodes(rows, chosen)
  return left.length === chosen.size ? chosen : new Set(left.map(({ workspaceId }) => workspaceId))
}
