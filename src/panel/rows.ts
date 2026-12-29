// Flattens the tree into the rows the panel draws and moves a selection through them.
// Pure: no DOM, so the rules are testable in Node.
import { TAB_COLORS } from '../tab-colors'
import { ATTENTION_LEVELS, isOpenable, type Attention, type ParentChoice, type TreeNode, type WorkspaceNode } from '../types'
import { detailFor } from './display'
import { isChosen, type Chosen } from './selection'
import { hiddenCacheEnd, NO_TABS, runningText, shownTabs, type RowNode, type TabsView } from './tab-rows'
import type { ViewState } from './view'

export type Row = {
  node: RowNode
  depth: number
  parentKey: string | null
  expandable: boolean
  expanded: boolean
  /** The node's own status, or the strongest one below it while the node is folded shut. */
  attention: Attention
  /** The cache timer of a workspace's own row. With its tabs open they tell of theirs, and the tree's value can be older than the tab list. */
  cacheEndsAt?: number
  /** The colour of the project the row belongs to; absent when it is unknown or the row is of no project. */
  projectColor?: string
}

export type RowMarks = {
  /** The row the keys act on; it has no look of its own. */
  selectedKey: string | null
  /** The workspaces selected for one menu. */
  chosen: Chosen
  currentWorkspaceId: string | null
  menuKey: string | null
}

/** Only selection and menu changes can skip computing the visible rows. */
export function rowMarksOnly(patch: object): boolean {
  return Object.keys(patch).every((key) => key === 'selectedKey' || key === 'chosen' || key === 'currentWorkspaceId' || key === 'menuKey')
}

/** What is on screen in Orca: the open workspace's own row, and the row of its active tab. */
export function isCurrentRow(node: RowNode, currentWorkspaceId: string | null): boolean {
  const canBeCurrent = node.kind === 'tab' ? node.tab.active === true : isOpenable(node)
  return canBeCurrent && node.kind !== 'group' && node.workspaceId === currentWorkspaceId
}

/** A tab of the open workspace: it lies inside that workspace's card border. */
export function isInCurrentCard(node: RowNode, currentWorkspaceId: string | null): boolean {
  return node.kind === 'tab' && node.workspaceId === currentWorkspaceId
}

/** A tab of a selected workspace: the selection ring takes it in. */
export function isInChosen(node: RowNode, chosen: Chosen): boolean {
  return node.kind === 'tab' && chosen.has(node.workspaceId)
}

export function rowMarksChanged(node: RowNode, before: RowMarks, after: RowMarks): boolean {
  return (node.key === before.selectedKey) !== (node.key === after.selectedKey) ||
    (node.key === before.menuKey) !== (node.key === after.menuKey) ||
    isChosen(node, before.chosen) !== isChosen(node, after.chosen) ||
    isInChosen(node, before.chosen) !== isInChosen(node, after.chosen) ||
    isCurrentRow(node, before.currentWorkspaceId) !== isCurrentRow(node, after.currentWorkspaceId) ||
    isInCurrentCard(node, before.currentWorkspaceId) !== isInCurrentCard(node, after.currentWorkspaceId)
}

/** Snapshot the inputs to one row, not its subtree. Tooltips read the live titles map when opened. */
export function rowRenderKey(row: Row, state: ViewState, isFavorite: boolean): string {
  const { node } = row
  return JSON.stringify([
    node.kind === 'tab' ? node : { ...node, children: node.children.length }, row.depth, row.parentKey, row.expandable, row.expanded, row.attention, row.cacheEndsAt, row.projectColor,
    node.kind === 'group' && node.userGroup ? latestActiveAt(node) : null,
    node.kind === 'tab' ? null : detailFor(node, state.detailMode, state.titles), isFavorite,
    node.key === state.selectedKey, node.key === state.menuKey, isChosen(node, state.chosen), isInChosen(node, state.chosen), isCurrentRow(node, state.currentWorkspaceId),
    isInCurrentCard(node, state.currentWorkspaceId),
    state.folderMark, state.guides, state.projectColor, state.showTime, state.showWave, state.showCacheTimer, state.showTabIcons, state.draggable,
    state.favoritesDraggable, state.hiddenDraggable, state.groupsDraggable
  ])
}

