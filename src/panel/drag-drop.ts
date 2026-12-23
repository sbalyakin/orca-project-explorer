// Pure drag-and-drop classification and drop-action resolution for the project tree. No DOM.
import type { TreeNode } from '../types'
import type { GroupMode, SortMode } from './display'
import { FAVORITES_SECTION_KEY, canonicalKey, isFavoriteCopy } from './favorites'
import { isUserGroupKey } from './groups'
import { HIDDEN_SECTION_KEY, canonicalHiddenKey, isHiddenCopy } from './hidden'
import type { Row } from './rows'
import type { RowNode } from './tab-rows'

export type DragSection = 'favorites' | 'projects' | 'hidden'
export type DropZone = 'favorites' | 'outside-favorites' | 'hidden'
export type DropPosition = 'before' | 'after'

export type DraggableMeta = {
  section: DragSection
  /** True for a project's main row (not a folder, section header, primary child, or linked worktree). */
  isProject: boolean
  /** True for a user-made project group row. */
  isGroup?: boolean
  /** True when the row can be reordered within its container. */
  canReorder: boolean
  /** True when drag-and-drop may add or remove this row in Favorites. */
  canFavorite: boolean
}

export type DragSource = DraggableMeta & {
  key: string
  container: string
}

export type DropRowInfo = {
  key: string
  container: string
  canReorder: boolean
  position: DropPosition
  /** True when the target row is a project's main row. */
  isProject?: boolean
  /** True when the target row is a user group row. */
  isGroup?: boolean
  /** True when the target row is an expanded user group row. */
  expanded?: boolean
  /** True when the pointer is over the middle of a user group row (drop into group rather than before/after). */
  intoGroup?: boolean
  /** True when the pointer is over the middle band of the target row. */
  inMiddleBand?: boolean
}

export type DropBand = 'before' | 'middle' | 'after'

/** Classifies a pointer's vertical offset within a row into top edge, middle band, or bottom edge. */
export function dropBand(offsetY: number, height: number): DropBand {
  if (height <= 0) return 'middle'
  if (offsetY < height * 0.25) return 'before'
  if (offsetY > height * 0.75) return 'after'
  return 'middle'
}

export type DropTargetInfo = {
  zone: DropZone
  row?: DropRowInfo
}

export type DropAction =
  | { kind: 'reorder-favorites'; draggedKey: string; targetKey: string; position: DropPosition }
  | { kind: 'reorder-projects'; draggedKey: string; targetKey: string; position: DropPosition }
  | { kind: 'add-favorite'; key: string; targetKey?: string; position?: DropPosition }
  | { kind: 'remove-favorite'; key: string }
  | { kind: 'hide-project'; key: string }
  | { kind: 'unhide-project'; key: string }
  | { kind: 'add-to-group'; projectKey: string; groupKey: string; targetKey?: string; position?: DropPosition }
  | { kind: 'remove-from-group'; projectKey: string; targetKey?: string; position?: DropPosition }
  | { kind: 'create-group'; targetKey: string; draggedKey: string }
  | { kind: 'none' }

/** True for a project's main row: a workspace that is neither a linked worktree nor a primary child. */
export function isProjectRow(node: RowNode): boolean {
  return node.kind === 'workspace' && !node.linked && !node.primary
}

/** True for a user-made project group row. */
export function isGroupRow(node: RowNode): boolean {
  return node.kind === 'group' && Boolean(node.userGroup)
}

export type DragOptions = {
  manualReorder: boolean
  favoritesEnabled: boolean
  hiddenEnabled?: boolean
  groupsEnabled?: boolean
}

/** Computes drag-and-drop flags for the `Projects` list from the current display and filter state. */
export function projectsDragOptions(group: GroupMode, sort: SortMode, filtering: boolean, demoFavorites = false): DragOptions {
  if (filtering) return { manualReorder: false, favoritesEnabled: false, hiddenEnabled: false, groupsEnabled: false }
  return {
    manualReorder: sort === 'manual',
    favoritesEnabled: !demoFavorites,
    hiddenEnabled: true,
    groupsEnabled: group === 'none'
  }
}

/**
 * Classifies whether a tree row is draggable and what drag operations it supports.
 * Returns null when the row cannot be dragged.
 */
