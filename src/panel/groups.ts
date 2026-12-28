// User-made project groups: pure state helpers, parsing, creation, editing, and ungrouping. No DOM.
import type { TreeNode } from '../types'
import { normalizeGroupColor } from './group-color'
import { canonicalHiddenKey, hideProject } from './hidden'
import type { ManualOrder } from './manual-order'

export const GROUPS_STORAGE_KEY = 'groups:v1'
export const GROUP_PREFIX = 'group:'

export type UserGroup = {
  id: string
  name: string
  projects: string[]
  /** One of `TAB_COLORS`; absent draws the group uncoloured. */
  color?: string
}

/** `group` with `color` set, or without a colour field when `color` is not a palette colour. */
function withColor(group: UserGroup, color: unknown): UserGroup {
  const base: UserGroup = { id: group.id, name: group.name, projects: group.projects }
  const kept = normalizeGroupColor(color)
  return kept ? { ...base, color: kept } : base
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

/** Generates a unique group id not already used in `existing`. */
export function generateGroupId(existing: readonly UserGroup[]): string {
  const used = new Set(existing.map((group) => group.id))
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    if (!used.has(candidate)) return candidate
  }
  return `g-${Date.now()}-${existing.length}`
}

/**
 * Validates stored groups: drops invalid entries (non-object, non-string/empty id or name, empty groups,
 * non-string/empty project keys) and keeps each project key only in the first group that lists it.
 */
export function parseGroups(stored: unknown): UserGroup[] {
  if (!Array.isArray(stored)) return []
  const seenIds = new Set<string>()
  const seenProjects = new Set<string>()
  const result: UserGroup[] = []
  for (const item of stored) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    if (typeof record.id !== 'string' || record.id.trim() === '') continue
    if (seenIds.has(record.id)) continue
    if (typeof record.name !== 'string') continue
    const name = record.name.trim()
    if (name === '') continue
    if (!Array.isArray(record.projects)) continue
    const projects: string[] = []
    for (const rawKey of record.projects) {
      if (typeof rawKey !== 'string' || rawKey === '') continue
      const key = canonicalHiddenKey(rawKey)
      if (key === '' || seenProjects.has(key)) continue
      seenProjects.add(key)
      projects.push(key)
    }
    if (projects.length === 0) continue
    seenIds.add(record.id)
    const color = normalizeGroupColor(record.color)
    result.push(color ? { id: record.id, name, projects, color } : { id: record.id, name, projects })
  }
  return result
}

export function groupOfProject(groups: readonly UserGroup[], projectKey: string): UserGroup | undefined {
  const canonical = canonicalHiddenKey(projectKey)
  return groups.find((group) => group.projects.includes(canonical))
}

export type ProjectGroupMenu = {
  showNewGroup: boolean
  showRemoveFromGroup: boolean
  moveToGroups: UserGroup[]
}

/**
 * Decides which group items a project row menu shows and which target groups `Move to group` lists:
 * a group with none of its projects in `shownProjectKeys` is not drawn, so it is not offered.
 */
export function projectGroupMenu(
  groups: readonly UserGroup[],
  projectKey: string,
  groupMode: 'folder' | 'status' | 'none',
  shownProjectKeys: ReadonlySet<string>
): ProjectGroupMenu {
  if (groupMode !== 'none') {
    return { showNewGroup: false, showRemoveFromGroup: false, moveToGroups: [] }
  }
  const current = groupOfProject(groups, projectKey)
  const drawn = groups.filter((group) => group.projects.some((key) => shownProjectKeys.has(key)))
  if (current) {
    return {
      showNewGroup: false,
      showRemoveFromGroup: true,
      moveToGroups: drawn.filter((group) => group.id !== current.id)
    }
  }
  return {
    showNewGroup: true,
    showRemoveFromGroup: false,
    moveToGroups: drawn
  }
}

/** Removes `projectKey` from whichever group contains it, deleting the group if it becomes empty. */
export function removeProjectFromGroup(groups: readonly UserGroup[], projectKey: string): UserGroup[] {
  const canonical = canonicalHiddenKey(projectKey)
  const result: UserGroup[] = []
  for (const group of groups) {
    if (!group.projects.includes(canonical)) {
      result.push(group)
      continue
    }
    const remaining = group.projects.filter((key) => key !== canonical)
    if (remaining.length > 0) result.push({ ...group, projects: remaining })
  }
  return result
}

/**
 * Creates a new group containing `projectKeys` (removing them from any previous groups, deleting emptied ones).
 * Returns `null` when `name` is empty or whitespace-only, or when no valid project keys remain.
 */
