// Hidden projects section: pure state helpers, splitting, pruning, header attention and reveal. No DOM.
import { isOpenable, isPairedWorkspace, type Attention, type GroupNode, type TreeNode, type WorkspaceNode } from '../types'
import { buildFavoritesSection, canonicalKey, excludeFavorites } from './favorites'
import { groupKey, type UserGroup } from './groups'
import { hostsIn, splitByHost, type HostView } from './hosts'
import { pathTo, projectsOf, strongestBelow } from './rows'

export const HIDDEN_SECTION_KEY = 'section:hidden'
export const HIDDEN_PREFIX = 'hidden:'

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

export function isHiddenCopy(key: string): boolean {
  return key.startsWith(HIDDEN_PREFIX)
}

/** Hidden worktrees can't be favorited or unhidden individually. Paired ones have no workspace commands either. */
export function hasRowActions(node: TreeNode): boolean {
  if (node.kind === 'group') return node.userGroup === true
  return !(node.linked && isHiddenCopy(node.key) && isPairedWorkspace(node))
}

/** Strips `hidden:` and `fav:` prefixes to get the underlying project/workspace key. */
export function canonicalHiddenKey(key: string): string {
  const withoutHidden = key.startsWith(HIDDEN_PREFIX) ? key.slice(HIDDEN_PREFIX.length) : key
  return canonicalKey(withoutHidden)
}

/** Validates stored hidden project keys as a list of unique non-empty canonical strings. */
export function parseHidden(stored: unknown): string[] {
  if (!Array.isArray(stored)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of stored) {
    if (typeof item !== 'string' || item.length === 0) continue
    const key = canonicalHiddenKey(item)
    if (key.length === 0 || seen.has(key)) continue
    seen.add(key)
    result.push(key)
  }
  return result
}

/** Parses stored collapsed keys; defaults to hiding the Hidden section on first run (no stored state). */
export function parseCollapsed(stored: unknown): Set<string> {
  if (!Array.isArray(stored)) return new Set([HIDDEN_SECTION_KEY])
  return new Set(stored.filter((key): key is string => typeof key === 'string'))
}

/** Adds a project key to hidden if not already present. */
export function addHidden(hidden: readonly string[], key: string): string[] {
  const canonical = canonicalHiddenKey(key)
  if (canonical.length === 0 || hidden.includes(canonical)) return [...hidden]
  return [...hidden, canonical]
}

/** Removes a project key from hidden if present. */
export function removeHidden(hidden: readonly string[], key: string): string[] {
  const canonical = canonicalHiddenKey(key)
  if (!hidden.includes(canonical)) return [...hidden]
  return hidden.filter((item) => item !== canonical)
}

/** Drops hidden keys that no longer exist as projects in the tree (or in `validGroupKeys`). Returns null when nothing changed. */
export function pruneHidden(
  hidden: readonly string[],
  nodes: readonly TreeNode[],
  validGroupKeys?: ReadonlySet<string>
): string[] | null {
  if (hidden.length === 0) return null
  const valid = new Set(projectsOf(nodes).map((project) => project.key))
  const kept = hidden.filter((key) => valid.has(key) || (validGroupKeys?.has(key) ?? false))
  return kept.length === hidden.length ? null : kept
}

function collectNodeKeys(node: TreeNode, out: Set<string>): void {
  out.add(node.key)
  for (const child of node.children) collectNodeKeys(child, out)
}

/**
 * Hides a project or user group: adds its key to `hidden` and removes its key (and any of its project/worktree keys) from `favorites`.
 * Rejects non-project/non-group keys (e.g. linked worktrees or unknown keys) when `nodes` is provided.
 */
