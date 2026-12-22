// The open tabs of each workspace, from Orca's internal `session.tabs.*` calls and the CLI. Undocumented calls:
// docs/tabs.md and docs/host-api.md (`Tabs`) have the shapes and answers they were checked with.
import type { OrcaLink } from './orca-link'
import { agentKey, agentRows, normalizePath, oneLine, workspaceSuffix } from './titles'
import type { AgentState, TabAgent, TabKind, WorkspaceTab, WorkspaceTabs } from './types'

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const rows = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const KINDS: Record<string, TabKind | undefined> = { 'agent-session': 'chat', terminal: 'terminal', browser: 'browser', file: 'file', markdown: 'file' }
/** Shown for a tab Orca gives no title yet. */
const KIND_NAMES: Record<TabKind, string> = { chat: 'Chat', terminal: 'Terminal', browser: 'Browser', file: 'File', other: 'Tab' }

/** The key `agentKey` gives a workspace, from a snapshot's `<repo id>::<path>[::workspace:<uuid>]`; null for any other form. */
async function snapshotKey(worktree: string): Promise<string | null> {
  const cut = worktree.indexOf('::')
  if (cut < 0) return null
  const suffix = workspaceSuffix(worktree)
  return agentKey(normalizePath(worktree.slice(cut + 2, worktree.length - suffix.length)), suffix)
}

/** A terminal's entries, one per pane, as one tab: the active pane, else the first, stands for it. */
function terminalTab(panes: readonly Raw[], id: string, worktree: string): WorkspaceTab {
  const activeLeaf = isRaw(panes[0].parentLayout) ? panes[0].parentLayout.activeLeafId : undefined
  const pane = panes.find((entry) => entry.leafId === activeLeaf) ?? panes[0]
  const leafId = text(pane.leafId)
  const terminal = text(pane.terminal)
  // Orca's pane key, as `orca agent list` and agent events name a pane.
  return { kind: 'terminal', id, worktree, title: text(pane.title), leafId, paneKey: `${id}:${leafId}`, ...(terminal ? { terminal } : {}) }
}

/** `blocked`, `waiting` and `permission` all mean the agent needs a person. */
function agentState(state: string): AgentState {
  if (state === 'working') return 'working'
  return state === 'blocked' || state === 'waiting' || state === 'permission' ? 'waiting' : 'done'
}

/** What a chat adds to its tab. Its `chatStatus` is absent until the first turn. */
function chatFields(entry: Raw): Partial<WorkspaceTab> {
  const agent = text(entry.agent)
  const sessionId = text(entry.sessionId)
  const fields = { ...(agent ? { agent } : {}), ...(sessionId ? { sessionId } : {}) }
  const status = entry.chatStatus
  if (!isRaw(status)) return fields
  const state = agentState(text(status.state))
  // Orca moves `updatedAt` of idle chats too (all at once when it starts), so a finished turn is dated by its end.
  const endedAt = state === 'done' && isRaw(status.mainAgent) ? status.mainAgent.stateStartedAt : undefined
  const activeAt = typeof endedAt === 'number' ? endedAt : status.updatedAt
  const monitoring = state === 'working' && status.workingMode === 'monitoring'
  return { ...fields, state, ...(monitoring ? { monitoring } : {}), ...(typeof activeAt === 'number' ? { activeAt } : {}) }
}

/** When the user last looked at each agent, by pane key; null when Orca does not say, and then nothing is unread. */
async function readTimes(link: OrcaLink): Promise<Raw | null> {
  try {
    const answer = await link.runtime('agentActivity.marks', {})
    const marks = isRaw(answer) && isRaw(answer.marks) ? answer.marks.acknowledgedAgentsByPaneKey : null
    return isRaw(marks) ? marks : null
  } catch {
    // The dot is an extra: the tab list must not fail with it.
    return null
  }
}

/** A chat's pane key, or '' when its snapshot does not name it. */
function chatPaneKey(entry: Raw, snapshot: Raw): string {
  const senders = isRaw(snapshot.agentSenderAssociations) ? rows(snapshot.agentSenderAssociations.associations) : []
  return text(senders.find((sender) => sender.sessionId === entry.sessionId)?.paneKey)
}

/** An agent's turn is unread when it ended after the user's last look at its pane, also while its background work still runs: Orca marks the workspace then too. */
function isUnread(entry: Raw, snapshot: Raw, seen: Raw | null): boolean {
  const isChat = entry.type === 'agent-session'
  const status = isChat ? entry.chatStatus : entry.agentStatus
  if (!seen || !isRaw(status)) return false
  const main = isRaw(status.mainAgent) ? status.mainAgent : status
  if (agentState(text(main.state)) !== 'done' || status.restoredUnconfirmed === true || status.sessionBoundary === true) return false
  const paneKey = isChat ? chatPaneKey(entry, snapshot) : `${text(entry.parentTabId)}:${text(entry.leafId)}`
  return paneKey !== '' && typeof main.stateStartedAt === 'number' && main.stateStartedAt > Number(seen[paneKey] ?? 0)
}

function plainTab(entry: Raw, id: string, worktree: string): WorkspaceTab {
  const kind = KINDS[text(entry.type)] ?? 'other'
  return { kind, id, worktree, title: text(entry.title), ...(kind === 'chat' ? chatFields(entry) : {}) }
}