export function createGroup(
  groups: readonly UserGroup[],
  name: string,
  projectKeys: string | readonly string[],
  id?: string,
  color?: string | null
): { groups: UserGroup[]; group: UserGroup } | null {
  const trimmed = name.trim()
  if (trimmed === '') return null
  const rawList = typeof projectKeys === 'string' ? [projectKeys] : projectKeys
  const projects: string[] = []
  for (const rawKey of rawList) {
    const canonical = canonicalHiddenKey(rawKey)
    if (canonical === '' || projects.includes(canonical)) continue
    projects.push(canonical)
  }
  if (projects.length === 0) return null
  let cleaned: UserGroup[] = [...groups]
  for (const key of projects) {
    cleaned = removeProjectFromGroup(cleaned, key)
  }
  const group = withColor({ id: id ?? generateGroupId(cleaned), name: trimmed, projects }, color)
  return { groups: [...cleaned, group], group }
}

/**
 * Sets a group's name and colour while keeping its id and projects; no colour clears it.
 * Returns `null` when `name` is empty or whitespace-only.
 */
export function editGroup(groups: readonly UserGroup[], groupId: string, name: string, color?: string | null): UserGroup[] | null {
  const trimmed = name.trim()
  if (trimmed === '') return null
  return groups.map((group) => (group.id === groupId ? withColor({ ...group, name: trimmed }, color) : group))
}

export type GroupPlacement = {
  position: 'before' | 'after'
  targetKey?: string
}

