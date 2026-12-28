// The open tabs of each workspace, from Orca's internal `session.tabs.*` calls and the CLI. Undocumented calls:
// docs/tabs.md and docs/tab-calls.md have the shapes and answers they were checked with.
import type { GitStatus } from './gitstatus'
import type { FileIcon } from './icontheme'
import { callOrCli, type OrcaLink } from './orca-link'
import { agentKey, agentRows, normalizePath, oneLine, workspaceSuffix } from './titles'
import type { AgentState, TabAgent, TabKind, TerminalActivity, WorkspaceTab, WorkspaceTabs } from './types'

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const rows = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const KINDS: Record<string, TabKind | undefined> = { 'agent-session': 'chat', terminal: 'terminal', browser: 'browser', file: 'file', markdown: 'file' }
/** Shown for a tab Orca gives no title yet. */
const KIND_NAMES: Record<TabKind, string> = { chat: 'Chat', terminal: 'Terminal', browser: 'Browser', file: 'File', other: 'Tab' }

/** The workspace's folder in `<repo id>::<path>[::workspace:<uuid>]`. */
const rootOf = (worktree: string): string => worktree.slice(worktree.indexOf('::') + 2, worktree.length - workspaceSuffix(worktree).length)

/** The key `agentKey` gives a workspace, from a snapshot's `<repo id>::<path>[::workspace:<uuid>]`; null for any other form. */
async function snapshotKey(worktree: string): Promise<string | null> {
  const cut = worktree.indexOf('::')
  if (cut < 0) return null
  return agentKey(normalizePath(rootOf(worktree)), workspaceSuffix(worktree))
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
  const fields = { ...(agent ? { agent } : {}), ...(sessionId ? { sessionId } : {}), ...(entry.forked === true ? { forked: true as const } : {}) }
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

/** The agent of an entry whose own turn is over, also while its background work still runs: Orca marks the workspace then too. Null for any other. */
function endedTurn(entry: Raw, snapshot: Raw): { paneKey: string; endedAt: number } | null {
  const isChat = entry.type === 'agent-session'
  const status = isChat ? entry.chatStatus : entry.agentStatus
  if (!isRaw(status)) return null
  const main = isRaw(status.mainAgent) ? status.mainAgent : status
  if (agentState(text(main.state)) !== 'done' || status.restoredUnconfirmed === true || status.sessionBoundary === true) return null
  const paneKey = isChat ? chatPaneKey(entry, snapshot) : `${text(entry.parentTabId)}:${text(entry.leafId)}`
  return paneKey !== '' && typeof main.stateStartedAt === 'number' ? { paneKey, endedAt: main.stateStartedAt } : null
}

/** When the cache of a Claude agent among these entries runs out first: `ttlMs` after its turn ended. */
function cacheEnd(entries: readonly Raw[], ttlMs: number): number | undefined {
  if (!ttlMs) return undefined
  const ends = entries.flatMap((entry) => {
    const isChat = entry.type === 'agent-session'
    const status = isChat ? entry.chatStatus : entry.agentStatus
    if (!isRaw(status) || text(isChat ? entry.agent : status.agentType) !== 'claude') return []
    const main = isRaw(status.mainAgent) ? status.mainAgent : status
    if (agentState(text(main.state)) !== 'done' || status.restoredUnconfirmed === true || status.sessionBoundary === true) return []
    // A quit agent: its status stays on the pane, which is a plain shell now.
    if (status.resumeRetired === true) return []
    // As Orca's own timer. Not for a chat: its `chatStatus` never has the texts.
    if (!isChat && main.outcome === 'failure' && !text(status.prompt) && !text(status.lastAssistantMessage)) return []
    return typeof main.stateStartedAt === 'number' ? [main.stateStartedAt + ttlMs] : []
  })
  return ends.length > 0 ? Math.min(...ends) : undefined
}

/** `cacheEnd` of each workspace by its id, for the tree: the tab list alone, without the checks of `loadTabs`. */
export async function loadCacheEnds(link: OrcaLink, workspaces: readonly { id: string; path: string }[], ttlMs: number): Promise<Map<string, number>> {
  const answer = await link.runtime('session.tabs.listAll', {})
  if (!isRaw(answer) || !Array.isArray(answer.snapshots)) throw new Error('Orca answered with an unknown tab list')
  const byKey = new Map<string, Raw[]>()
  for (const snapshot of rows(answer.snapshots)) {
    const key = await snapshotKey(text(snapshot.worktree))
    if (key !== null) byKey.set(key, [...(byKey.get(key) ?? []), ...rows(snapshot.tabs)])
  }
  const found = new Map<string, number>()
  for (const { id, path } of workspaces) {
    const end = cacheEnd(byKey.get(await agentKey(path, workspaceSuffix(id))) ?? [], ttlMs)
    if (end !== undefined) found.set(id, end)
  }
  return found
}

/** Only an image Orca has ready: the panel cannot load a web address, and `data:,` stands for a page without an icon. */
function faviconField({ faviconUrl }: Raw): Pick<WorkspaceTab, 'favicon'> {
  return typeof faviconUrl === 'string' && faviconUrl.startsWith('data:image/') ? { favicon: faviconUrl } : {}
}

/** Always six lower-case digits, as in `TAB_COLORS`: Orca passes on a short `#f00` from `defaultTabs` in `orca.yaml` as written. */
function colorField({ color }: Raw): Pick<WorkspaceTab, 'color'> {
  if (typeof color !== 'string') return {}
  const full = color.toLowerCase().replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3')
  return /^#[0-9a-f]{6}$/.test(full) ? { color: full } : {}
}

/** What Orca's tab bar adds to the name of one file's diff. A combined diff has its own name. */
const DIFF_SUFFIXES: Record<string, string | undefined> = { unstaged: 'diff', staged: 'diff', branch: 'branch diff', commit: 'commit diff' }

function diffFields({ mode, diffSource }: Raw, title: string): Partial<WorkspaceTab> {
  if (mode !== 'diff') return {}
  const suffix = DIFF_SUFFIXES[text(diffSource)]
  return { diff: true, ...(suffix && title ? { title: `${title} (${suffix})` } : {}) }
}

function plainTab(entry: Raw, id: string, worktree: string): WorkspaceTab {
  const kind = KINDS[text(entry.type)] ?? 'other'
  const tab = { kind, id, worktree, title: text(entry.title) }
  const pageId = text(entry.browserPageId)
  const filePath = text(entry.filePath)
  const relativePath = markedPath(entry)
  if (kind === 'chat') return { ...tab, ...chatFields(entry) }
  if (kind === 'browser') return { ...tab, ...(pageId ? { pageId } : {}), ...faviconField(entry) }
  if (kind === 'file') return { ...tab, ...(filePath ? { filePath } : {}), ...(relativePath ? { relativePath } : {}), ...diffFields(entry, tab.title) }
  return tab
}

/** The path of a file tab in its workspace, or ''. A combined diff stands for many files, so it has no mark or path of one. */
const markedPath = (entry: Raw): string => (KINDS[text(entry.type)] === 'file' && !text(entry.diffSource).startsWith('combined') ? text(entry.relativePath) : '')

async function snapshotTabs(link: OrcaLink, snapshot: Raw, worktree: string, seen: Raw | null, isLocal: boolean, fileIcon?: FileIcon, gitStatus?: GitStatus, ttlMs = 0): Promise<WorkspaceTab[]> {
  const entries = new Map<string, Raw[]>()
  for (const entry of rows(snapshot.tabs)) {
    const id = text(entry.parentTabId) || text(entry.id)
    if (id) entries.set(id, [...(entries.get(id) ?? []), entry])
  }
  const ordered = rows(snapshot.tabGroups).flatMap((group) => (Array.isArray(group.tabOrder) ? group.tabOrder.map(text) : []))
  // A snapshot may come without groups, and a tab just opened may not be in one yet: those follow in the listed order.
  const activeTabId = text(snapshot.activeTabId)
  const ids = new Set([...ordered.filter((id) => entries.has(id)), ...entries.keys()])
  const paths = [...new Set([...entries.values()].map(([entry]) => markedPath(entry)).filter(Boolean))]
  const marks = gitStatus?.(worktree, rootOf(worktree), paths)
  return Promise.all([...ids].map(async (id) => {
    const panes = entries.get(id) ?? []
    // Orca has not started a terminal without a handle, so nothing can run in it.
    const started = panes.filter((entry) => entry.type === 'terminal' && text(entry.terminal))
    const { running, programs } = started.length > 0 ? await soon(panesActivity(link, started), UNKNOWN) : UNKNOWN
    const paneKey = panes[0].type === 'agent-session' ? chatPaneKey(panes[0], snapshot) : ''
    const tab = panes[0].type === 'terminal' ? terminalTab(panes, id, worktree) : plainTab(panes[0], id, worktree)
    // A diff keeps Orca's compare mark, so only a plain file asks the icon theme.
    const image = tab.kind === 'file' && !tab.diff && text(panes[0].filePath) ? await fileIcon?.(text(panes[0].filePath)) : undefined
    const ended = seen ? panes.flatMap((entry) => endedTurn(entry, snapshot) ?? []) : []
    const git = (await marks)?.get(markedPath(panes[0]))
    const cacheEndsAt = cacheEnd(panes, ttlMs)
    return {
      ...tab,
      ...(git ? { git } : {}),
      ...(cacheEndsAt ? { cacheEndsAt } : {}),
      ...(tab.kind === 'file' && isLocal ? { local: true as const } : {}),
      ...(tab.kind === 'file' && panes[0].isDirty === true ? { unsaved: true as const } : {}),
      ...(image ? { fileIcon: image } : {}),
      ...(paneKey ? { paneKey } : {}),
      title: tab.title || KIND_NAMES[tab.kind],
      // For a terminal `activeTabId` names a pane, `<parentTabId>::<leafId>`.
      ...(activeTabId === id || activeTabId.startsWith(`${id}::`) ? { active: true as const } : {}),
      ...(panes.some((entry) => entry.isPinned === true) ? { pinned: true as const } : {}),
      ...(tab.kind === 'chat' || tab.kind === 'terminal' ? colorField(panes[0]) : {}),
      ...(ended.length > 0 ? { endedPanes: ended.map((turn) => turn.paneKey) } : {}),
      // Unread: the turn ended after the user's last look at its pane.
      ...(ended.some((turn) => turn.endedAt > Number(seen?.[turn.paneKey] ?? 0)) ? { unread: true as const } : {}),
      ...(running ? { running: programs } : {})
    }
  }))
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
  // `--flag=value`: a separate name that starts with `--` is read as a flag.
  if (tab.kind === 'chat' && tab.sessionId) {
    const { sessionId } = tab
    const answer = await callOrCli(link, 'agentSession.rename', { sessionId, name }, ['chat', 'rename', '--session', sessionId, `--name=${name}`, '--json'], fallback)
    if (isRaw(answer) && answer.applied === false) throw new Error('Not renamed: the name has no visible text.')
  } else if (tab.kind === 'terminal') {
    const terminal = handleOf(tab)
    await callOrCli(link, 'terminal.rename', { terminal, title: name }, ['terminal', 'rename', '--terminal', terminal, `--title=${name}`, '--json'], fallback)
  } else throw new Error('This tab cannot be renamed')
}

export async function setTabPinned(link: OrcaLink, tab: WorkspaceTab, isPinned: boolean): Promise<void> {
  await link.runtime('session.tabs.setTabProps', { ...address(tab), isPinned })
}

export async function setTabColor(link: OrcaLink, tab: WorkspaceTab, color: string | null): Promise<void> {
  await link.runtime('session.tabs.setTabProps', { ...address(tab), color })
}

/** Marks the tab's agents, not its workspace. Orca answers before its marks change, so a read right after can still give the old ones. */
export async function setTabUnread(link: OrcaLink, tab: WorkspaceTab, unread: boolean): Promise<void> {
  if (!tab.endedPanes?.length) throw new Error('This tab has no finished agent')
  await link.runtime('agentActivity.setRead', { paneKeys: tab.endedPanes, read: !unread })
}

const UNKNOWN: TerminalActivity = { idle: false, running: false, programs: [] }
/** A check took 1 to 36 ms. */
const POLL_CHECK_MS = 1000

/** What one pane runs; a pane Orca cannot check counts as busy. */
async function paneActivity(link: OrcaLink, terminal: string): Promise<TerminalActivity> {
  try {
    const answer = await link.runtime('terminal.inspectProcess', { terminal })
    const process = isRaw(answer) && isRaw(answer.process) ? answer.process : {}
    // Not `hasChildProcesses`: it is false for a failed check too.
    if (process.idleShellProven === true) return { idle: true, running: false, programs: [] }
    const program = oneLine(text(process.foregroundProcess))
    // A background job has no name, only the evidence.
    return { idle: false, running: program !== '' || process.childProcessEvidence === 'children', programs: program ? [program] : [] }
  } catch {
    return UNKNOWN
  }
}

async function panesActivity(link: OrcaLink, panes: readonly Raw[]): Promise<TerminalActivity> {
  const found = await Promise.all(panes.map((pane) => paneActivity(link, text(pane.terminal))))
  return {
    idle: found.length > 0 && found.every(({ idle }) => idle),
    running: found.some(({ running }) => running),
    programs: [...new Set(found.flatMap(({ programs }) => programs))]
  }
}

/** The answer, or `fallback` when it takes too long: a stuck terminal must not hold up the whole tab list, nor the cache timer the tree. */
export function soon<T>(answer: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<T>((done) => (timer = setTimeout(() => done(fallback), POLL_CHECK_MS)))
  return Promise.race([answer, late]).finally(() => clearTimeout(timer))
}

/** What Orca lists now for the tab's workspace; the panel's own list can be 3 s old. */
async function entriesNow(link: OrcaLink, tab: WorkspaceTab): Promise<Raw[]> {
  const answer = await link.runtime('session.tabs.listAll', {})
  return rows(isRaw(answer) ? answer.snapshots : [])
    .filter((snapshot) => text(snapshot.worktree) === tab.worktree)
    .flatMap((snapshot) => rows(snapshot.tabs))
}

/** What runs in a terminal tab. Its panes are read anew: the panel knows only the shown one. */
export async function tabActivity(link: OrcaLink, tab: WorkspaceTab): Promise<TerminalActivity> {
  const panes = (await entriesNow(link, tab)).filter((entry) => entry.type === 'terminal' && text(entry.parentTabId) === tab.id)
  return panesActivity(link, panes)
}

const providerSessionId = (source: unknown): string => (isRaw(source) && isRaw(source.providerSession) ? text(source.providerSession.id) : '')

/** The ID the agent's own CLI knows its session by; a split terminal answers for the agent in its shown pane or, without one there, for the first pane that has an ID. Read at the click: the tab list has none for a chat. */
export async function agentSessionId(link: OrcaLink, tab: WorkspaceTab): Promise<string> {
  let id: string | undefined
  if (tab.kind === 'chat') {
    id = providerSessionId(await link.runtime('agentSession.history', { sessionId: tab.sessionId, direction: 'tail', limit: 1 }))
  } else {
    // Orca keeps a quit agent's status and ID on its pane, marked `resumeRetired`.
    // shortcut: an agent ended by a signal has no such mark, let the panel send the pane key of the agent it found if that ever matters
    const panes = (await entriesNow(link, tab)).filter((entry) => text(entry.parentTabId) === tab.id && !(isRaw(entry.agentStatus) && entry.agentStatus.resumeRetired === true))
    const shown = panes.find((entry) => entry.leafId === tab.leafId)
    // The row shows the shown pane's agent, so another agent's ID must not stand in for its missing one.
    const from = shown && isRaw(shown.agentStatus) ? [shown] : panes
    id = from.map((entry) => providerSessionId(entry.agentStatus)).find(Boolean)
  }
  if (!id) throw new Error('This agent has no session ID yet')
  return id
}

/** Closes a tab; a split terminal goes with all its panes. A file with unsaved edits stays, unless `discard`. The panel has asked about a pinned one. */
export async function closeTab(link: OrcaLink, tab: WorkspaceTab, discard = false): Promise<'closed' | 'unsaved'> {
  if (tab.kind === 'other') throw new Error('This tab cannot be closed')
  const entries = (await entriesNow(link, tab)).filter((entry) => (text(entry.parentTabId) || text(entry.id)) === tab.id)
  if (tab.kind === 'file' && !discard) {
    // Orca's window drops the edits without a question on this call, so only a proven clean file goes.
    if (entries.length === 0) throw new Error('Orca no longer lists this tab')
    if (entries[0].isDirty !== false) return 'unsaved'
  }
  // Not `tab.pinned`: the user may have pinned or unpinned the tab since the panel's last read.
  if (!entries.some((entry) => entry.isPinned === true)) {
    await closeUnpinned(link, tab, discard)
    return 'closed'
  }
  // Orca refuses to close a pinned terminal, and asks its own question about any other pinned tab.
  await setTabPinned(link, tab, false)
  try {
    await closeUnpinned(link, tab, discard)
  } catch (error) {
    // shortcut: the tab comes back as the last pinned one, restore its place with `session.tabs.move` if that ever bothers someone
    await setTabPinned(link, tab, true).catch(() => {
      throw new Error(`${error instanceof Error ? error.message : String(error)}; the tab was left unpinned`)
    })
    throw error
  }
  return 'closed'
}

async function closeUnpinned(link: OrcaLink, tab: WorkspaceTab, discard: boolean): Promise<void> {
  if (tab.kind === 'terminal') {
    const terminal = handleOf(tab)
    const answer = await callOrCli(link, 'terminal.closeTab', { terminal }, ['terminal', 'close', '--terminal', terminal, '--tab', '--json'], 'Could not close the terminal')
    const close = isRaw(answer) && isRaw(answer.close) ? answer.close : {}
    // As the CLI judges it: a verdict without a kill means the process may still run.
    if (close.ptyKilled || close.ptyStopVerdict === undefined) return
    const why = text(close.ptyStopReason)
    throw new Error(`Orca did not confirm that the terminal's process stopped${why ? `: ${why}` : ''}`)
  }
  const answer = await link.runtime('session.tabs.close', { ...address(tab), reason: 'user', ...(discard ? { force: true } : {}) })
  // A refusal answers `closed: true` as well, and the tab stays.
  if (isRaw(answer) && answer.closed === true && answer.refused !== true) return
  const reason = isRaw(answer) ? text(answer.refusalReason) : ''
  throw new Error(`Orca did not close the tab${reason ? `: ${reason}` : ''}`)
}

/** Reads every open tab. Workspaces are matched as agent texts are: by real folder path plus `::workspace:` suffix. */
export async function loadTabs(link: OrcaLink, workspaces: readonly { id: string; path: string; projectId?: string | null; hostId: string | null }[], fileIcon?: FileIcon, gitStatus?: GitStatus, ttlMs = 0): Promise<WorkspaceTabs> {
  const [answer, seen] = await Promise.all([link.runtime('session.tabs.listAll', {}), readTimes(link)])
  if (!isRaw(answer) || !Array.isArray(answer.snapshots)) throw new Error('Orca answered with an unknown tab list')
  // By repo id and path: another host may use the same path, or the same repo id, and marks from this Mac are not its own.
  const local = new Set(
    await Promise.all(workspaces.filter(({ hostId }) => hostId === 'local').map(async ({ id, path, projectId }) => `${projectId}::${await agentKey(path, workspaceSuffix(id))}`))
  )
  const byKey = new Map<string, WorkspaceTab[]>()
  const read = await Promise.all(
    rows(answer.snapshots).map(async (snapshot) => {
      const worktree = text(snapshot.worktree)
      const key = await snapshotKey(worktree)
      const isLocal = local.has(`${worktree.slice(0, worktree.indexOf('::'))}::${key}`)
      return { key, tabs: key === null ? [] : await snapshotTabs(link, snapshot, worktree, seen, isLocal, fileIcon, isLocal ? gitStatus : undefined, ttlMs) }
    })
  )
  for (const { key, tabs } of read) if (key !== null) byKey.set(key, [...(byKey.get(key) ?? []), ...tabs])
  const found: WorkspaceTabs = {}
  for (const { id, path } of workspaces) {
    const tabs = byKey.get(await agentKey(path, workspaceSuffix(id)))
    if (tabs && tabs.length > 0) found[id] = tabs
  }
  return found
}
