// The plugin's worker. Orca transpiles this file when it loads: no build step. The panel
// cannot call the workspace APIs itself, so it asks the worker.
import { homedir } from 'node:os'
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import { readSidebarLooks } from './apptheme'
import { createGitStatus } from './gitstatus'
import { createFileIcons } from './icontheme'
import { createLooksCache, fetchLooks, type LooksCache } from './appearance'
import { fetchInstalledAgents } from './agents'
import { buildTree } from './tree'
import { createCatalogs } from './catalog/catalogs'
import { probeModels } from './catalog/probe'
import { launchAgent } from './launch'
import { orcaLink, type OrcaLink } from './orca-link'
import { TAB_COLORS } from './tab-colors'
import { agentSessionId, closeTab, loadTabs, parseTabAgents, renameTab, setTabColor, setTabPinned, setTabUnread, showTab, tabActivity } from './tabs'
import { agentKey, fetchCliPaneKeys, latestByPath, parseCliAgents, readAgentList, resolveAgentPaths, titleOf, workspaceSuffix, type CliAgent } from './titles'
import { openNewWorktreeDialog } from './newworktree'
import { openIn } from './open-in'
import { revealFile } from './reveal'
import { createChildWorktree, focusWindow, moveToMainWindow, moveToWindow, openInNewWindow, readMenuState, readParents, setWorkspaceMuted, setWorkspaceParent, setWorkspacePinned, setWorkspaceStatus, sleepWorkspaces } from './workspace-calls'
import { deleteWorkspace, removeProject, setWorkspaceDetails, setWorkspaceUnread } from './worktree'
import { readFontFace } from './pluginfont'
import type { AgentText, ProjectTree } from './types'

const FILE_ICONS_MAX_AGE_MS = 60_000

export async function loadTree(orca: OrcaWorkerApi, looks: LooksCache, refreshLooks: boolean, readLinks: () => Promise<ReadonlyMap<string, string>>): Promise<ProjectTree> {
  const [projects, workspaces, parents] = await Promise.all([
    orca.host.call('project.list', {}),
    orca.host.call('workspace.list', { includeStatus: true }),
    readLinks()
  ])
  const known = looks(refreshLooks)
  const nodes = buildTree(projects.projects, workspaces.workspaces, homedir() || null, known ?? new Map(), parents)
  return known ? { nodes } : { nodes, looksPending: true as const }
}

function invalidParams(message: string): Error {
  return Object.assign(new Error(message), { code: 'invalid_params' })
}

function requireId(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) throw invalidParams(`${name} is required`)
  return value
}

/** A new name, trimmed; a blank one is refused. */
function requireName(value: unknown): string {
  return requireId(typeof value === 'string' ? value.trim() : '', 'name')
}

/** The number of an issue or a pull request, null to clear the link; undefined leaves it. */
function optionalLink(value: unknown, name: string): number | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw invalidParams(`${name} must be a positive whole number`)
  return value
}

/** Agent ids are what `orca agent launch --agent` takes: short lower-case words. */
function requireAgent(value: unknown): string {
  const agent = requireId(value, 'agent')
  if (!/^[a-z0-9-]+$/.test(agent)) throw invalidParams('agent is not a valid id')
  return agent
}

/**
 * The title and last reply of each workspace's latest agent, by workspace id. The CLI lists chats and terminal agents alike and is asked first;
 * without it, one `agents.list` per workspace gives the terminal agents (a workspace whose list fails is left out).
 */
