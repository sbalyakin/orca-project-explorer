// What a drop changes in the saved settings. No DOM, no storage, no panel state.
import type { TreeNode } from '../types'
import type { DisplayOptions } from './display'
import { isGroupRow, isProjectRow, type DragSource, type DropAction, type DropPosition } from './drag-drop'
import { canonicalKey, isFavoriteCopy, removeFavorite, reorderFavorites } from './favorites'
import { favoriteWithGroups, groupIdFromKey, hideWithGroups, placeProject, unhideWithGroups, type UserGroup } from './groups'
import { isHiddenCopy } from './hidden'
import { manualOrderBucket, reorderProjects, type ManualOrder } from './manual-order'
import type { Row } from './rows'

/** The settings a drop can change. */
export type Arrangement = {
  manualOrder: ManualOrder
  favorites: readonly string[]
  hidden: readonly string[]
  /** Kept by Orca, unlike the rest. */
  groups: readonly UserGroup[]
}

export type Dragged = Pick<DragSource, 'container' | 'canReorder'> & {
  /** The loaded tree: a project's row lacks the worktrees shown in Favorites, and hiding it must find them. */
  nodes: readonly TreeNode[]
  /** The hidden group the project was in when it was dropped. */
  hiddenGroup: UserGroup | undefined
}

/** An action that changes settings by itself; `create-group` first asks for a name. */
export type SettingsDropAction = Exclude<DropAction, { kind: 'create-group' | 'none' }>

/** The settings that `action` changes, without those it leaves equal. */
export function dropSettings(
  settings: Arrangement & { display: Pick<DisplayOptions, 'group'> },
  action: SettingsDropAction,
  dragged: Dragged,
  rows: readonly Row[]
): Partial<Arrangement> {
  const next = arrange(settings, action, dragged, rows)
  const names = Object.keys(next) as (keyof Arrangement)[]
  // Compared as they are stored, because the helpers return a copy even when nothing moved.
  return Object.fromEntries(names.filter((name) => JSON.stringify(next[name]) !== JSON.stringify(settings[name])).map((name) => [name, next[name]]))
}

function arrange(
  settings: Arrangement & { display: Pick<DisplayOptions, 'group'> },
  action: SettingsDropAction,
  dragged: Dragged,
  rows: readonly Row[]
): Partial<Arrangement> {
  const { manualOrder, favorites, hidden, groups } = settings
  switch (action.kind) {
    case 'add-favorite':
      return favoriteWithGroups(favorites, groups, action.key, action.targetKey, action.position)
    case 'remove-favorite':
      return { favorites: removeFavorite(favorites, action.key) }
    case 'reorder-favorites':
      return { favorites: reorderFavorites(favorites, action.draggedKey, action.targetKey, action.position) }
    case 'hide-project':
      return hideWithGroups(hidden, favorites, groups, dragged.nodes, action.key)
    case 'unhide-project':
      return unhideWithGroups(hidden, groups, action.key, dragged.hiddenGroup)
    case 'reorder-projects': {
      const bucket = manualOrderBucket(settings.display.group)
      const siblings = keysIn(rows, dragged.container)
      const order = reorderProjects(manualOrder[bucket], siblings, action.draggedKey, action.targetKey, action.position)
      return { manualOrder: { ...manualOrder, [bucket]: order } }
    }
    case 'add-to-group': {
      const { projectKey, targetKey, position } = action
      const groupId = groupIdFromKey(action.groupKey)
      if (!groupId) return {}
      const next = { groups: placeProject(groups, projectKey, groupId), favorites: removeFavorite(favorites, projectKey) }
      // Favorites is ordered by hand, so a drop in a group there keeps its spot even when Sort by is not Manual.
      if (!position || !(dragged.canReorder || favorites.includes(action.groupKey))) return next
      const siblings = keysIn(rows, action.groupKey)
      // Without a target the drop is right below the group's own row: first in the group.
      const flat = targetKey
        ? insertProject(manualOrder.flat, siblings, projectKey, targetKey, position)
        : insertProject(manualOrder.flat, siblings, projectKey, siblings[0], 'before')
      return { ...next, manualOrder: { ...manualOrder, flat } }
    }
    case 'remove-from-group': {
      const { projectKey, targetKey, position } = action
      const next = { groups: placeProject(groups, projectKey, null) }
      if (!dragged.canReorder || !targetKey || !position) return next
      return { ...next, manualOrder: { ...manualOrder, flat: insertProject(manualOrder.flat, keysIn(rows, ''), projectKey, targetKey, position) } }
    }
  }
}

/** `reorderProjects` for a project that comes from another container; a target that is not drawn there changes nothing. */
function insertProject(order: readonly string[], siblings: readonly string[], projectKey: string, targetKey: string, position: DropPosition): string[] {
  return reorderProjects(order, siblings.includes(projectKey) ? siblings : [...siblings, projectKey], projectKey, targetKey, position)
}

/** The projects and groups drawn directly in `container`, top to bottom: the top of `Projects` for an empty one, or a group, in `Projects` or in `Favorites`. */
function keysIn(rows: readonly Row[], container: string): string[] {
  return rows
    .filter(({ node, parentKey }) => (isProjectRow(node) || isGroupRow(node)) && !isHiddenCopy(node.key) && (container === '' ? parentKey === null && !isFavoriteCopy(node.key) : canonicalKey(parentKey ?? '') === container))
    .map((row) => canonicalKey(row.node.key))
}
