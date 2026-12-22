// Tells "an agent is working" from "an agent waits for background work".
// Orca's `workspace.list` folds both into `working`; its own sidebar tells them apart with an internal
// `workingMode` the plugin API does not pass. The `agent.status.changed` event is the only trace of it:
// the combined `state` stays `working` while a child or background task runs, but `mainAgent.state` is no
// longer `working` (checked 2026-11-18: `state: working` + `mainAgent: { state: done }` while the agent waited on a timer).
// The same event is the only trace of a failed turn: `mainAgent.outcome` (Orca 1.4.311), which `workspace.list` drops.
import type { Attention, TreeNode, WorkspaceNode, WorkspaceTabs } from '../types'

/** The parts of an `agent.status.changed` payload this module reads. */
export type AgentStatusEvent = {
  workspaceListId?: string
  paneKey: string
  state: string
  /** When Orca got this status, on the clock of a tab's `activeAt`. */
  receivedAt?: number
  mainAgent?: { state: string; outcome?: string }
}

/** Per pane: the workspace it belongs to, and whether it only waits for background work or its last turn failed, and when. */
export type PaneStates = Map<string, { workspaceId: string; monitoring: boolean; failed?: true; failedAt?: number }>

const NEEDS_PERSON = new Set(['permission', 'blocked', 'waiting'])

/** How Orca starts a chat's pane key; a terminal's starts with its tab id. */
const CHAT_PANE_PREFIX = 'structured-agent-session-'

/** Orca's "Failed" card badge: the main agent's turn ended in `failure` or `interruption` (`sidebar.cardSlot.failed`, 1.4.311). */
function lastTurnFailed(event: AgentStatusEvent): boolean {
  const main = event.mainAgent
  return main?.state === 'done' && (main.outcome === 'failure' || main.outcome === 'interruption') && !NEEDS_PERSON.has(event.state)
}

export function recordPane(panes: PaneStates, event: AgentStatusEvent): void {
  if (!event.workspaceListId) {
    panes.delete(event.paneKey)
  } else if (lastTurnFailed(event)) {
    panes.set(event.paneKey, { workspaceId: event.workspaceListId, monitoring: false, failed: true, failedAt: event.receivedAt })
  } else if (event.state === 'working') {
    const monitoring = event.mainAgent !== undefined && event.mainAgent.state !== 'working'
    panes.set(event.paneKey, { workspaceId: event.workspaceListId, monitoring })
  } else {
    panes.delete(event.paneKey)
  }
}

/**
 * Takes the state of every chat from the tab list, which also knows chats that sent no event since the panel opened.
 * Only events tell of a failed turn, so that mark stays until the chat works again; a list read before the failure
 * still says `working`, with an older `activeAt`.
 * A chat that is not in `tabs` is forgotten, even one only events told of: Orca sends no event when a chat closes.
 * A failed one is left to `dropGoneFailedPanes`.
 */
export function recordChats(panes: PaneStates, tabs: WorkspaceTabs): void {
  const listed = new Set(Object.values(tabs).flat().map(({ paneKey }) => paneKey))
  for (const [paneKey, { failed }] of panes) if (paneKey.startsWith(CHAT_PANE_PREFIX) && !listed.has(paneKey) && !failed) panes.delete(paneKey)
  for (const [workspaceId, list] of Object.entries(tabs)) {
    for (const { kind, paneKey, state, monitoring, activeAt = 0 } of list) {
      if (kind !== 'chat' || !paneKey) continue
      const pane = panes.get(paneKey)
      if (state === 'working' && !(pane?.failed && activeAt <= (pane.failedAt ?? 0))) panes.set(paneKey, { workspaceId, monitoring: monitoring === true })
      else if (!pane?.failed) panes.delete(paneKey)
    }
  }
}

/** The panes marked failed now; empty means the panel has no reason to ask which panes still exist. */
export function failedPaneKeys(panes: PaneStates): Set<string> {
  const keys = new Set<string>()
  for (const [paneKey, pane] of panes) if (pane.failed) keys.add(paneKey)
  return keys
}

/**
 * Forgets failed panes Orca no longer lists. Orca drops a pane's status when the pane closes or its workspace
 * sleeps and sends the plugin no event, so its "Failed" badge goes while ours would stay.
 * Only panes in `asked` (failed when the list was requested) can go: one that failed later may be missing from that list.
 * Returns true when a mark was dropped.
 */
export function dropGoneFailedPanes(panes: PaneStates, asked: ReadonlySet<string>, livePaneKeys: ReadonlySet<string>): boolean {
  let dropped = false
  for (const [paneKey, pane] of panes) {
    if (pane.failed && asked.has(paneKey) && !livePaneKeys.has(paneKey)) {
      panes.delete(paneKey)
      dropped = true
    }
  }
  return dropped
}

/** The ids of every workspace in the tree. */
export function workspaceIds(nodes: readonly TreeNode[]): Set<string> {
  const ids = new Set<string>()
  const walk = (list: readonly TreeNode[]): void => {
    for (const node of list) {
      if (node.kind === 'workspace') ids.add(node.workspaceId)
      walk(node.children)
    }
  }
  walk(nodes)
  return ids
}

/**
 * Forgets panes of workspaces that were in the previous tree and are not in this one (closed or removed while
 * their agent was working). A workspace the panel never saw is kept: its event may come before `tree.load` lists it.
 */
export function prunePanes(panes: PaneStates, before: ReadonlySet<string>, after: ReadonlySet<string>): void {
  for (const [paneKey, pane] of panes) if (before.has(pane.workspaceId) && !after.has(pane.workspaceId)) panes.delete(paneKey)
}

/**
 * Marks a workspace `failed` when a pane's last turn failed, unless it waits for permission (Orca's order).
 * Otherwise marks it `monitoring` when it is `working` and every working pane the panel has heard from only waits.
 * A workspace the panel has heard nothing about keeps its status: the panel may have opened after the event.
 */
export function applyMonitoring(nodes: readonly TreeNode[], panes: PaneStates): TreeNode[] {
  const byWorkspace = new Map<string, boolean>()
  const failed = new Set<string>()
  for (const { workspaceId, monitoring, failed: turnFailed } of panes.values()) {
    if (turnFailed) failed.add(workspaceId)
    else byWorkspace.set(workspaceId, monitoring && byWorkspace.get(workspaceId) !== false)
  }
  const statusOf = (node: WorkspaceNode): Attention => {
    if (node.attention !== 'permission' && failed.has(node.workspaceId)) return 'failed'
    return node.attention === 'working' && byWorkspace.get(node.workspaceId) ? 'monitoring' : node.attention
  }
  const mark = (node: TreeNode): TreeNode => {
    const children = node.children.map(mark)
    if (node.kind === 'group') return { ...node, children }
    return { ...node, attention: statusOf(node), children }
  }
  return nodes.map(mark)
}
