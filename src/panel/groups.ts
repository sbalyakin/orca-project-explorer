// Orca's project groups in the panel: which project is where, what a change of it does to the saved lists, and the rows of a group. No DOM.
import type { GroupNode, ProjectTree, TreeNode, WorkspaceNode } from '../types'
import { addFavorite } from './favorites'
import { canonicalHiddenKey, hideProject } from './hidden'
import type { ManualOrder } from './manual-order'
import { projectsOf } from './rows'

export const GROUP_PREFIX = 'group:'
/** Told when a project is put in a group deleted in Orca meanwhile. */
export const GROUP_GONE = 'Orca no longer has this group'

export type UserGroup = {
  id: string
  name: string
  /** The keys of its projects in the tree. */
  projects: string[]
  /** Any hex colour; absent draws the group uncoloured. */
  color?: string
  /** The ids of the groups that Orca would delete with it (`ProjectGroup.inside`). */
  inside?: string[]
}

export function groupKey(id: string): string {
  return `${GROUP_PREFIX}${id}`
}

export function isUserGroupKey(key: string): boolean {
  return canonicalHiddenKey(key).startsWith(GROUP_PREFIX)
}

export function groupIdFromKey(key: string): string | null {
  const canonical = canonicalHiddenKey(key)
  return canonical.startsWith(GROUP_PREFIX) ? canonical.slice(GROUP_PREFIX.length) : null
}

/** The groups of a tree with their projects. */
export function userGroups({ nodes, groups = [] }: ProjectTree): UserGroup[] {
  const projects = projectsOf(nodes)
  return groups.map((group) => ({ ...group, projects: projects.filter(({ groupId }) => groupId === group.id).map(({ key }) => key) }))
}

/** A tree read without groups, with these put in as the worker would have. */
export function withGroups(tree: ProjectTree, groups: readonly UserGroup[]): ProjectTree {
  const nodes = structuredClone(tree.nodes)
  for (const project of projectsOf(nodes)) {
    const group = groupOfProject(groups, project.key)
    if (group) project.groupId = group.id
  }
  return { nodes, groups: groups.map(({ projects, ...group }) => group) }
}

export function groupOfProject(groups: readonly UserGroup[], projectKey: string): UserGroup | undefined {
  const canonical = canonicalHiddenKey(projectKey)
  return groups.find((group) => group.projects.includes(canonical))
}

/** The row of a group with its projects in the order of `compare`; null without any. */
export function groupNode(
  group: UserGroup,
  projectOf: (key: string) => WorkspaceNode | undefined,
  compare: (a: TreeNode, b: TreeNode) => number,
  prefix = ''
): GroupNode | null {
  const children = group.projects.map(projectOf).filter((node) => node !== undefined).sort(compare)
  if (children.length === 0) return null
  return { kind: 'group', key: `${prefix}${groupKey(group.id)}`, label: group.name, userGroup: true, ...(group.color ? { color: group.color } : {}), children }
}

export type ProjectGroupMenu = {
  showNewGroup: boolean
  showRemoveFromGroup: boolean
  moveToGroups: UserGroup[]
}

/**
 * Decides which group items a project row menu shows and which target groups `Move to group` lists: not a hidden group,
 * nor one without any of `shownProjectKeys`, since that one is not drawn.
 */
export function projectGroupMenu(
  groups: readonly UserGroup[],
  hidden: readonly string[],
  projectKey: string,
  groupMode: 'folder' | 'status' | 'none',
  shownProjectKeys: ReadonlySet<string>
): ProjectGroupMenu {
  if (groupMode !== 'none') return { showNewGroup: false, showRemoveFromGroup: false, moveToGroups: [] }
  const current = groupOfProject(groups, projectKey)
  return {
    showNewGroup: !current,
    showRemoveFromGroup: current !== undefined,
    moveToGroups: groups.filter(({ id, projects }) => id !== current?.id && !hidden.includes(groupKey(id)) && projects.some((key) => shownProjectKeys.has(key)))
  }
}

