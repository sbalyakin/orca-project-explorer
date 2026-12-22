// The tabs under a workspace row: what each row shows and offers. Pure: no DOM.
// Tabs are not `children` of a workspace node, since a workspace with children is a project that only folds (`isProjectFolder`).
import { isOpenable, type AgentState, type Attention, type TabAgent, type TreeNode, type WorkspaceNode, type WorkspaceTab, type WorkspaceTabs } from '../types'
import type { PaneStates } from './monitoring'
import { isRateLimited } from './retry'

/** The open tabs, and what the panel knows of the agents in them. */
export type TabsView = {
  byWorkspace: Readonly<Record<string, readonly WorkspaceTab[]>>
  agents: readonly TabAgent[]
  panes: PaneStates
}

/** No tab rows: the `Tabs` switch is off. */
export const NO_TABS: TabsView = { byWorkspace: {}, agents: [], panes: new Map() }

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

/** What the play mark means, for the tooltip and the accessible name. */
export function runningText(programs: readonly string[]): string {
  return programs.length > 0 ? `Running: ${programs.join(', ')}` : 'Running in background'
}

/** What the question before a terminal's close says; `programs` is empty when Orca could not name any. */
export function terminalCloseNote(programs: readonly string[]): string {
  return programs.length > 0
    ? `${runningText(programs)}. Closing stops everything in this terminal, in all its panes.`
    : 'Stops everything running in this terminal, in all its panes.'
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
    ...(tab.running && !agent ? { running: tab.running } : {}),
    ...(activeAt ? { activeAt } : {}),
    ...(agent?.message ? { message: agent.message } : {})
  }
}

/** The tab rows of a node; only a workspace that opens on a click has any. */
export function shownTabs(node: TreeNode, tabs: TabsView): TabNode[] {
  return isOpenable(node) ? (tabs.byWorkspace[node.workspaceId] ?? []).map((tab) => tabNode(node, tab, tabs)) : []
}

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
  /** Shows why the list cannot be read; `clear` takes that message away by the number it gave. */
  tell: (error: unknown) => number
  clear: (message: number) => void
}

/** Decides when the tab list is read, and what an answer does to the tabs and the message. */
export function tabReader({ canRead, shown, read, current, record, draw, tell, clear }: TabReadPanel): { request: () => Promise<void>; poll: () => void } {
  let reading = false
  /** Something changed while a read was running, so its answer may be too old. */
  let again = false
  /** The message about an unreadable list, kept until a read succeeds so the poll does not repeat it. */
  let message: number | null = null

  const show = (tabs: WorkspaceTabs): void => {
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
    try {
      const found = await read()
      if (message !== null) clear(message)
      message = null
      if (shown()) {
        record(found)
        show(found)
      }
    } catch (error: unknown) {
      // Orca only throttles the panel: the rows on screen are still good, and the next tick asks again.
      if (shown() && !isRateLimited(error)) {
        show({})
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
    }
  }
}