export function classifyDraggable(node: TreeNode, depth: number, options: DragOptions): DraggableMeta | null {
  if (isHiddenCopy(node.key)) {
    if (depth !== 0 || !options.hiddenEnabled) return null
    if (isProjectRow(node)) return { section: 'hidden', isProject: true, canReorder: false, canFavorite: false }
    if (isGroupRow(node)) return { section: 'hidden', isProject: false, isGroup: true, canReorder: false, canFavorite: false }
    return null
  }
  if (isFavoriteCopy(node.key)) {
    if (!options.favoritesEnabled) return null
    // A project inside a favorited group sits at depth 1; it moves within groups, not in the Favorites order.
    if (depth === 1 && isProjectRow(node)) return { section: 'favorites', isProject: true, canReorder: false, canFavorite: true }
    if (depth !== 0) return null
    if (node.kind === 'workspace') return { section: 'favorites', isProject: isProjectRow(node), canReorder: true, canFavorite: true }
    if (isGroupRow(node)) return { section: 'favorites', isProject: false, isGroup: true, canReorder: true, canFavorite: true }
    return null
  }
  if (isGroupRow(node)) {
    if (!options.favoritesEnabled && !options.manualReorder && !options.hiddenEnabled) return null
    return { section: 'projects', isProject: false, isGroup: true, canReorder: options.manualReorder, canFavorite: options.favoritesEnabled }
  }
  if (!isProjectRow(node)) return null
  if (!options.favoritesEnabled && !options.manualReorder && !options.hiddenEnabled && !options.groupsEnabled) return null
  return { section: 'projects', isProject: true, canReorder: options.manualReorder, canFavorite: options.favoritesEnabled }
}

/** The container a draggable row reorders in: a top-level Favorites row uses the section, a project in a favorited group keeps the group key. */
export function dragContainer(meta: DraggableMeta, depth: number, parentKey: string | null | undefined): string {
  if (meta.section === 'favorites' && depth === 0) return FAVORITES_SECTION_KEY
  if (meta.section === 'hidden') return HIDDEN_SECTION_KEY
  return parentKey ?? ''
}

/** True for the middle band of a project that stands in Favorites by itself; Favorites shows groups in every `Group by`. */
function createsFavoriteGroup(source: DragSource, row: DropRowInfo): boolean {
  return source.isProject && Boolean(row.isProject && row.inMiddleBand) && row.container === FAVORITES_SECTION_KEY
}

/**
 * Resolves the drop action for a drag source and drop target.
 * - Dragging a project or group onto Hidden hides it (regardless of favoritesEnabled).
 * - Dragging a project or group from Hidden outside Hidden unhides it.
 * - Dragging a project or group from Projects onto Favorites adds it to Favorites.
 * - Dragging a project or group from Favorites outside Favorites removes it from Favorites.
 * - Dragging a project onto a group row adds it to that group; dragging a grouped project out to Projects removes it.
 * - Dragging a project onto the middle band of an ungrouped project in Projects (`Group by: None`) or in Favorites creates a group.
 * - Dragging within the same section reorders when allowed, otherwise no-op.
 */
