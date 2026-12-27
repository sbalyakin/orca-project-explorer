// Which items the menu of a workspace row has, and the menu of several, with what each needs; an item the row does not have is falsy.
// Pure: no DOM. `row-menus.ts` gives the items their actions, `menu.ts` their texts and order.
import { isOpenable, type TreeNode, type WorkspaceMenuState, type WorkspaceNode } from '../types'
import type { DisplayOptions } from './display'
import { isProjectRow } from './drag-drop'
import { canonicalKey, isInFavoriteGroup } from './favorites'
import { groupKey, projectGroupMenu, type UserGroup } from './groups'
import { isHiddenCopy } from './hidden'
import type { DetailsValues } from './menu'
import { canRename, projectsOf } from './rows'
import { deletionOf } from './selection'

type IsAwake = (workspaceId: string) => boolean

/** What the panel knows that decides about items. */
export type RowItemsPanel = {
  nodes: readonly TreeNode[]
  groups: readonly UserGroup[]
  hidden: readonly string[]
  favorites: readonly string[]
  groupBy: DisplayOptions['group']
  /** Whether `Sleep` may have something to close in the workspace. */
  isAwake: IsAwake
}

/** The items of a row besides `New tab`, which each has. `menuState` is empty for a project that only folds and when Orca did not answer. */
export function rowItems(node: WorkspaceNode, parentKey: string | null, menuState: WorkspaceMenuState, { nodes, groups, hidden, favorites, groupBy, isAwake }: RowItemsPanel) {
  const { pinned, muted, status, renameError, comment, issue, pullRequest, descendants, deletion, windows, parents, openIn } = menuState
  const { local, path } = node
  const opens = isOpenable(node)
  const isProject = isProjectRow(node)
  const isHidden = isHiddenCopy(node.key)
  const group =
    isProject && !isHidden
      ? projectGroupMenu(groups.filter(({ id }) => !hidden.includes(groupKey(id))), node.key, groupBy, new Set(projectsOf(nodes).map(({ key }) => key)))
      : undefined
  const details: DetailsValues = { name: canRename(node) ? node.label : undefined, comment, issue, pullRequest }
  const known = local && parents
  const family = {
    newChild: opens && local && node.git,
    /** The list of possible parents; off when it has only the present one. */
    chooseParent: known && { isOn: known.allowed.some(({ workspaceId }) => workspaceId !== known.current) },
    openParent: known && known.current,
    /** Also for a link to a parent that is gone. */
    removeFromParent: known && known.current !== undefined
  }
  return {
    newWorkspace: !node.linked,
    newGroup: group?.showNewGroup,
    removeFromGroup: group?.showRemoveFromGroup,
    moveToGroup: group && group.moveToGroups.length > 0 && group.moveToGroups,
    favorite: !isHidden && !isInFavoriteGroup(parentKey) && { active: favorites.includes(canonicalKey(node.key)) },
    hidden: isProject && { active: isHidden },
    sleep: opens &&
      local && {
        isOn: isAwake(node.workspaceId),
        descendants: descendants?.length ? { count: descendants.length, isOn: [node.workspaceId, ...descendants].some(isAwake) } : undefined
      },
    markRead: opens && { unread: Boolean(node.unread) },
    mute: muted !== undefined && { active: muted },
    edit: Object.values(details).some((value) => value !== undefined) && details,
    pin: pinned !== undefined && { active: pinned },
    moveToStatus: status,
    showWindow: local && windows && windows.owner !== 'main' && windows.owner,
    openInNewWindow: local && windows?.canOpenNew,
    moveToWindow: local && windows && windows.destinations.length > 0 && windows.destinations,
    openIn: local && openIn,
    reveal: local && path,
    copyPath: path,
    copyName: opens && (node.name ?? node.label),
    copyRenameError: renameError,
    parentAndChildren: Boolean(family.newChild || family.chooseParent) && family,
    delete: canRename(node) && !(local && deletion),
    deleteWithDescendants: canRename(node) && local && deletion,
    removeProject: isProject && Boolean(local)
  }
}

/** The items of the menu of several workspaces, each with those it acts on. */
export function severalItems(nodes: readonly WorkspaceNode[], states: Readonly<Record<string, WorkspaceMenuState>>, isAwake: IsAwake) {
  const here = nodes.filter(({ local }) => local)
  const statuses = nodes.map(({ workspaceId }) => states[workspaceId]?.status)
  const board = statuses.find((status) => status !== undefined)?.board
  const windowOf = ({ workspaceId }: WorkspaceNode): WorkspaceMenuState['windows'] => states[workspaceId]?.windows
  const holder = windowOf(nodes[0]!)?.owner
  const isShared = holder !== 'main' && nodes.every((node) => node.local && windowOf(node)?.owner === holder)
  // Orca also denies a new window to a workspace that has one of its own; with others it can leave it.
  // Each answer can come too late by itself; without one, a new window would silently leave that workspace behind.
  const movable = here.every(windowOf) ? here.filter((node) => windowOf(node)?.canOpenNew || windowOf(node)?.owner !== 'main') : []
  // Orca denies it only to the one claim of a window, and the others there follow that one: a new window would just replace theirs.
  const wouldSwap = movable.some((node) => !windowOf(node)?.canOpenNew) && movable.every((node) => windowOf(node)?.owner === windowOf(movable[0]!)?.owner)
  const children = here.filter(({ workspaceId }) => states[workspaceId]?.parents?.current !== undefined)
  return {
    /** Empty: the item is off. */
    sleep: here.length > 0 && here.filter(({ workspaceId }) => isAwake(workspaceId)),
    /** `current` only when all share it. */
    moveStatuses: board && { board, current: statuses.every((status) => status?.current === statuses[0]?.current) ? statuses[0]?.current : undefined },
    /** The window that holds all; its items stand in place of `openInNewWindow`. */
    sharedWindow: isShared ? holder : undefined,
    openInNewWindow: movable.length > 0 && !wouldSwap && movable,
    removeFromParent: children.length > 0 && children,
    /** Without any that goes, the item is off. */
    deletion: deletionOf(nodes, states)
  }
}