/** Moves `projectKey` into `targetGroupId`, removing it from any previous group (deleting an emptied group). */
export function moveProjectToGroup(
  groups: readonly UserGroup[],
  projectKey: string,
  targetGroupId: string,
  placement?: GroupPlacement
): UserGroup[] {
  const canonical = canonicalHiddenKey(projectKey)
  if (!groups.some((group) => group.id === targetGroupId)) return [...groups]
  const result: UserGroup[] = []
  for (const group of groups) {
    if (group.id === targetGroupId) {
      let projects: string[]
      if (placement) {
        const without = group.projects.filter((key) => key !== canonical)
        if (placement.targetKey) {
          const target = canonicalHiddenKey(placement.targetKey)
          const index = without.indexOf(target)
          if (index !== -1) {
            const insertAt = placement.position === 'before' ? index : index + 1
            projects = [...without.slice(0, insertAt), canonical, ...without.slice(insertAt)]
          } else {
            projects = [...without, canonical]
          }
        } else if (placement.position === 'after') {
          projects = [canonical, ...without]
        } else {
          projects = [...without, canonical]
        }
      } else {
        projects = group.projects.includes(canonical) ? group.projects : [...group.projects, canonical]
      }
      result.push({ ...group, projects })
      continue
    }
    const remaining = group.projects.filter((key) => key !== canonical)
    if (remaining.length > 0) result.push({ ...group, projects: remaining })
  }
  return result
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
 * Removes any `group:<id>` keys whose groups no longer exist in `groups`,
 * and optionally removes `excludeKey` (canonicalized) from `list`.
 */
export function syncGroupKeys(
  list: readonly string[],
  groups: readonly UserGroup[],
  excludeKey?: string
): string[] {
  const activeGroupKeys = new Set(groups.map((group) => groupKey(group.id)))
  const excluded = excludeKey ? canonicalHiddenKey(excludeKey) : null
  return list.filter((key) => {
    if (excluded && key === excluded) return false
    if (isUserGroupKey(key) && !activeGroupKeys.has(key)) return false
    return true
  })
}

/**
 * Favorites after a new group took `projectKeys`, the drop target first. `inFavorites`: the group was made there, so it
 * takes the target's slot; otherwise it is in `Projects`, and its projects leave Favorites.
 */
export function favoritesWithNewGroup(
  favorites: readonly string[],
  groups: readonly UserGroup[],
  newGroupId: string,
  projectKeys: readonly string[],
  inFavorites: boolean
): string[] {
  const target = canonicalHiddenKey(projectKeys[0])
  const placed = inFavorites ? favorites.map((key) => (key === target ? groupKey(newGroupId) : key)) : favorites
  return projectKeys.reduce<string[]>((list, key) => syncGroupKeys(list, groups, key), [...placed])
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
  if (groupOfProject(groups, key)) {
    const nextGroups = removeProjectFromGroup(groups, key)
    return { hidden: next.hidden, favorites: syncGroupKeys(next.favorites, nextGroups), groups: nextGroups }
  }
  return next.favorites.length !== favorites.length ? next : { hidden: next.hidden }
}

/** The hidden group that holds the project `key`. */
export function hiddenGroupOf(hidden: readonly string[], groups: readonly UserGroup[], key: string): UserGroup | undefined {
  const group = groupOfProject(groups, key)
  return group && hidden.includes(groupKey(group.id)) ? group : undefined
}

/**
 * Unhides `key`: a project still in `from`, the hidden group it was in when the person unhid it, leaves that group
 * (and the group's key leaves `hidden` if that empties and deletes the group);
 * otherwise removes `key` directly from `hidden`.
 */
export function unhideWithGroups(
  hidden: readonly string[],
  groups: readonly UserGroup[],
  key: string,
  from: UserGroup | undefined
): { hidden: string[]; groups: UserGroup[]; groupsChanged: boolean } {
  const canonical = canonicalHiddenKey(key)
  if (from && groupOfProject(groups, canonical)?.id === from.id) {
    const nextGroups = removeProjectFromGroup(groups, canonical)
    const nextHidden = syncGroupKeys(hidden, nextGroups, canonical)
    return { hidden: nextHidden, groups: nextGroups, groupsChanged: true }
  }
  return { hidden: hidden.filter((item) => item !== canonical), groups: [...groups], groupsChanged: false }
}

/**
 * Removes `projectKey` from its group and updates `favorites` so that if the group was favorited,
 * the removed project stays in `favorites` (directly after the group if the group still exists,
 * or at the group's former slot if removing the project emptied and deleted the group).
 */
export function removeProjectFromGroupWithFavorites(
  groups: readonly UserGroup[],
  favorites: readonly string[],
  projectKey: string
): { groups: UserGroup[]; favorites: string[]; favoritesChanged: boolean } {
  const canonical = canonicalHiddenKey(projectKey)
  const currentGroup = groupOfProject(groups, canonical)
  const nextGroups = removeProjectFromGroup(groups, canonical)
  let nextFavorites = syncGroupKeys(favorites, nextGroups)
  if (currentGroup && favorites.includes(groupKey(currentGroup.id)) && !nextFavorites.includes(canonical)) {
    const gKey = groupKey(currentGroup.id)
    if (nextFavorites.includes(gKey)) {
      const at = nextFavorites.indexOf(gKey)
      nextFavorites = [...nextFavorites.slice(0, at + 1), canonical, ...nextFavorites.slice(at + 1)]
    } else {
      const at = favorites.indexOf(gKey)
      nextFavorites = [...nextFavorites.slice(0, at), canonical, ...nextFavorites.slice(at)]
    }
  }
  const favoritesChanged =
    nextFavorites.length !== favorites.length || nextFavorites.some((key, i) => key !== favorites[i])
  return { groups: nextGroups, favorites: nextFavorites, favoritesChanged }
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
 * A hidden group stays for its projects not in `loaded`: Orca cannot be asked to hide them, so only the group keeps them hidden.
 */
export function ungroup(
  state: UngroupState,
  groupId: string,
  loaded: ReadonlySet<string>
): { groups: UserGroup[]; favorites: string[]; hidden: string[]; manualOrder: ManualOrder } {
  const group = state.groups.find((item) => item.id === groupId)
  if (!group) {
    return {
      groups: [...state.groups],
      favorites: [...state.favorites],
      hidden: [...state.hidden],
      manualOrder: { folder: [...state.manualOrder.folder], flat: [...state.manualOrder.flat] }
    }
  }
  const gKey = groupKey(groupId)
  const absent = state.hidden.includes(gKey) ? group.projects.filter((key) => !loaded.has(key)) : []
  const groups = state.groups.flatMap((item) => (item.id !== groupId ? [item] : absent.length > 0 ? [{ ...item, projects: absent }] : []))
  /** What takes the group's place in a list. */
  const freed = [...(absent.length > 0 ? [gKey] : []), ...group.projects.filter((key) => !absent.includes(key))]
  const favorites = state.favorites.includes(gKey)
    ? replaceOneWithMany(state.favorites, gKey, freed)
    : [...state.favorites]
  const hidden = state.hidden.includes(gKey)
    ? replaceOneWithMany(state.hidden, gKey, freed)
    : [...state.hidden]
  const flat = state.manualOrder.flat.includes(gKey)
    ? replaceOneWithManyAtSlot(state.manualOrder.flat, gKey, freed)
    : [...state.manualOrder.flat]
  return {
    groups,
    favorites,
    hidden,
    manualOrder: { folder: [...state.manualOrder.folder], flat }
  }
}