/** Match complete row snapshots within one section. A -1 needs a new row; undefined is an invalidated snapshot. */
export function matchRowKeys(previous: readonly (string | undefined)[], next: readonly string[]): { reuse: number[]; remove: number[] } {
  const reuse = new Array<number>(next.length).fill(-1)
  const remove: number[] = []
  // On ordinary status updates most rows stay put. Avoid hashing those snapshots (including image data).
  const positions = new Map<string, number>()
  next.forEach((key, index) => {
    if (previous[index] === key) reuse[index] = index
    else positions.set(key, index)
  })
  previous.forEach((key, index) => {
    if (reuse[index] === index) return
    const target = key === undefined ? undefined : positions.get(key)
    if (target === undefined || reuse[target] !== -1) remove.push(index)
    else reuse[target] = index
  })
  return { reuse, remove }
}

function stronger(a: Attention, b: Attention): Attention {
  return ATTENTION_LEVELS.indexOf(a) >= ATTENTION_LEVELS.indexOf(b) ? a : b
}

export function strongestBelow(node: TreeNode): Attention {
  let result: Attention = node.kind === 'workspace' ? node.attention : 'none'
  for (const child of node.children) result = stronger(result, strongestBelow(child))
  return result
}

/** Latest `activeAt` timestamp across a node and all of its descendants, or `undefined` when none is recorded. */
export function latestActiveAt(node: TreeNode): number | undefined {
  let latest = node.kind === 'workspace' ? node.activeAt : undefined
  for (const child of node.children) {
    const childAt = latestActiveAt(child)
    if (childAt !== undefined && (latest === undefined || childAt > latest)) latest = childAt
  }
  return latest
}

function ownText(node: TreeNode): string {
  if (node.kind !== 'workspace') return node.label
  const parts = [node.label]
  if (node.projectLabel) parts.push(node.projectLabel)
  if (node.detail) parts.push(node.detail)
  return parts.join(' ')
}

/**
 * Keeps a node that matches, or has a match below it; a matching folder or project keeps everything under it, a worktree only its matches.
 * A status section never matches by its title ("work" must not pull in the whole `Working` section).
 */
export function filterNodes(nodes: readonly TreeNode[], needle: string): TreeNode[] {
  const kept: TreeNode[] = []
  for (const node of nodes) {
    const isSection = node.kind === 'group' && node.section
    if (!isSection && ownText(node).toLowerCase().includes(needle)) {
      kept.push(isOpenable(node) ? { ...node, children: filterNodes(node.children, needle) } : node)
      continue
    }
    const children = filterNodes(node.children, needle)
    if (children.length > 0) kept.push({ ...node, children })
  }
  return kept
}

/** Whether a row folds: a folder or a project by its children, a workspace by its tabs alone, so the worktrees under it stay in sight. */
const folds = (node: TreeNode, tabs: TabsView): boolean => (isOpenable(node) ? shownTabs(node, tabs).length > 0 : node.children.length > 0)

const OPEN_TABS = 'tabs-open:'

/** A row's entry in the `collapsed` set. Folders start open and are listed once folded; tabs start folded, so a workspace is listed once opened. */
export function foldKey(node: RowNode): string {
  return node.kind !== 'tab' && isOpenable(node) ? OPEN_TABS + node.key : node.key
}

function isFolded(key: string, collapsed: ReadonlySet<string>): boolean {
  return collapsed.has(key) !== key.startsWith(OPEN_TABS)
}

/** Folds or opens the rows with these fold keys, keeping the rest of the set. */
export function setFolded(collapsed: ReadonlySet<string>, keys: readonly string[], folded: boolean): Set<string> {
  const next = new Set(collapsed)
  for (const key of keys) {
    if (folded !== key.startsWith(OPEN_TABS)) next.add(key)
    else next.delete(key)
  }
  return next
}

/** The fold keys of every row that folds. */
export function containerKeys(nodes: readonly TreeNode[], tabs: TabsView = NO_TABS): string[] {
  return nodes.flatMap((node) => [...(folds(node, tabs) ? [foldKey(node)] : []), ...containerKeys(node.children, tabs)])
}

/** True when there is something to fold and every folder is folded: the toolbar then offers "expand". */
export function allCollapsed(nodes: readonly TreeNode[], collapsed: ReadonlySet<string>, tabs: TabsView = NO_TABS): boolean {
  const keys = containerKeys(nodes, tabs)
  return keys.length > 0 && keys.every((key) => isFolded(key, collapsed))
}

/** Expands or collapses only `nodes`, keeping collapsed keys from other sections (such as Favorites) intact. */
export function toggleAllCollapsed(nodes: readonly TreeNode[], collapsed: ReadonlySet<string>, tabs: TabsView = NO_TABS): Set<string> {
  return setFolded(collapsed, containerKeys(nodes, tabs), !allCollapsed(nodes, collapsed, tabs))
}