export function hideProject(
  hidden: readonly string[],
  favorites: readonly string[],
  nodes: readonly TreeNode[],
  key: string,
  userGroups: readonly UserGroup[] = []
): { hidden: string[]; favorites: string[] } {
  const canonical = canonicalHiddenKey(key)
  const group = userGroups.find((item) => groupKey(item.id) === canonical)
  if (group) {
    const nextHidden = addHidden(hidden, canonical)
    const removedKeys = new Set<string>([canonical])
    const projectSet = new Set(group.projects)
    for (const project of projectsOf(nodes)) {
      if (projectSet.has(project.key)) collectNodeKeys(project, removedKeys)
    }
    const nextFavorites = favorites.filter((fav) => !removedKeys.has(fav))
    return { hidden: nextHidden, favorites: nextFavorites }
  }
  const project = projectsOf(nodes).find((item) => item.key === canonical)
  if (!project) return { hidden: [...hidden], favorites: [...favorites] }
  const nextHidden = addHidden(hidden, canonical)
  const removedKeys = new Set<string>()
  collectNodeKeys(project, removedKeys)
  const nextFavorites = favorites.filter((fav) => !removedKeys.has(fav))
  return { hidden: nextHidden, favorites: nextFavorites }
}

function cloneHidden(node: WorkspaceNode): WorkspaceNode {
  return {
    ...node,
    key: `${HIDDEN_PREFIX}${node.key}`,
    children: node.children.map((child) => (child.kind === 'workspace' ? cloneHidden(child) : child))
  }
}

/** Builds the flat Hidden section sorted by label, or null when no projects or groups are hidden. */
export function buildHiddenSection(
  nodes: readonly TreeNode[],
  hidden: readonly string[],
  userGroups: readonly UserGroup[] = []
): GroupNode | null {
  if (hidden.length === 0) return null
  const hiddenSet = new Set(hidden)
  const allProjects = projectsOf(nodes)
  const projectByKey = new Map(allProjects.map((project) => [project.key, project]))
  const groupedHiddenProjects = new Set<string>()
  const children: TreeNode[] = []
  for (const group of userGroups) {
    const gKey = groupKey(group.id)
    if (!hiddenSet.has(gKey)) continue
    const groupProjects = group.projects
      .map((projectKey) => projectByKey.get(projectKey))
      .filter((project): project is WorkspaceNode => project !== undefined)
      .sort((a, b) => collator.compare(a.label, b.label))
      .map(cloneHidden)
    if (groupProjects.length === 0) continue
    for (const projectKey of group.projects) groupedHiddenProjects.add(projectKey)
    children.push({
      kind: 'group',
      key: `${HIDDEN_PREFIX}${gKey}`,
      label: group.name,
      userGroup: true,
      ...(group.color ? { color: group.color } : {}),
      children: groupProjects
    })
  }
  for (const project of allProjects) {
    if (hiddenSet.has(project.key) && !groupedHiddenProjects.has(project.key)) {
      children.push(cloneHidden(project))
    }
  }
  children.sort((a, b) => collator.compare(a.label, b.label))
  if (children.length === 0) return null
  return { kind: 'group', key: HIDDEN_SECTION_KEY, label: 'Hidden', section: true, children }
}

/** Removes hidden projects and groups (and their subtrees) from the tree, dropping folders that become empty. */
export function excludeHidden(
  nodes: readonly TreeNode[],
  hidden: ReadonlySet<string>,
  userGroups: readonly UserGroup[] = []
): TreeNode[] {
  if (hidden.size === 0) return [...nodes]
  const excluded = new Set(hidden)
  for (const group of userGroups) {
    if (hidden.has(groupKey(group.id))) {
      for (const projectKey of group.projects) excluded.add(projectKey)
    }
  }
  const walk = (list: readonly TreeNode[]): TreeNode[] => {
    const kept: TreeNode[] = []
    for (const node of list) {
      if (node.kind === 'workspace') {
        if (excluded.has(node.key)) continue
        kept.push(node)
      } else {
        if (excluded.has(node.key)) continue
        const children = walk(node.children)
        if (children.length === 0) continue
        if (
          !node.section &&
          !node.userGroup &&
          children.length === 1 &&
          children[0].kind === 'group' &&
          !children[0].section &&
          !children[0].userGroup
        ) {
          const only = children[0]
          const label = node.label === '/' ? `/${only.label}` : `${node.label}/${only.label}`
          kept.push({ ...only, label })
        } else {
          kept.push({ ...node, children })
        }
      }
    }
    return kept
  }
  return walk(nodes)
}