export async function loadTitles(orca: OrcaWorkerApi, fetchAgents: () => Promise<CliAgent[] | null>): Promise<Record<string, AgentText>> {
  const [{ workspaces }, cli] = await Promise.all([orca.host.call('workspace.list', {}), fetchAgents()])
  const byPath = cli ? latestByPath(await resolveAgentPaths(cli)) : null
  const found = await Promise.all(
    workspaces.map(async ({ id, path }) => {
      if (byPath) return [id, byPath.get(await agentKey(path, workspaceSuffix(id)))] as const
      const { agents } = await orca.host.call('agents.list', { workspaceId: id }).catch(() => ({ agents: [] }))
      const title = titleOf(agents)
      return [id, title ? { title } : undefined] as const
    })
  )
  return Object.fromEntries(found.filter((entry): entry is readonly [string, AgentText] => entry[1] !== undefined))
}

export default function activate(orca: OrcaWorkerApi): void {
  activateWith(orca, orcaLink())
}

/** `activate` with its link to Orca passed in, for tests. */
export function activateWith(orca: OrcaWorkerApi, link: OrcaLink): void {
  const looks = createLooksCache(() => fetchLooks(link), () => orca.panels.post('tree.changed', {}))
  // The last ones known: a read that fails must not flatten the tree.
  let parents: ReadonlyMap<string, string> = new Map()
  const readLinks = async (): Promise<ReadonlyMap<string, string>> => (parents = (await readParents(link)) ?? parents)
  orca.panels.handle('tree.load', () => loadTree(orca, looks, true, readLinks))
  // The panel asks this on a timer, so it must not read the icons, a list of hundreds of KB.
  orca.panels.handle('tree.status', () => loadTree(orca, looks, false, readLinks))

  orca.panels.handle('font.face', ({ alias, index }) =>
    readFontFace(requireId(alias, 'alias'), Number.isInteger(index) && index >= 0 ? index : 0)
  )
  orca.panels.handle('agents.text', async () => {
    const list = readAgentList(link)
    const [texts, stdout] = await Promise.all([loadTitles(orca, () => list.then((answer) => (answer === null ? null : parseCliAgents(answer)))), list])
    return { texts, agents: parseTabAgents(stdout ?? '') }
  })
  orca.panels.handle('agents.panes', () => fetchCliPaneKeys(link))
  const gitStatus = createGitStatus()
  // Kept between tab reads: loading the icon theme starts `sqlite3`.
  const newFileIcons = () => ({ read: createFileIcons(), createdAt: Date.now() })
  let fileIcons = newFileIcons()
  orca.panels.handle('tabs.load', async () => {
    const { workspaces } = await orca.host.call('workspace.list', {})
    // An icon theme changed in Orca while the panel stays in view sends the panel nothing.
    if (Date.now() - fileIcons.createdAt >= FILE_ICONS_MAX_AGE_MS) fileIcons = newFileIcons()
    return loadTabs(link, workspaces.filter((workspace) => workspace.projectId), fileIcons.read, gitStatus)
  })
  orca.panels.handle('agents.installed', () => fetchInstalledAgents(link))
  orca.panels.handle('theme.get', () => {
    // The panel asks this on each look at it, so an icon theme changed in Orca shows then.
    fileIcons = newFileIcons()
    return readSidebarLooks()
  })

  orca.panels.handle('workspace.open', async ({ workspaceId }) => {
    await orca.host.call('workspace.open', { workspaceId: requireId(workspaceId, 'workspaceId') })
    return { opened: true as const }
  })

  orca.panels.handle('tab.open', async ({ workspaceId, tab }) => {
    // The tab call alone does not switch the workspace.
    await orca.host.call('workspace.open', { workspaceId: requireId(workspaceId, 'workspaceId') })
    await showTab(link, tab)
    return { opened: true as const }
  })

  orca.panels.handle('tab.rename', async ({ tab, name }) => {
    await renameTab(link, tab, requireName(name))
    return { ok: true as const }
  })

  orca.panels.handle('tab.setUnread', async ({ tab, unread }) => {
    if (typeof unread !== 'boolean') throw invalidParams('unread must be a boolean')
    await setTabUnread(link, tab, unread)
    return { ok: true as const }
  })

  orca.panels.handle('tab.sessionId', async ({ tab }) => ({ sessionId: await agentSessionId(link, tab) }))

  orca.panels.handle('tab.reveal', async ({ tab }) => {
    await revealFile(tab)
    return { ok: true as const }
  })

  orca.panels.handle('tab.setPinned', async ({ tab, pinned }) => {
    if (typeof pinned !== 'boolean') throw invalidParams('pinned must be a boolean')
    await setTabPinned(link, tab, pinned)
    return { ok: true as const }
  })

  orca.panels.handle('tab.setColor', async ({ tab, color }) => {
    if (!TAB_COLORS.some(({ value }) => value === color)) throw invalidParams('color is not a tab color')
    await setTabColor(link, tab, color)
    return { ok: true as const }
  })

  orca.panels.handle('tab.activity', ({ tab }) => tabActivity(link, tab))

  /** Closes under way. A row keeps its cross until the next tab read, so a double click asks twice; the second would fail on a tab already gone. */
  const closing = new Map<string, ReturnType<typeof closeTab>>()
  orca.panels.handle('tab.close', async ({ tab, discard }) => {
    const key = `${tab.worktree} ${tab.id}`
    const close = closing.get(key) ?? closeTab(link, tab, discard === true).finally(() => closing.delete(key))
    closing.set(key, close)
    return (await close) === 'unsaved' ? { unsaved: true as const } : { ok: true as const }
  })

  orca.panels.handle('workspace.rename', async ({ workspaceId, name }) => {
    const trimmed = requireName(name)
    return orca.host.call('workspace.rename', { workspaceId: requireId(workspaceId, 'workspaceId'), name: trimmed })
  })

  orca.panels.handle('workspace.setDetails', async ({ workspaceId, comment, issue, pullRequest }) => {
    if (comment === undefined && issue === undefined && pullRequest === undefined) throw invalidParams('there is nothing to change')
    if (comment !== undefined && typeof comment !== 'string') throw invalidParams('comment must be a text')
    const links = { issue: optionalLink(issue, 'issue'), pullRequest: optionalLink(pullRequest, 'pullRequest') }
    await setWorkspaceDetails(link, requireId(workspaceId, 'workspaceId'), { comment, ...links })
    return { ok: true as const }
  })

  orca.panels.handle('workspace.setUnread', async ({ workspaceId, unread }) => {
    if (typeof unread !== 'boolean') throw invalidParams('unread must be a boolean')
    await setWorkspaceUnread(link, requireId(workspaceId, 'workspaceId'), unread)
    return { ok: true as const }
  })

  orca.panels.handle('workspace.menuState', ({ workspaceIds }) => readMenuState(link, workspaceIds))

  orca.panels.handle('workspace.setPinned', async ({ workspaceId, pinned }) => {
    if (typeof pinned !== 'boolean') throw invalidParams('pinned must be a boolean')
    await setWorkspacePinned(link, requireId(workspaceId, 'workspaceId'), pinned)
    return { ok: true as const }
  })

  orca.panels.handle('workspace.setMuted', async ({ workspaceId, muted }) => {
    if (typeof muted !== 'boolean') throw invalidParams('muted must be a boolean')
    await setWorkspaceMuted(link, requireId(workspaceId, 'workspaceId'), muted)
    return { ok: true as const }
  })

  orca.panels.handle('workspace.sleep', ({ targets, withDescendants }) => {
    for (const { workspaceId } of targets) requireId(workspaceId, 'workspaceId')
    return sleepWorkspaces(link, targets, withDescendants === true)
  })

  orca.panels.handle('workspace.setStatus', async ({ workspaceId, status }) => {
    await setWorkspaceStatus(link, requireId(workspaceId, 'workspaceId'), requireId(status, 'status'))
    return { ok: true as const }
  })

  orca.panels.handle('workspace.moveToWindow', async ({ workspaceId, to }) => {
    await moveToWindow(link, requireId(workspaceId, 'workspaceId'), to)
    return { ok: true as const }
  })

  orca.panels.handle('workspaces.openInNewWindow', async ({ workspaceIds }) => {
    await openInNewWindow(link, workspaceIds.map((id) => requireId(id, 'workspaceId')))
    return { ok: true as const }
  })

  orca.panels.handle('workspaces.moveToMainWindow', async ({ targets }) => {
    for (const { workspaceId } of targets) requireId(workspaceId, 'workspaceId')
    return { failed: await moveToMainWindow(link, targets) }
  })

  orca.panels.handle('window.focus', async ({ windowKey }) => {
    await focusWindow(link, requireId(windowKey, 'windowKey'))
    return { ok: true as const }
  })

  orca.panels.handle('workspace.setParent', async ({ workspaceId, parentId }) => {
    await setWorkspaceParent(link, requireId(workspaceId, 'workspaceId'), parentId === null ? null : requireId(parentId, 'parentId'))
    return { ok: true as const }
  })

  orca.panels.handle('worktree.createChild', async ({ workspaceId, name }) =>
    createChildWorktree(link, requireId(workspaceId, 'workspaceId'), requireName(name))
  )

  orca.panels.handle('workspace.reveal', async ({ path }) => {
    // The panel offers this only for a workspace on this Mac.
    await revealFile({ filePath: path, local: true })
    return { ok: true as const }
  })

  orca.panels.handle('workspace.openIn', async ({ workspaceId, applicationId }) => {
    const id = requireId(workspaceId, 'workspaceId')
    const { workspaces } = await orca.host.call('workspace.list', {})
    const workspace = workspaces.find((listed) => listed.id === id)
    if (!workspace) throw new Error('Orca no longer lists this workspace')
    if (workspace.hostId !== 'local') throw new Error('Only a folder on this Mac can be opened in an application')
    await openIn(link, requireId(applicationId, 'applicationId'), workspace.path)
    return { ok: true as const }
  })

  orca.panels.handle('workspace.delete', async ({ workspaceId, force }) => {
    await deleteWorkspace(link, requireId(workspaceId, 'workspaceId'), force === true)
    return { ok: true as const }
  })

  orca.panels.handle('project.remove', async ({ workspaceId }) => {
    const id = requireId(workspaceId, 'workspaceId')
    const { workspaces } = await orca.host.call('workspace.list', {})
    const projectId = workspaces.find((workspace) => workspace.id === id)?.projectId
    if (!projectId) throw new Error('Orca no longer lists this project')
    await removeProject(link, projectId)
    return { ok: true as const }
  })

  orca.panels.handle('terminal.launch', async ({ workspaceId }) => {
    const id = requireId(workspaceId, 'workspaceId')
    const { terminalId } = await orca.host.call('terminal.create', { workspaceId: id })
    // The create call opens the terminal in the background; this brings its pane to the front.
    await orca.host.call('terminal.focus', { terminalId }).catch(() => orca.host.call('workspace.open', { workspaceId: id }))
    return { terminalId }
  })

  orca.panels.handle('agent.launch', async (launch) => {
    const surface = launch.surface === 'terminal' || launch.surface === 'chat' ? { surface: launch.surface } : {}
    await launchAgent(link, { ...launch, ...surface, workspaceId: requireId(launch.workspaceId, 'workspaceId'), agent: requireAgent(launch.agent) })
    return { launched: true as const }
  })

  orca.panels.handle('worktree.new', async ({ workspaceId }) => {
    if (workspaceId !== undefined) await orca.host.call('workspace.open', { workspaceId: requireId(workspaceId, 'workspaceId') })
    await openNewWorktreeDialog(link)
    return { opened: true as const }
  })

  const catalogs = createCatalogs(orca, Date.now, (agent) => probeModels(link, agent))
  orca.panels.handle('models.get', ({ agent, refresh }) => catalogs.get(requireAgent(agent), refresh === true))
}