/**
 * While a filter is set every folder opens, so no match hides behind a collapsed one. A workspace's tabs come right
 * after its own row; the filter never looks at their titles, so they stay as the user left them.
 */
export function visibleRows(nodes: readonly TreeNode[], collapsed: ReadonlySet<string>, filter: string, tabs: TabsView = NO_TABS): Row[] {
  const needle = filter.trim().toLowerCase()
  const roots = needle ? filterNodes(nodes, needle) : nodes
  const rows: Row[] = []
  const walk = (level: readonly TreeNode[], depth: number, parentKey: string | null, colorAbove?: string): void => {
    for (const node of level) {
      // A worktree has its project's colour from the row above; a favorite one, which stands alone, has it itself.
      const color = node.kind === 'group' ? undefined : node.linked && node.projectLabel === undefined ? colorAbove : node.color
      const projectColor = color ? { projectColor: color } : {}
      const expandable = folds(node, tabs)
      const expanded = expandable && ((needle !== '' && !isOpenable(node)) || !isFolded(foldKey(node), collapsed))
      const own: Attention = node.kind === 'workspace' ? node.attention : 'none'
      const attention = expandable && !expanded && !isOpenable(node) ? strongestBelow(node) : own
      const cacheEndsAt = !isOpenable(node) ? undefined : expanded ? hiddenCacheEnd(node.workspaceId, tabs) : node.cacheEndsAt
      rows.push({ node, depth, parentKey, expandable, expanded, attention, ...(cacheEndsAt ? { cacheEndsAt } : {}), ...projectColor })
      if (expanded) for (const tab of shownTabs(node, tabs)) rows.push({ node: tab, depth: depth + 1, parentKey: node.key, expandable: false, expanded: false, attention: tab.attention, ...projectColor })
      if (expanded || isOpenable(node)) walk(node.children, depth + 1, node.key, color)
    }
  }
  walk(roots, 0, null)
  return rows
}

function attentionWords(attention: Attention): string | null {
  switch (attention) {
    case 'none':
      return null
    case 'monitoring':
      return 'Monitoring background tasks'
    case 'working':
      return 'Agent working'
    case 'unread':
      return 'Unread'
    case 'failed':
      return 'Last turn failed'
    case 'permission':
      return 'Waiting for permission'
    default: {
      const unreachable: never = attention
      return String(unreachable)
    }
  }
}

/** Whether the row's name is bold. Another mark may take the dot's place, as Orca's card has it; a row without any mark is not bold. */
export function isUnreadRow({ node, attention }: Row): boolean {
  if (attention === 'unread') return true
  return attention !== 'none' && ((node.kind === 'tab' && node.tab.unread === true) || (node.kind === 'workspace' && node.unread === true))
}

const GIT_WORDS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'Untracked', C: 'Copied' }

/** What a row's tooltip and accessible name say: its label, branch and status, so the dot's colour is not the only sign. */
export function rowDescription(row: Row): string {
  const { node } = row
  const parts = [node.kind === 'workspace' && node.detail ? `${node.label} · ${node.detail}` : node.label]
  if (node.kind === 'workspace' && node.folder) parts.push(node.folder)
  if (node.kind === 'tab' && node.tab.pinned) parts.push('Pinned')
  if (node.kind === 'tab' && node.tab.color) parts.push(`Tab color: ${TAB_COLORS.find(({ value }) => value === node.tab.color)?.name ?? node.tab.color}`)
  if (node.kind === 'tab' && node.tab.forked) parts.push('Forked chat')
  if (node.kind === 'tab' && node.tab.git) parts.push(GIT_WORDS[node.tab.git])
  if (node.kind === 'tab' && node.tab.unsaved) parts.push('Unsaved')
  const status = attentionWords(row.attention)
  if (status) parts.push(node.kind === 'group' ? `${status} inside` : status)
  if (node.kind === 'tab' && node.running) parts.push(runningText(node.running))
  if (row.attention !== 'unread' && isUnreadRow(row)) parts.push('Unread')
  return parts.join(' · ')
}

/** Keys of the folders above a node, for revealing it. */
export function pathTo(nodes: readonly TreeNode[], predicate: (node: TreeNode) => boolean): string[] | null {
  for (const node of nodes) {
    if (predicate(node)) return []
    const below = pathTo(node.children, predicate)
    if (below) return [node.key, ...below]
  }
  return null
}

