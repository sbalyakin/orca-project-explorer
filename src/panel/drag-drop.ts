// Pure drag-and-drop classification and drop-action resolution for the project tree. No DOM.
import type { TreeNode } from '../types'
import type { GroupMode, SortMode } from './display'
import { FAVORITES_SECTION_KEY, canonicalKey, isFavoriteCopy } from './favorites'
import { isUserGroupKey } from './groups'
import { HIDDEN_SECTION_KEY, canonicalHiddenKey, isHiddenCopy } from './hidden'
import { isTopContainer } from './hosts'
import type { Row } from './rows'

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
  /** For a project in a user group: the container of the group row, so it leaves the group only within its own host section. */
  groupContainer?: string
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
export function isProjectRow(node: TreeNode): boolean {
  return node.kind === 'workspace' && !node.linked && !node.primary
}

/** True for a user-made project group row. */
export function isGroupRow(node: TreeNode): boolean {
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

/**
 * Resolves the drop action for a drag source and drop target.
 * - Dragging a project or group onto Hidden hides it (regardless of favoritesEnabled).
 * - Dragging a project or group from Hidden outside Hidden unhides it.
 * - Dragging a project or group from Projects onto Favorites adds it to Favorites.
 * - Dragging a project or group from Favorites outside Favorites removes it from Favorites.
 * - Dragging a project onto a group row adds it to that group; dragging a grouped project out to Projects removes it.
 * - Dragging a project onto the middle band of an ungrouped project in Projects (`Group by: None`) creates a group.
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
      if (row.inMiddleBand && row.isProject) {
        if (row.container !== source.container) {
          return { kind: 'add-to-group', projectKey: source.key, groupKey: row.container }
        }
        return { kind: 'none' }
      }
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
    if (source.isProject && row && row.isProject && row.inMiddleBand && isTopContainer(row.container)) {
      if (row.key === source.key) return { kind: 'none' }
      return { kind: 'create-group', targetKey: row.key, draggedKey: source.key }
    }
    if (source.canReorder && row && row.canReorder && row.container === source.container && row.key !== source.key && !row.intoGroup) {
      return { kind: 'reorder-projects', draggedKey: source.key, targetKey: row.key, position: row.position }
    }
    if (source.isProject && isUserGroupKey(source.container)) {
      if (!row) return { kind: 'remove-from-group', projectKey: source.key }
      const sameLevel = source.groupContainer === undefined || row.container === source.groupContainer
      if (isTopContainer(row.container) && sameLevel && row.key !== source.container && !row.intoGroup) {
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
    // The project leaves for its group's level: depth 0, or 1 under a host section.
    const projectRow = rows.find((row) => row.node.key === action.projectKey)
    return Math.max(0, (projectRow?.depth ?? 1) - 1)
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

/** True when the resolved drop action should display the `New group` hint on the target row. */
export function showsCreateGroupHint(action: DropAction): boolean {
  return action.kind === 'create-group'
}
