// The tabs under a workspace row: what each row shows and offers. Pure: no DOM.
// Tabs are not `children` of a workspace node: those are worktrees, and they stay in sight while the tabs are folded.
import { isOpenable, type AgentState, type Attention, type TabAgent, type TabKind, type TreeNode, type WorkspaceNode, type WorkspaceTab, type WorkspaceTabs } from '../types'
import type { DisplayOptions } from './display'
import type { PaneStates } from './monitoring'
import { isRateLimited } from './retry'

/** The open tabs, and what the panel knows of the agents in them. */
export type TabsView = {
  byWorkspace: Readonly<Record<string, readonly WorkspaceTab[]>>
  agents: readonly TabAgent[]
  panes: PaneStates
  /** Kinds of tabs that get no row. */
  hidden?: ReadonlySet<TabKind>
}

/** No tab rows: the `Tabs` switch is off. */
export const NO_TABS: TabsView = { byWorkspace: {}, agents: [], panes: new Map() }

/** The kinds of tabs switched off in Display options; a terminal with an agent in it is still a terminal. */
export function hiddenTabKinds({ terminalTabs, browserTabs, fileTabs }: Pick<DisplayOptions, 'terminalTabs' | 'browserTabs' | 'fileTabs'>): Set<TabKind> {
  const hidden = new Set<TabKind>()
  if (terminalTabs === 'hide') hidden.add('terminal')
  if (browserTabs === 'hide') hidden.add('browser')
  if (fileTabs === 'hide') hidden.add('file')
  return hidden
}

/** A tab's row. It is neither a folder nor a workspace, so code that reads `Row.node` must tell all three apart. */
export type TabNode = {
  kind: 'tab'
  key: string
  label: string
  workspaceId: string
  tab: WorkspaceTab
  attention: Attention
  /** Whether the row's menu offers `Rename`. */
  canRename: boolean
  canPin: boolean
  /** As in Orca, whose files and browser tabs have no colour. */
  canColor: boolean
  /** What `Copy Tab ID` copies. */
  reference: string
  /** Whether the tab has an agent, whose own ID `Copy Session ID` copies. */
  hasAgent: boolean
  /** Decides both the row's cross and the menu's `Close`; `confirm` asks first, since closing stops a process or a turn. A pinned tab is asked about always. */
  close: 'never' | 'now' | 'confirm' | 'check'
  /** The programs running in a terminal without an agent, maybe none named; an agent's own mark or age says more. */
  running?: string[]
  /** When the tab's agent was last active; absent without an agent. */
  activeAt?: number
  /** The agent's last reply, for the tooltip. */
  message?: string
}

export type RowNode = TreeNode | TabNode

/** The mark of a tab, in the order `applyMonitoring` uses for its workspace; `pane` is what the agent events said last. */
function tabAttention(state: AgentState | undefined, unread: boolean, pane: { monitoring: boolean; failed?: true } | undefined): Attention {
  if (state === 'waiting') return 'permission'
  if (pane?.failed) return 'failed'
  // As on Orca's card: work under way takes the mark, and the bold title tells of the unread result.
  if (state === 'working') return pane?.monitoring ? 'monitoring' : 'working'
  return unread ? 'unread' : 'none'
}

/** What the running mark means, for the tooltip and the accessible name. */
export function runningText(programs: readonly string[]): string {
  return programs.length > 0 ? `Running: ${programs.join(', ')}` : 'Running in background'
}

/** What the question before a terminal's close says; `programs` is empty when Orca could not name any. */
export function terminalCloseNote(programs: readonly string[]): string {
  return programs.length > 0
    ? `${runningText(programs)}. Closing stops everything in this terminal, in all its panes.`
    : 'Stops everything running in this terminal, in all its panes.'
}

/** The text Orca's own `Copy ID` (`Copy Tab ID` in its tab bar) gives for a tab, so an agent can find it. Orca calls a file tab `editor`. The tab list names a chat `agent-session:<session id>`, Orca's window as below (a few chats differ). */
function tabReference({ kind, id, sessionId, pageId, filePath }: WorkspaceTab): string {
  return [
    `orcaTabId: ${kind === 'chat' && sessionId ? `structured-agent-session-${sessionId}` : id}`,
    `tabKind: ${kind === 'file' ? 'editor' : kind}`,
    ...(pageId ? [`browserPageId: ${pageId}`] : []),
    ...(filePath ? [`filePath: ${filePath}`] : []),
    ...(sessionId ? [`orcaSessionId: ${sessionId}`] : [])
  ].join('\n')
}