export type NavKey = 'up' | 'down' | 'left' | 'right' | 'home' | 'end'
/** `toggle.key` is a fold key (`foldKey`). */
export type NavResult = { selectedKey: string | null; toggle?: { key: string; expanded: boolean } }

export function navigate(rows: readonly Row[], selectedKey: string | null, key: NavKey): NavResult {
  if (rows.length === 0) return { selectedKey: null }
  const index = rows.findIndex((row) => row.node.key === selectedKey)
  const row = index >= 0 ? rows[index] : undefined
  const select = (target: number): NavResult => ({ selectedKey: rows[Math.max(0, Math.min(rows.length - 1, target))].node.key })
  switch (key) {
    case 'up':
      return select(index < 0 ? 0 : index - 1)
    case 'down':
      return select(index + 1)
    case 'home':
      return select(0)
    case 'end':
      return select(rows.length - 1)
    case 'left':
      if (!row) return select(0)
      if (row.expanded) return { selectedKey, toggle: { key: foldKey(row.node), expanded: false } }
      return { selectedKey: row.parentKey ?? selectedKey }
    case 'right':
      if (!row) return select(0)
      if (row.expandable && !row.expanded) return { selectedKey, toggle: { key: foldKey(row.node), expanded: true } }
      return row.expanded ? select(index + 1) : { selectedKey }
    default: {
      const unreachable: never = key
      return { selectedKey: String(unreachable) }
    }
  }
}

/**
 * Whether `Edit Details…` of a workspace row offers the name. A rename shows only on a row that draws the workspace's own name:
 * a project row and the `primary` child draw the project's name instead.
 */
export function canRename(node: WorkspaceNode): boolean {
  return node.linked && !node.primary
}

/** The number a status section shows: its projects, counting those inside user groups. */
export function sectionCount(node: TreeNode): number {
  return projectsOf(node.children).length
}

/** Every project (a main checkout, not a linked worktree), in tree order. */
export function projectsOf(nodes: readonly TreeNode[]): WorkspaceNode[] {
  const found: WorkspaceNode[] = []
  for (const node of nodes) {
    if (node.kind === 'workspace' && !node.linked) found.push(node)
    else found.push(...projectsOf(node.children))
  }
  return found
}

/** The project a workspace belongs to: itself when it is a main checkout, else the project above it. */
export function projectOf(nodes: readonly TreeNode[], workspaceId: string | null): WorkspaceNode | null {
  if (!workspaceId) return null
  return projectsOf(nodes).find((project) => project.workspaceId === workspaceId || hasWorkspace(project.children, workspaceId)) ?? null
}

const byLabel = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

/** The rows of a list of workspaces: a main checkout has the name of its project, as in the tree, and a worktree stands after it. One outside the tree has Orca's name alone. */
export function workspaceChoices(nodes: readonly TreeNode[], workspaces: readonly ParentChoice[]): { id: string; label: string; project: WorkspaceNode | null }[] {
  return workspaces
    .map(({ workspaceId, name }) => {
      const project = projectOf(nodes, workspaceId)
      if (!project) return { id: workspaceId, label: name, project }
      return { id: workspaceId, label: project.workspaceId === workspaceId ? project.label : `${project.label} / ${name}`, project }
    })
    .sort((a, b) => byLabel.compare(a.label, b.label))
}

function hasWorkspace(nodes: readonly TreeNode[], workspaceId: string): boolean {
  return nodes.some((node) => (node.kind === 'workspace' && node.workspaceId === workspaceId) || hasWorkspace(node.children, workspaceId))
}

type Look = Pick<WorkspaceNode, 'icon' | 'color' | 'badgeColor'>

/** Gives the workspaces of a tree that came without icons and colours the ones they had in an earlier tree. In place. */
export function keepLooks(nodes: TreeNode[], earlier: readonly TreeNode[]): void {
  const looks = new Map<string, Look>()
  const collect = (list: readonly TreeNode[]): void => {
    for (const node of list) {
      if (node.kind === 'workspace' && (node.icon || node.color)) looks.set(node.key, { icon: node.icon, color: node.color, badgeColor: node.badgeColor })
      collect(node.children)
    }
  }
  const apply = (list: TreeNode[]): void => {
    for (const node of list) {
      const look = node.kind === 'workspace' ? looks.get(node.key) : undefined
      if (node.kind === 'workspace' && look) {
        if (look.icon) node.icon = look.icon
        if (look.color) node.color = look.color
        if (look.badgeColor) node.badgeColor = look.badgeColor
      }
      apply(node.children)
    }
  }
  collect(earlier)
  apply(nodes)
}