/** Splits the grouped tree into Favorites, main Projects, and Hidden sections; hidden projects/groups appear only in Hidden. */
export function splitSections(
  rawNodes: readonly TreeNode[],
  groupedNodes: readonly TreeNode[],
  favorites: readonly string[],
  hidden: readonly string[],
  userGroups: readonly UserGroup[] = [],
  hosts?: HostView
): { favSection: GroupNode | null; mainNodes: TreeNode[]; hiddenSection: GroupNode | null } {
  const hiddenSet = new Set(hidden)
  const hiddenSection = buildHiddenSection(rawNodes, hidden, userGroups)
  const visibleGrouped = hiddenSection ? excludeHidden(groupedNodes, hiddenSet, userGroups) : [...groupedNodes]
  const favSection = buildFavoritesSection(visibleGrouped, favorites, userGroups)
  const ungrouped = favSection ? excludeFavorites(visibleGrouped, new Set(favorites), userGroups) : visibleGrouped
  // Favorites and Hidden stay one list across hosts; only Projects is split.
  const mainNodes = hosts ? splitByHost(ungrouped, hosts, hostsIn(rawNodes, hosts.names)) : ungrouped
  return { favSection, mainNodes, hiddenSection }
}

/** Strongest attention mark among hidden projects while Hidden is collapsed; `'none'` when expanded or empty. */
export function hiddenHeaderAttention(hiddenSection: GroupNode | null, collapsed: boolean): Attention {
  if (!collapsed || !hiddenSection) return 'none'
  return strongestBelow(hiddenSection)
}

function findOpenableKey(nodes: readonly TreeNode[], workspaceId: string): string | null {
  for (const node of nodes) {
    if (isOpenable(node) && node.workspaceId === workspaceId) return node.key
    const below = findOpenableKey(node.children, workspaceId)
    if (below) return below
  }
  return null
}

export type RevealResult = {
  collapsed: Set<string>
  selectedKey: string | null
  pendingReveal: string | null
  found: boolean
}

/**
 * Computes the collapsed set and selection when revealing `workspaceId`.
 * Workspaces belonging to hidden projects are never revealed: Hidden stays collapsed and selection is unchanged.
 */
export function resolveReveal(
  rawNodes: readonly TreeNode[],
  groupedNodes: readonly TreeNode[],
  favorites: readonly string[],
  hidden: readonly string[],
  collapsed: ReadonlySet<string>,
  selectedKey: string | null,
  workspaceId: string,
  userGroups: readonly UserGroup[] = [],
  hosts?: HostView
): RevealResult {
  const { favSection, mainNodes, hiddenSection } = splitSections(rawNodes, groupedNodes, favorites, hidden, userGroups, hosts)
  const isIt = (node: TreeNode): boolean => isOpenable(node) && node.workspaceId === workspaceId
  const favAbove = favSection ? pathTo([favSection], isIt) : null
  const mainAbove = favAbove ? null : pathTo(mainNodes, isIt)
  if (favAbove && favSection) {
    const foundKey = findOpenableKey([favSection], workspaceId)
    return {
      collapsed: new Set([...collapsed].filter((key) => !favAbove.includes(key))),
      selectedKey: foundKey ?? selectedKey,
      pendingReveal: foundKey ? null : workspaceId,
      found: foundKey !== null
    }
  }
  if (mainAbove) {
    const foundKey = findOpenableKey(mainNodes, workspaceId)
    return {
      collapsed: new Set([...collapsed].filter((key) => !mainAbove.includes(key))),
      selectedKey: foundKey ?? selectedKey,
      pendingReveal: foundKey ? null : workspaceId,
      found: foundKey !== null
    }
  }
  const inHidden = hiddenSection ? findOpenableKey([hiddenSection], workspaceId) !== null : false
  return {
    collapsed: new Set(collapsed),
    selectedKey,
    pendingReveal: inHidden ? null : workspaceId,
    found: false
  }
}
