// Turns Orca's flat project and workspace lists into the folder tree the panel draws.
// Pure: no Orca calls, so the layout rules are testable in Node.
import type { Attention, GroupNode, TreeNode, WorkspaceNode } from './types'

export type ProjectRow = { id: string; name: string; path: string; hidden?: boolean }
export type ProjectLook = Pick<WorkspaceNode, 'icon' | 'color' | 'badgeColor'>
export type WorkspaceRow = {
  id: string
  name: string
  projectId?: string | null
  path: string
  hostId?: string | null
  branch: string | null
  status?: { state: string; unread: boolean; terminalCount?: number; lastActivityAt?: number | null }
}

function attentionOf(workspace: WorkspaceRow): Attention {
  const status = workspace.status
  if (!status) return 'none'
  if (status.state === 'permission') return 'permission'
  // As on Orca's card: work under way takes the mark, and the bold name tells of the unread result.
  if (status.state === 'working') return 'working'
  if (status.unread) return 'unread'
  return 'none'
}

/**
 * Where a project sits in the tree: the first folder under the home directory (shown as `~/Name`),
 * then every folder down to the project. A project outside home hangs straight off its parent folder.
 */
export function folderPath(projectPath: string, home: string | null): string[] {
  const path = projectPath.replace(/\/+$/, '')
  if (home && path.startsWith(`${home}/`)) {
    const parts = path.slice(home.length + 1).split('/')
    if (parts.length === 1) return ['~']
    return [`~/${parts[0]}`, ...parts.slice(1, -1)]
  }
  const cut = path.lastIndexOf('/')
  return [cut <= 0 ? '/' : path.slice(0, cut)]
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

function sortNodes(nodes: TreeNode[]): void {
  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'group' ? -1 : 1
    if (a.kind === 'workspace' && b.kind === 'workspace' && a.primary !== b.primary) return a.primary ? -1 : 1
    return collator.compare(a.label, b.label)
  })
  for (const node of nodes) sortNodes(node.children)
}

function workspaceNode(workspace: WorkspaceRow, label: string, linked: boolean): WorkspaceNode {
  const node: WorkspaceNode = {
    kind: 'workspace',
    key: `ws:${workspace.id}`,
    workspaceId: workspace.id,
    path: workspace.path,
    label,
    linked,
    attention: attentionOf(workspace),
    children: []
  }
  // The tree travels as JSON, so an absent detail is a missing key, never `undefined`.
  if (workspace.name !== label) node.name = workspace.name
  if (workspace.branch && workspace.branch !== label) node.detail = workspace.branch
  if (workspace.hostId === 'local') node.local = true
  // Only these have an identity (docs/workspace-calls.md, `Ids`).
  if (workspace.id.startsWith('identity:')) node.git = true
  if (workspace.status?.unread) node.unread = true
  const activeAt = workspace.status?.lastActivityAt
  if (activeAt) node.activeAt = activeAt
  const terminals = workspace.status?.terminalCount
  if (terminals) node.terminals = terminals
  return node
}

/** Puts each worktree under its parent, in place. One whose parent is not among `nodes`, or in a loop, stays at the top. */
function nestByParent(nodes: readonly WorkspaceNode[], parents: ReadonlyMap<string, string>): WorkspaceNode[] {
  const byId = new Map(nodes.map((node) => [node.workspaceId, node]))
  // The main checkout is always the first row of its project.
  const parentOf = ({ workspaceId, primary }: WorkspaceNode): WorkspaceNode | undefined => (primary ? undefined : byId.get(parents.get(workspaceId) ?? ''))
  const inLoop = (node: WorkspaceNode): boolean => {
    const seen = new Set<WorkspaceNode>()
    for (let above = parentOf(node); above && !seen.has(above); above = parentOf(above)) {
      if (above === node) return true
      seen.add(above)
    }
    return false
  }
  const top: WorkspaceNode[] = []
  for (const node of nodes) {
    const parent = inLoop(node) ? undefined : parentOf(node)
    ;(parent?.children ?? top).push(node)
  }
  return top
}

/**
 * One row per project (its main checkout), also one hidden in Orca, with its worktrees under it, each below its parent in Orca.
 * `parents`: the parent's workspace id by the child's. `groupOf`: the id of a project's group by the project's.
 */
export function buildTree(
  projects: readonly ProjectRow[],
  workspaces: readonly WorkspaceRow[],
  home: string | null,
  looks: ReadonlyMap<string, ProjectLook> = new Map(),
  parents: ReadonlyMap<string, string> = new Map(),
  groupOf: ReadonlyMap<string, string> = new Map()
): TreeNode[] {
  const byProject = new Map<string, WorkspaceRow[]>()
  for (const workspace of workspaces) {
    if (!workspace.projectId) continue
    const list = byProject.get(workspace.projectId)
    if (list) list.push(workspace)
    else byProject.set(workspace.projectId, [workspace])
  }

  const roots: TreeNode[] = []
  const groups = new Map<string, GroupNode>()
  const groupAt = (segments: readonly string[]): TreeNode[] => {
    let siblings = roots
    let key = 'g'
    for (const segment of segments) {
      key = `${key}/${segment}`
      let group = groups.get(key)
      if (!group) {
        group = { kind: 'group', key, label: segment, children: [] }
        groups.set(key, group)
        siblings.push(group)
      }
      siblings = group.children
    }
    return siblings
  }

  for (const project of projects) {
    const rows = byProject.get(project.id) ?? []
    const main = rows.find((row) => row.path === project.path) ?? rows[0]
    if (!main) continue
    const node = workspaceNode(main, project.name, false)
    if (project.hidden) node.hidden = true
    const groupId = groupOf.get(project.id)
    if (groupId) node.groupId = groupId
    // The main checkout shows its branch even when it matches the project name.
    if (main.branch) node.detail = main.branch
    const look = looks.get(project.id)
    if (look?.icon) node.icon = look.icon
    if (look?.color) node.color = look.color
    if (look?.badgeColor) node.badgeColor = look.badgeColor
    const others = rows.filter((row) => row !== main)
    if (others.length > 0) {
      // The project row only folds; the main checkout moves into the first child and takes the status and the branch.
      const primary = workspaceNode(main, project.name, true)
      primary.primary = true
      primary.key = `${primary.key}:primary`
      if (main.branch) primary.detail = main.branch
      node.attention = 'none'
      delete node.detail
      node.children = nestByParent([primary, ...others.map((row) => workspaceNode(row, row.name, true))], parents)
    }
    groupAt(folderPath(project.path, home)).push(node)
  }
  sortNodes(roots)
  return roots
}