/** Only what Orca can do to the tab. A file's unsaved edits are checked at the close itself. */
function tabActions(tab: WorkspaceTab): Pick<TabNode, 'canRename' | 'close'> {
  switch (tab.kind) {
    case 'chat':
      return { canRename: Boolean(tab.sessionId), close: tab.state === 'working' || tab.state === 'waiting' ? 'confirm' : 'now' }
    case 'terminal':
      // Both go by the terminal's handle, which Orca gives once it has started it.
      return { canRename: Boolean(tab.terminal), close: tab.terminal ? 'check' : 'never' }
    case 'browser':
    case 'file':
      return { canRename: false, close: 'now' }
    default:
      return { canRename: false, close: 'never' }
  }
}

/** What to ask before closing a tab, always one question; `idle` is what the check of a terminal proved. `busy` covers a pin too. */
export function closeQuestion({ close, tab }: Pick<TabNode, 'close' | 'tab'>, idle = close === 'now'): 'none' | 'pin' | 'unsaved' | 'busy' {
  if (!idle) return 'busy'
  // Edits in a tab without a pin are found by the close itself.
  if (!tab.pinned) return 'none'
  return tab.unsaved ? 'unsaved' : 'pin'
}

/** The key starts with the workspace row's own, so each section's copy has rows of its own. */
function tabNode(parent: WorkspaceNode, tab: WorkspaceTab, { agents, panes }: TabsView): TabNode {
  const agent = tab.kind === 'chat'
    ? agents.find(({ sessionId }) => sessionId !== undefined && sessionId === tab.sessionId)
    : agents.find(({ paneKey }) => paneKey === tab.paneKey)
  // A chat's tab says more, and sooner, than the agent list, which is read only on events.
  const { state, activeAt } = tab.kind === 'chat' ? tab : { state: agent?.state, activeAt: agent?.updatedAt }
  return {
    kind: 'tab',
    key: `${parent.key}/tab:${tab.id}`,
    label: tab.title,
    workspaceId: parent.workspaceId,
    tab,
    attention: tabAttention(state, tab.unread === true, panes.get(tab.paneKey ?? agent?.paneKey ?? '')),
    ...tabActions(tab),
    canPin: tab.kind !== 'other',
    canColor: tab.kind === 'chat' || tab.kind === 'terminal',
    reference: tabReference(tab),
    // `agent` is the shown pane's; a split terminal may have one in another pane.
    hasAgent: tab.kind === 'chat' || agents.some(({ paneKey }) => paneKey.startsWith(`${tab.id}:`)),
    ...(tab.running && !agent ? { running: tab.running } : {}),
    ...(activeAt ? { activeAt } : {}),
    ...(agent?.message ? { message: agent.message } : {})
  }
}

/** The tab rows of a node; only a workspace that opens on a click has any. */
export function shownTabs(node: TreeNode, tabs: TabsView): TabNode[] {
  return isOpenable(node) ? (tabs.byWorkspace[node.workspaceId] ?? []).filter(({ kind }) => !tabs.hidden?.has(kind)).map((tab) => tabNode(node, tab, tabs)) : []
}

/** The cache end that a workspace with open tabs shows itself: the one that comes first, when its tab has no row. */
export function hiddenCacheEnd(workspaceId: string, tabs: TabsView): number | undefined {
  const timed = (tabs.byWorkspace[workspaceId] ?? []).flatMap(({ kind, cacheEndsAt }) => (cacheEndsAt ? [{ kind, cacheEndsAt }] : []))
  const [first] = timed.sort((a, b) => a.cacheEndsAt - b.cacheEndsAt)
  return first && tabs.hidden?.has(first.kind) ? first.cacheEndsAt : undefined
}

/** The tree's row that opens this workspace. */
function findWorkspace(nodes: readonly TreeNode[], workspaceId: string): WorkspaceNode | undefined {
  for (const node of nodes) {
    const found = isOpenable(node) && node.workspaceId === workspaceId ? node : findWorkspace(node.children, workspaceId)
    if (found) return found
  }
  return undefined
}

/**
 * Whether `Sleep` may have something to close in a workspace. `tabs` is null while the panel does not know them: like a workspace
 * the tree does not have, that counts as open. A terminal counts by the live ones of the tree, since its tab stays when it sleeps.
 */
