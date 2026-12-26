// Which workspaces are selected for one menu. A selection holds workspace ids, so one shown twice (as in Favorites) counts once.
// Pure: no DOM. The cursor of the keys is another thing: `RowMarks.selectedKey`.
import { isOpenable, type WorkspaceNode } from '../types'
import type { Row } from './rows'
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

/** The selection without the workspaces that no longer have a row; the same set when all have one. */
export function stillChosen(rows: readonly Row[], chosen: Chosen): Chosen {
  const left = chosenNodes(rows, chosen)
  return left.length === chosen.size ? chosen : new Set(left.map(({ workspaceId }) => workspaceId))
}