function snapshotTabs(snapshot: Raw, worktree: string, seen: Raw | null): WorkspaceTab[] {
  const entries = new Map<string, Raw[]>()
  for (const entry of rows(snapshot.tabs)) {
    const id = text(entry.parentTabId) || text(entry.id)
    if (id) entries.set(id, [...(entries.get(id) ?? []), entry])
  }
  const ordered = rows(snapshot.tabGroups).flatMap((group) => (Array.isArray(group.tabOrder) ? group.tabOrder.map(text) : []))
  // A snapshot may come without groups, and a tab just opened may not be in one yet: those follow in the listed order.
  const activeTabId = text(snapshot.activeTabId)
  const ids = new Set([...ordered.filter((id) => entries.has(id)), ...entries.keys()])
  return [...ids].map((id) => {
    const panes = entries.get(id) ?? []
    const paneKey = panes[0].type === 'agent-session' ? chatPaneKey(panes[0], snapshot) : ''
    const tab = panes[0].type === 'terminal' ? terminalTab(panes, id, worktree) : plainTab(panes[0], id, worktree)
    return {
      ...tab,
      ...(paneKey ? { paneKey } : {}),
      title: tab.title || KIND_NAMES[tab.kind],
      // For a terminal `activeTabId` names a pane, `<parentTabId>::<leafId>`.
      ...(activeTabId === id || activeTabId.startsWith(`${id}::`) ? { active: true as const } : {}),
      ...(panes.some((entry) => entry.isPinned === true) ? { pinned: true as const } : {}),
      ...(panes.some((entry) => isUnread(entry, snapshot, seen)) ? { unread: true as const } : {})
    }
  })
}

/** Every agent of an `orca agent list --json` answer that names its pane, for the tab rows. */
export function parseTabAgents(stdout: string): TabAgent[] {
  return (agentRows(stdout) ?? []).flatMap((row) => {
    const paneKey = text(row.paneKey)
    if (!paneKey) return []
    const sessionId = text(row.orcaSessionId)
    const message = oneLine(text(row.lastAssistantMessage))
    return [
      {
        paneKey,
        ...(sessionId ? { sessionId } : {}),
        state: agentState(text(row.state)),
        ...(typeof row.updatedAt === 'number' ? { updatedAt: row.updatedAt } : {}),
        ...(message ? { message } : {})
      }
    ]
  })
}

const address = (tab: WorkspaceTab): Raw => ({ worktree: `id:${tab.worktree}`, tabId: tab.id })

/** Brings a tab of the shown workspace to the front. The reply may still name the previous tab, so it is not read. */
export async function showTab(link: OrcaLink, tab: WorkspaceTab): Promise<void> {
  await link.runtime('session.tabs.activate', { ...address(tab), ...(tab.leafId ? { leafId: tab.leafId } : {}) })
}

/** The CLI's name for a terminal; Orca gives one only once it has started the terminal. */
function handleOf(tab: WorkspaceTab): string {
  if (!tab.terminal) throw new Error('Orca has not started this terminal yet')
  return tab.terminal
}

export async function renameTab(link: OrcaLink, tab: WorkspaceTab, name: string): Promise<void> {
  const fallback = 'Could not rename the tab'
  if (tab.kind === 'chat' && tab.sessionId) return link.cli(['chat', 'rename', '--session', tab.sessionId, '--name', name, '--json'], fallback)
  if (tab.kind === 'terminal') return link.cli(['terminal', 'rename', '--terminal', handleOf(tab), '--title', name, '--json'], fallback)
  throw new Error('This tab cannot be renamed')
}

/** Closes a tab; a split terminal goes with all its panes. */
export async function closeTab(link: OrcaLink, tab: WorkspaceTab): Promise<void> {
  if (tab.kind === 'terminal') return link.cli(['terminal', 'close', '--terminal', handleOf(tab), '--tab', '--json'], 'Could not close the terminal')
  if (tab.kind !== 'chat' && tab.kind !== 'browser') throw new Error('This tab cannot be closed')
  const answer = await link.runtime('session.tabs.close', { ...address(tab), reason: 'user' })
  // A refusal answers `closed: true` as well, and the tab stays.
  if (isRaw(answer) && answer.closed === true && answer.refused !== true) return
  const reason = isRaw(answer) ? text(answer.refusalReason) : ''
  throw new Error(`Orca did not close the tab${reason ? `: ${reason}` : ''}`)
}

/** Reads every open tab. Workspaces are matched as agent texts are: by real folder path plus `::workspace:` suffix. */
export async function loadTabs(link: OrcaLink, workspaces: readonly { id: string; path: string }[]): Promise<WorkspaceTabs> {
  const [answer, seen] = await Promise.all([link.runtime('session.tabs.listAll', {}), readTimes(link)])
  if (!isRaw(answer) || !Array.isArray(answer.snapshots)) throw new Error('Orca answered with an unknown tab list')
  const byKey = new Map<string, WorkspaceTab[]>()
  for (const snapshot of rows(answer.snapshots)) {
    const worktree = text(snapshot.worktree)
    const key = await snapshotKey(worktree)
    if (key !== null) byKey.set(key, [...(byKey.get(key) ?? []), ...snapshotTabs(snapshot, worktree, seen)])
  }
  const found: WorkspaceTabs = {}
  for (const { id, path } of workspaces) {
    const tabs = byKey.get(await agentKey(path, workspaceSuffix(id)))
    if (tabs && tabs.length > 0) found[id] = tabs
  }
  return found
}
