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
import { revealFile } from './reveal'
import { deleteWorkspace, setWorkspaceUnread } from './worktree'
import { readFontFace } from './pluginfont'
import { demoConfig, demoTexts, demoTree, type DemoConfig } from './demo'
import type { AgentText, ProjectTree } from './types'

export async function loadTree(orca: OrcaWorkerApi, looks: LooksCache, refreshLooks: boolean): Promise<ProjectTree> {
  const [projects, workspaces] = await Promise.all([
    orca.host.call('project.list', {}),
    orca.host.call('workspace.list', { includeStatus: true })
  ])
  const known = looks(refreshLooks)
  const nodes = buildTree(projects.projects, workspaces.workspaces, homedir() || null, known ?? new Map())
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
  activateWith(orca, orcaLink(), demoConfig)
}

/** `activate` with its link to Orca and the demo switch passed in, for tests. */
export function activateWith(orca: OrcaWorkerApi, link: OrcaLink, demo: () => DemoConfig | null): void {
  const looks = createLooksCache(() => fetchLooks(link), () => orca.panels.post('tree.changed', {}))
  const tree = (refreshLooks: boolean) => {
    const cfg = demo()
    return cfg ? demoTree(Date.now(), cfg) : loadTree(orca, looks, refreshLooks)
  }
  orca.panels.handle('tree.load', () => tree(true))
  // The panel asks this on a timer, so it must not start the CLI that reads the icons.
  orca.panels.handle('tree.status', () => tree(false))

  orca.panels.handle('font.face', ({ alias, index }) =>
    readFontFace(requireId(alias, 'alias'), Number.isInteger(index) && index >= 0 ? index : 0)
  )
  orca.panels.handle('agents.text', async () => {
    if (demo()) return { texts: demoTexts(), agents: [] }
    const list = readAgentList(link)
    const [texts, stdout] = await Promise.all([loadTitles(orca, () => list.then((answer) => (answer === null ? null : parseCliAgents(answer)))), list])
    return { texts, agents: parseTabAgents(stdout ?? '') }
  })
  orca.panels.handle('agents.panes', () => (demo() ? null : fetchCliPaneKeys(link)))
  const gitStatus = createGitStatus()
  orca.panels.handle('tabs.load', async () => {
    if (demo()) return {}
    const { workspaces } = await orca.host.call('workspace.list', {})
    return loadTabs(link, workspaces.filter((workspace) => workspace.projectId), createFileIcons(), gitStatus)
  })
  orca.panels.handle('agents.installed', () => fetchInstalledAgents(link))
  orca.panels.handle('theme.get', () => readSidebarLooks())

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

  orca.panels.handle('workspace.setUnread', async ({ workspaceId, unread }) => {
    if (typeof unread !== 'boolean') throw invalidParams('unread must be a boolean')
    await setWorkspaceUnread(link, requireId(workspaceId, 'workspaceId'), unread)
    return { ok: true as const }
  })

  orca.panels.handle('workspace.delete', async ({ workspaceId, force }) => {
    await deleteWorkspace(link, requireId(workspaceId, 'workspaceId'), force === true)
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
