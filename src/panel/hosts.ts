// Host sections of the Projects list and the host filter. Pure: no DOM.
import type { GroupNode, TreeNode } from '../types'

export const LOCAL_HOST = 'local'
const HOST_PREFIX = 'host:'

/** What the Projects list needs to split by host: names from the worker and the hosts the person turned off. */
export type HostView = { names: Readonly<Record<string, string>>; hidden: readonly string[] }

export function hostIcon(hostId: string): 'monitor' | 'server' {
  return hostId === LOCAL_HOST ? 'monitor' : 'server'
}

/** Nested status sections also start with `host:` but are not host headers. */
export function hostSectionIcon(key: string): 'monitor' | 'server' | null {
  return key && isTopContainer(key) ? hostIcon(key.slice(HOST_PREFIX.length)) : null
}

export function hostSectionKey(hostId: string): string {
  return `${HOST_PREFIX}${hostId}`
}

/**
 * A row directly under a host section counts as top level for drag-and-drop, as it would without sections.
 * A folder or status section under a host (`host:ssh:a/g/~`) does not: host ids carry no `/`.
 */
export function isTopContainer(container: string): boolean {
  return container === '' || (container.startsWith(HOST_PREFIX) && !container.includes('/', HOST_PREFIX.length))
}

/**
 * Where a project leaving its group may land: the section of the project's own host when the group sits directly
 * under a host section (a group can mix hosts), else the group's parent as without sections.
 */
export function groupDropContainer(groupParent: string, projectHost: string | undefined): string {
  return groupParent !== '' && isTopContainer(groupParent) ? hostSectionKey(projectHost ?? LOCAL_HOST) : groupParent
}

/** Keys of the rows that count as top level of Projects: a host section stands for the rows directly under it. */
export function topLevelKeys(nodes: readonly TreeNode[]): string[] {
  return nodes.flatMap((node) => (node.kind === 'group' && node.section && isTopContainer(node.key) ? node.children.map((child) => child.key) : [node.key]))
}

/**
 * The host of a project row. A user group belongs to the host most of its projects are on, ties going to this machine,
 * then the smaller id: the sort order must not move a group between hosts.
 */
function hostOf(node: TreeNode): string | null {
  if (node.kind === 'workspace') return node.host ?? LOCAL_HOST
  if (!node.userGroup) return null
  const counts = new Map<string, number>()
  for (const child of node.children) {
    const host = hostOf(child)
    if (host) counts.set(host, (counts.get(host) ?? 0) + 1)
  }
  const rank = (host: string): string => (host === LOCAL_HOST ? '' : host)
  return [...counts].sort(([a, m], [b, n]) => n - m || (rank(a) < rank(b) ? -1 : 1))[0]?.[0] ?? null
}

/** Every host with a project in `nodes`, this machine first, then by name. */
export function hostsIn(nodes: readonly TreeNode[], names: Readonly<Record<string, string>>): string[] {
  const found = new Set<string>()
  const walk = (level: readonly TreeNode[]): void => {
    for (const node of level) {
      const host = hostOf(node)
      if (host) found.add(host)
      else walk(node.children)
    }
  }
  walk(nodes)
  const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })
  return [...found].sort((a, b) => (a === LOCAL_HOST ? -1 : b === LOCAL_HOST ? 1 : collator.compare(names[a] ?? a, names[b] ?? b)))
}

/** The part of the tree on one host; folders and status sections outside this machine get the host in their key, so two hosts never share a key. */
function onHost(nodes: readonly TreeNode[], host: string): TreeNode[] {
  const kept: TreeNode[] = []
  for (const node of nodes) {
    const own = hostOf(node)
    if (own !== null) {
      if (own === host) kept.push(node)
      continue
    }
    const children = onHost(node.children, host)
    if (children.length === 0) continue
    kept.push({ ...node, ...(host === LOCAL_HOST ? {} : { key: `${hostSectionKey(host)}/${node.key}` }), children })
  }
  return kept
}

/**
 * The Projects list split into one section per host, each drawn as its own tree, with hosts the person turned off left out.
 * `hosts` are those of the whole tree (`hostsIn`), Favorites and Hidden included: with fewer than two there are no sections
 * and no filter. A user group sits whole on the host of most of its projects.
 */
export function splitByHost(nodes: readonly TreeNode[], view: HostView, hosts = hostsIn(nodes, view.names)): TreeNode[] {
  if (hosts.length < 2) return [...nodes]
  const hidden = new Set(view.hidden)
  return hosts
    .filter((host) => !hidden.has(host))
    .map((host): GroupNode => ({
      kind: 'group',
      key: hostSectionKey(host),
      label: view.names[host] ?? host,
      section: true,
      children: onHost(nodes, host)
    }))
    .filter((section) => section.children.length > 0)
}