/** The groups with the project in `groupId`, or in none with null. An emptied group stays: only Orca knows whether to delete it, and it is not drawn. */
export function placeProject(groups: readonly UserGroup[], projectKey: string, groupId: string | null): UserGroup[] {
  const canonical = canonicalHiddenKey(projectKey)
  // The group may be deleted in Orca while a menu offers it.
  if (groupId !== null && !groups.some(({ id }) => id === groupId)) return [...groups]
  return groups.map((group) => {
    if (group.projects.includes(canonical) === (group.id === groupId)) return group
    return { ...group, projects: group.id === groupId ? [...group.projects, canonical] : group.projects.filter((key) => key !== canonical) }
  })
}

/** The projects to move in Orca, so that they are grouped as in `next` instead of `before`; one absent from the tree is left alone. */
export function groupMoves(nodes: readonly TreeNode[], before: readonly UserGroup[], next: readonly UserGroup[]): { workspaceId: string; groupId: string | null }[] {
  if (before === next) return []
  return projectsOf(nodes)
    .map(({ key, workspaceId }) => ({ workspaceId, from: groupOfProject(before, key)?.id, groupId: groupOfProject(next, key)?.id ?? null }))
    .filter(({ from = null, groupId }) => from !== groupId)
    .map(({ workspaceId, groupId }) => ({ workspaceId, groupId }))
}

/**
 * Replaces `projectKey` with `nextKey` in the manual order so a newly created group takes the project's slot.
 * If `projectKey` is not yet in `currentOrder`, first adds the missing `visibleTopKeys` to its end, with `projectKey` replaced.
 */
export function replaceInManualOrder(
  currentOrder: readonly string[],
  visibleTopKeys: readonly string[],
  projectKey: string,
  nextKey: string
): string[] {
  const index = currentOrder.indexOf(projectKey)
  if (index !== -1) {
    const next = currentOrder.filter((key) => key !== nextKey)
    const at = next.indexOf(projectKey)
    next.splice(at, 1, nextKey)
    return next
  }
  // Saved keys are drawn first, in saved order, so appending the unsaved ones matches the screen and moves no absent key.
  const saved = new Set(currentOrder)
  return [...currentOrder, ...visibleTopKeys.filter((key) => !saved.has(key)).map((key) => (key === projectKey ? nextKey : key))]
}

function replaceOneWithMany(list: readonly string[], target: string, replacements: readonly string[]): string[] {
  const index = list.indexOf(target)
  if (index === -1) return [...list]
  const existing = new Set(list)
  existing.delete(target)
  const fresh = replacements.filter((key) => !existing.has(key))
  return [...list.slice(0, index), ...fresh, ...list.slice(index + 1)]
}

function replaceOneWithManyAtSlot(list: readonly string[], target: string, replacements: readonly string[]): string[] {
  const index = list.indexOf(target)
  if (index === -1) return [...list]
  const replacing = new Set(replacements)
  const before = list.slice(0, index).filter((key) => !replacing.has(key))
  const after = list.slice(index + 1).filter((key) => !replacing.has(key))
  return [...before, ...replacements, ...after]
}

/**
 * Favorites after a new group took `projectKeys`, the drop target first. `inFavorites`: the group was made there, so it
 * takes the target's slot; otherwise it is in `Projects`, and its projects leave Favorites.
 */
export function favoritesWithNewGroup(favorites: readonly string[], newGroupId: string, projectKeys: readonly string[], inFavorites: boolean): string[] {
  const taken = projectKeys.map(canonicalHiddenKey)
  const placed = inFavorites ? favorites.map((key) => (key === taken[0] ? groupKey(newGroupId) : key)) : favorites
  return placed.filter((key) => !taken.includes(key))
}