export function resolveDropAction(source: DragSource, target: DropTargetInfo): DropAction {
  const canMoveSection = source.isProject || Boolean(source.isGroup)
  if (source.section === 'hidden') {
    if (!canMoveSection) return { kind: 'none' }
    if (target.zone === 'outside-favorites') {
      return { kind: 'unhide-project', key: canonicalHiddenKey(source.key) }
    }
    return { kind: 'none' }
  }

  if (target.zone === 'hidden') {
    if (!canMoveSection) return { kind: 'none' }
    return { kind: 'hide-project', key: canonicalHiddenKey(source.key) }
  }

  if (source.section === 'projects') {
    if (!canMoveSection) return { kind: 'none' }
    if (target.zone === 'favorites') {
      if (!source.canFavorite) return { kind: 'none' }
      const row = target.row
      if (source.isProject && row) {
        if (row.isGroup && (row.intoGroup || (row.expanded && row.position === 'after'))) {
          const groupKey = canonicalKey(row.key)
          if (groupKey !== source.container) {
            return row.intoGroup
              ? { kind: 'add-to-group', projectKey: source.key, groupKey }
              : { kind: 'add-to-group', projectKey: source.key, groupKey, position: 'after' }
          }
        }
        if (isUserGroupKey(row.container)) {
          const groupKey = canonicalKey(row.container)
          if (groupKey !== source.container) {
            return {
              kind: 'add-to-group',
              projectKey: source.key,
              groupKey,
              position: row.position,
              // Favorites is ordered by hand, so the target counts even when Sort by is not Manual.
              targetKey: canonicalKey(row.key)
            }
          }
        }
      }
      if (row && createsFavoriteGroup(source, row)) return { kind: 'create-group', targetKey: row.key, draggedKey: source.key }
      if (row && row.canReorder && row.container === FAVORITES_SECTION_KEY) {
        return { kind: 'add-favorite', key: canonicalKey(source.key), targetKey: row.key, position: row.position }
      }
      return { kind: 'add-favorite', key: canonicalKey(source.key) }
    }
    const row = target.row
    if (source.isProject && row?.isGroup) {
      if (row.intoGroup && row.key !== source.container) {
        return { kind: 'add-to-group', projectKey: source.key, groupKey: row.key }
      }
      if (row.expanded && row.position === 'after' && !row.intoGroup) {
        if (row.key !== source.container) {
          return { kind: 'add-to-group', projectKey: source.key, groupKey: row.key, position: 'after' }
        }
        return { kind: 'none' }
      }
    }
    if (source.isProject && row && isUserGroupKey(row.container)) {
      if (row.container !== source.container) {
        return {
          kind: 'add-to-group',
          projectKey: source.key,
          groupKey: row.container,
          position: row.position,
          ...(source.canReorder ? { targetKey: row.key } : {})
        }
      }
      if (source.canReorder && row.canReorder && row.key !== source.key) {
        return { kind: 'reorder-projects', draggedKey: source.key, targetKey: row.key, position: row.position }
      }
      return { kind: 'none' }
    }
    if (source.isProject && row && row.isProject && row.inMiddleBand && row.container === '') {
      if (row.key === source.key) return { kind: 'none' }
      return { kind: 'create-group', targetKey: row.key, draggedKey: source.key }
    }
    if (source.canReorder && row && row.canReorder && row.container === source.container && row.key !== source.key && !row.intoGroup) {
      return { kind: 'reorder-projects', draggedKey: source.key, targetKey: row.key, position: row.position }
    }
    if (source.isProject && isUserGroupKey(source.container)) {
      if (!row) return { kind: 'remove-from-group', projectKey: source.key }
      if (row.container === '' && row.key !== source.container && !row.intoGroup) {
        return {
          kind: 'remove-from-group',
          projectKey: source.key,
          position: row.position,
          ...(source.canReorder && row.canReorder ? { targetKey: row.key } : {})
        }
      }
    }
    return { kind: 'none' }
  }

  // source.section === 'favorites'
  if (target.zone === 'favorites') {
    const row = target.row
    if (row?.key === source.key) return { kind: 'none' }
    if (row && createsFavoriteGroup(source, row)) return { kind: 'create-group', targetKey: row.key, draggedKey: source.key }
    if (source.isProject && row) {
      if (row.isGroup && (row.intoGroup || (row.expanded && row.position === 'after'))) {
        const groupKey = canonicalKey(row.key)
        return row.intoGroup
          ? { kind: 'add-to-group', projectKey: canonicalKey(source.key), groupKey }
          : { kind: 'add-to-group', projectKey: canonicalKey(source.key), groupKey, position: 'after' }
      }
      if (isUserGroupKey(row.container)) {
        const groupKey = canonicalKey(row.container)
        return {
          kind: 'add-to-group',
          projectKey: canonicalKey(source.key),
          groupKey,
          position: row.position,
          // Favorites is ordered by hand, so the target counts even when Sort by is not Manual.
          targetKey: canonicalKey(row.key)
        }
      }
    }
    if (source.canReorder && row && row.canReorder && row.container === FAVORITES_SECTION_KEY && row.key !== source.key) {
      return { kind: 'reorder-favorites', draggedKey: source.key, targetKey: row.key, position: row.position }
    }
    return { kind: 'none' }
  }

  // A project in a favorited group is not itself in Favorites, so there is nothing to remove.
  if (canMoveSection && !isUserGroupKey(source.container)) {
    return { kind: 'remove-favorite', key: canonicalKey(source.key) }
  }
  return { kind: 'none' }
}

/**
 * The index of the row a drop on `key` is about: a tab or a worktree stands for its project, and for a dragged group
 * anything inside another group stands for that group. -1 when the row is not drawn.
 */
export function dropOwnerIndex(source: Pick<DragSource, 'isGroup'>, key: string, rows: readonly Pick<Row, 'node' | 'parentKey'>[]): number {
  let index = rows.findIndex(({ node }) => node.key === key)
  while (index !== -1) {
    const { node, parentKey } = rows[index]
    if (parentKey === null || (!source.isGroup && (isProjectRow(node) || isGroupRow(node)))) break
    index = rows.findIndex((row) => row.node.key === parentKey)
  }
  return index
}