// shortcut: a chat already asleep counts as open, since the tab list does not tell it; read its sleep mark if Orca ever lists it
export function hasOpen(workspaceId: string, nodes: readonly TreeNode[], tabs: WorkspaceTabs | null): boolean {
  const node = findWorkspace(nodes, workspaceId)
  if (!node || !tabs || node.terminals) return true
  return (tabs[workspaceId] ?? []).some(({ kind }) => kind === 'chat' || kind === 'browser')
}

/** The list with `tabId` as its workspace's active tab; tabs that need no change stay the same objects. */
function withActive(tabs: WorkspaceTabs, workspaceId: string, tabId: string): WorkspaceTabs {
  const list = tabs[workspaceId]
  if (!list?.some(({ id }) => id === tabId)) return tabs
  return {
    ...tabs,
    [workspaceId]: list.map((tab) => {
      if ((tab.id === tabId) === (tab.active === true)) return tab
      const { active, ...rest } = tab
      return active ? rest : { ...rest, active: true as const }
    })
  }
}

/** How long after Orca opened a tab a new read may still name the previous one: Orca's own lag. */
const OPENED_HOLD_MS = 2000

/** What the reads of the tab list need from the panel. */
export type TabReadPanel = {
  /** Whether a read may start: the tabs are shown and the panel is visible. */
  canRead: () => boolean
  /** Whether the tabs are still shown when a read ends; a hidden panel keeps its answer. */
  shown: () => boolean
  read: () => Promise<WorkspaceTabs>
  /** The tabs on screen. */
  current: () => WorkspaceTabs
  /** Takes every list Orca gave, also an unchanged one; a failed read gives none. */
  record: (tabs: WorkspaceTabs) => void
  draw: (tabs: WorkspaceTabs) => void
  /** Shows why the list cannot be read; `clear` takes that message away by the number it gave. Null: not shown, so the next failed read tells again. */
  tell: (error: unknown) => number | null
  clear: (message: number) => void
}

/** Decides when the tab list is read, and what an answer does to the tabs and the message. */
export function tabReader({ canRead, shown, read, current, record, draw, tell, clear }: TabReadPanel): {
  request: () => Promise<void>
  poll: () => void
  /** Draws the tab as active at once, while `action` opens it in Orca. */
  open: (workspaceId: string, tabId: string, action: () => Promise<unknown>) => Promise<void>
} {
  let reading = false
  /** Something changed while a read was running, so its answer may be too old. */
  let again = false
  /** The message about an unreadable list, kept until a read succeeds so the poll does not repeat it. */
  let message: number | null = null

  /** The tab pressed last, drawn as active whatever an older list says; `opened` is when Orca had opened it, on a clock that is never set back. */
  let pressed: { workspaceId: string; tabId: string; opened: number } | null = null

  /** `began` is when the read of `found` started: one from before the open is too old however late it ends. */
  const show = (found: WorkspaceTabs, began: number): void => {
    if (pressed && began > pressed.opened && performance.now() > pressed.opened + OPENED_HOLD_MS) pressed = null
    const tabs = pressed ? withActive(found, pressed.workspaceId, pressed.tabId) : found
    if (JSON.stringify(tabs) !== JSON.stringify(current())) draw(tabs)
  }

  /** One read at a time; a request during it runs after it. */
  async function request(): Promise<void> {
    if (!canRead()) return
    if (reading) {
      again = true
      return
    }
    reading = true
    again = false
    const began = performance.now()
    try {
      const found = await read()
      if (message !== null) clear(message)
      message = null
      if (shown()) {
        record(found)
        show(found, began)
      }
    } catch (error: unknown) {
      // Orca only throttles the panel: the rows on screen are still good, and the next tick asks again.
      if (shown() && !isRateLimited(error)) {
        show({}, began)
        message ??= tell(error)
      }
    } finally {
      reading = false
      if (again) void request()
    }
  }
  return {
    request,
    poll: () => {
      // A tick during a slow read must not queue another one behind it.
      if (!reading) void request()
    },
    open: async (workspaceId, tabId, action) => {
      const mine = { workspaceId, tabId, opened: Infinity }
      pressed = mine
      show(current(), performance.now())
      try {
        await action()
        mine.opened = performance.now()
      } catch (error: unknown) {
        // The caller's next read shows the tab Orca really has.
        if (pressed === mine) pressed = null
        throw error
      }
    }
  }
}