/** Adds a row to Favorites: a project leaves its group for it, and the projects of a group stop being favorites by themselves. */
export function favoriteWithGroups(
  favorites: readonly string[],
  groups: readonly UserGroup[],
  key: string,
  targetKey?: string,
  position?: 'before' | 'after'
): { favorites: string[]; groups: readonly UserGroup[] } {
  const added = addFavorite(favorites, key, targetKey, position)
  const groupId = groupIdFromKey(key)
  if (groupId === null) return { favorites: added, groups: groupOfProject(groups, key) ? placeProject(groups, key, null) : groups }
  return { favorites: added.filter((item) => groupOfProject(groups, item)?.id !== groupId), groups }
}

/** Hides `key` as `hideProject` does and takes a project out of its group. Returns only the lists to save. */
export function hideWithGroups(
  hidden: readonly string[],
  favorites: readonly string[],
  groups: readonly UserGroup[],
  nodes: readonly TreeNode[],
  key: string
): { hidden: string[]; favorites?: string[]; groups?: UserGroup[] } {
  const next = hideProject(hidden, favorites, nodes, key, groups)
  // Refused: the project left the tree while its menu was open, so it keeps its group.
  if (!next.hidden.includes(canonicalHiddenKey(key))) return { hidden: next.hidden }
  return {
    hidden: next.hidden,
    ...(next.favorites.length !== favorites.length ? { favorites: next.favorites } : {}),
    ...(groupOfProject(groups, key) ? { groups: placeProject(groups, key, null) } : {})
  }
}

/** The hidden group that holds the project `key`. */
export function hiddenGroupOf(hidden: readonly string[], groups: readonly UserGroup[], key: string): UserGroup | undefined {
  const group = groupOfProject(groups, key)
  return group && hidden.includes(groupKey(group.id)) ? group : undefined
}

/**
 * Unhides `key`: a project still in `from`, the hidden group it was in when the person unhid it, leaves that group.
 */
export function unhideWithGroups(hidden: readonly string[], groups: readonly UserGroup[], key: string, from: UserGroup | undefined): { hidden: string[]; groups?: UserGroup[] } {
  const canonical = canonicalHiddenKey(key)
  return {
    hidden: hidden.filter((item) => item !== canonical),
    ...(from && groupOfProject(groups, canonical)?.id === from.id ? { groups: placeProject(groups, canonical, null) } : {})
  }
}

/** Takes `projectKey` out of its group. If that group is a favorite, the project stays in Favorites, right after it. */
export function removeFromGroupWithFavorites(groups: readonly UserGroup[], favorites: readonly string[], projectKey: string): { groups: UserGroup[]; favorites?: string[] } {
  const canonical = canonicalHiddenKey(projectKey)
  const group = groupOfProject(groups, canonical)
  const next = { groups: placeProject(groups, canonical, null) }
  const at = group ? favorites.indexOf(groupKey(group.id)) + 1 : 0
  return at > 0 && !favorites.includes(canonical) ? { ...next, favorites: [...favorites.slice(0, at), canonical, ...favorites.slice(at)] } : next
}

export type UngroupState = {
  groups: readonly UserGroup[]
  favorites: readonly string[]
  hidden: readonly string[]
  manualOrder: ManualOrder
}

/**
 * Deletes `groupId` and leaves its projects in the section where the group was:
 * `Favorites` (at the group's position), `Hidden`, or `Projects` (expanding its slot in `manualOrder.flat`).
 * `drawn`: the projects in the order of their rows.
 */
export function ungroup({ groups, favorites, hidden, manualOrder }: UngroupState, groupId: string, drawn: readonly string[]): UngroupState {
  const group = groups.find(({ id }) => id === groupId)
  if (!group) return { groups, favorites, hidden, manualOrder }
  const key = groupKey(groupId)
  const freed = [...drawn.filter((item) => group.projects.includes(item)), ...group.projects.filter((item) => !drawn.includes(item))]
  return {
    groups: groups.filter((item) => item !== group),
    favorites: replaceOneWithMany(favorites, key, freed),
    hidden: replaceOneWithMany(hidden, key, freed),
    manualOrder: { ...manualOrder, flat: replaceOneWithManyAtSlot(manualOrder.flat, key, freed) }
  }
}