/** True when the drop would put the dragged row where it already stands, so no place is offered for it. */
export function dropMovesNothing(action: DropAction, draggedKey: string, rows: readonly Pick<Row, 'node' | 'parentKey'>[]): boolean {
  if (action.kind !== 'reorder-projects' && action.kind !== 'reorder-favorites' && action.kind !== 'add-to-group') return false
  const dragged = rows.find(({ node }) => node.key === draggedKey)
  if (!dragged || !action.position) return false
  if (action.kind === 'add-to-group' && canonicalKey(dragged.parentKey ?? '') !== action.groupKey) return false
  // Top-level rows of all three sections have no parent, so the section is compared too.
  const siblings = rows
    .filter(({ node, parentKey }) => parentKey === dragged.parentKey && isFavoriteCopy(node.key) === isFavoriteCopy(draggedKey) && !isHiddenCopy(node.key))
    .map(({ node }) => canonicalKey(node.key))
  const from = siblings.indexOf(canonicalKey(draggedKey))
  // Without a target the drop is at the top of the group.
  if (!action.targetKey) return from === 0
  const target = siblings.indexOf(canonicalKey(action.targetKey))
  return target !== -1 && (target === from || target === (action.position === 'before' ? from + 1 : from - 1))
}

/** A drop and the side of its row the insertion line is on. */
export type DrawnDrop = { action: DropAction; side?: DropPosition }

/**
 * True when both drops do the same thing and draw their line on the same side. Drops after two different rows can draw their
 * lines on one row, so the target counts; outside `Manual` the action has no target, so only the side tells them apart.
 */
export function sameDrop(a: DrawnDrop, b: DrawnDrop): boolean {
  return a.side === b.side && JSON.stringify(a.action) === JSON.stringify(b.action)
}

/** The index of the last row open under the row at `index`, or `index` itself. */
export function lastRowUnder(index: number, rows: readonly Pick<Row, 'depth'>[]): number {
  let last = index
  while (last + 1 < rows.length && rows[last + 1].depth > rows[index].depth) last++
  return last
}

/**
 * The row that carries the insertion line, and its side. A drop after a row lands below everything open under it, so the
 * line goes there too; only a drop into an open group's top stays right under the group's own row.
 * One gap has one line: it is drawn above the row below the gap, whichever side the pointer came from. Under a row only at
 * the end of a section, or when the row below is the dragged one, which is faded and would fade the line.
 */
export function dropLine(
  action: DropAction,
  position: DropPosition,
  index: number,
  draggedKey: string,
  rows: readonly Pick<Row, 'node' | 'depth'>[]
): { index: number; side: DropPosition } {
  if (position === 'before') return { index, side: 'before' }
  const intoTop = action.kind === 'add-to-group' && canonicalKey(rows[index].node.key) === action.groupKey
  const last = intoTop ? index : lastRowUnder(index, rows)
  const key = rows[last].node.key
  const below = rows[last + 1]?.node.key
  const sameSection = below !== undefined && isFavoriteCopy(below) === isFavoriteCopy(key) && isHiddenCopy(below) === isHiddenCopy(key)
  return sameSection && below !== draggedKey ? { index: last + 1, side: 'before' } : { index: last, side: 'after' }
}

/**
 * Returns the tree depth at which the drop insertion line should be drawn for a resolved `DropAction`,
 * or `null` when the action does not draw an insertion line.
 * Derived from where the drop will place the item, not from the hovered row's own depth.
 */
export function dropLineDepth(action: DropAction, rows: readonly Pick<Row, 'node' | 'depth'>[]): number | null {
  if (action.kind === 'add-to-group' && action.position) {
    const groupRow = rows.find((row) => canonicalKey(row.node.key) === action.groupKey)
    return (groupRow?.depth ?? 0) + 1
  }
  if (action.kind === 'remove-from-group' && action.position) {
    return 0
  }
  if (action.kind === 'reorder-projects') {
    const targetRow = rows.find((row) => row.node.key === action.targetKey)
    return targetRow?.depth ?? 0
  }
  if (action.kind === 'reorder-favorites' || (action.kind === 'add-favorite' && action.position)) {
    const targetRow = action.targetKey ? rows.find((row) => row.node.key === action.targetKey) : undefined
    return targetRow?.depth ?? 0
  }
  return null
}

/** The badge on the highlighted target row; a drop that draws an insertion line has none. */
export function dropHint(action: DropAction): string | null {
  if (action.kind === 'create-group') return 'New group'
  return action.kind === 'add-to-group' && !action.position ? 'Add to group' : null
}
