// The plugin's worker. Orca transpiles this file when it loads: no build step. The panel
// cannot call the workspace APIs itself, so it asks the worker.
import { homedir } from 'node:os'
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import { readSidebarLooks } from './apptheme'
import { createLooksCache, type LooksCache } from './appearance'
import { fetchInstalledAgents } from './agents'
import { buildTree, type ProjectRow, type WorkspaceRow } from './tree'
import { createPairedCache, createPairedWorkspace, type PairedCache } from './paired'
import { createCatalogs } from './catalog/catalogs'
import { checkLaunchTime, launchAgent } from './launch'
import { agentKey, fetchCliAgents, fetchCliPaneKeys, latestByPath, resolveAgentPaths, titleOf, workspaceSuffix, type CliAgent } from './titles'
import { openNewWorktreeDialog } from './newworktree'
import { deleteWorkspace, runOrcaJson, setWorkspaceUnread } from './worktree'
import { probeModels } from './catalog/probe'
import { readFontFace } from './pluginfont'
import { demoConfig, demoTexts, demoTree, isDemoMode } from './demo'
import type { AgentText, ProjectTree } from './types'

export async function loadTree(orca: OrcaWorkerApi, looks: LooksCache, readPaired: PairedCache): Promise<ProjectTree> {
  const [projects, workspaces] = await Promise.all([
    orca.host.call('project.list', {}),
    orca.host.call('workspace.list', { includeStatus: true })
  ])
  const known = looks()
  const hostIds = new Set(projects.projects.filter((project) => !project.hidden).map((project) => project.hostId ?? 'local'))
  const paired = readPaired([...hostIds])
  const allProjects: ProjectRow[] = [...projects.projects]
  const allWorkspaces: WorkspaceRow[] = [...workspaces.workspaces]
  for (const [host, rows] of paired.servers) {
    if (hostIds.has(host) || !rows.projects.length) continue
    hostIds.add(host)
    allProjects.push(...rows.projects)
    allWorkspaces.push(...rows.workspaces)
  }
  const tree: ProjectTree = { nodes: buildTree(allProjects, allWorkspaces, homedir() || null, known ?? new Map()) }
  if (!known) tree.looksPending = true
  if (paired.incomplete) tree.remoteIncomplete = true
  if (hostIds.size > 1 || (hostIds.size === 1 && !hostIds.has('local'))) {
    tree.hosts = Object.fromEntries([...hostIds].map((id) => [id, paired.names[id] ?? id]))
  }
  return tree
}

function invalidParams(message: string): Error {
  return Object.assign(new Error(message), { code: 'invalid_params' })
}

function requireId(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) throw invalidParams(`${name} is required`)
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
export async function loadTitles(orca: OrcaWorkerApi, fetchAgents: () => Promise<CliAgent[] | null> = fetchCliAgents): Promise<Record<string, AgentText>> {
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
  const looks = createLooksCache(undefined, () => orca.panels.post('tree.changed', {}))
  const paired = createPairedCache(() => orca.panels.post('tree.changed', {}))
  const remote = (id: string) => paired.target(requireId(id, 'workspaceId'))
  orca.panels.handle('paired.agents', async ({ workspaceId }) => fetchInstalledAgents((await remote(workspaceId)).workspace))
  orca.panels.handle('paired.create', async ({ workspaceId, name }, { signal }) => {
    await createPairedWorkspace(paired, requireId(workspaceId, 'workspaceId'), requireId(name, 'name'), signal)
    return { created: true as const }
  })
  orca.panels.handle('tree.load', () => {
    const cfg = demoConfig()
    return cfg ? demoTree(Date.now(), cfg) : loadTree(orca, looks, paired)
  })

  orca.panels.handle('font.face', ({ alias, index }) =>
    readFontFace(requireId(alias, 'alias'), Number.isInteger(index) && index >= 0 ? index : 0)
  )
  orca.panels.handle('agents.text', () => (isDemoMode() ? demoTexts() : loadTitles(orca)))
  orca.panels.handle('agents.panes', () => (isDemoMode() ? null : fetchCliPaneKeys()))
  orca.panels.handle('agents.installed', () => fetchInstalledAgents())
  orca.panels.handle('theme.get', () => readSidebarLooks())

  orca.panels.handle('workspace.open', async ({ workspaceId }) => {
    await orca.host.call('workspace.open', { workspaceId: requireId(workspaceId, 'workspaceId') })
    return { opened: true as const }
  })

  orca.panels.handle('workspace.rename', async ({ workspaceId, name }) => {
    const trimmed = typeof name === 'string' ? name.trim() : ''
    if (trimmed.length === 0) throw invalidParams('name is required')
    return orca.host.call('workspace.rename', { workspaceId: requireId(workspaceId, 'workspaceId'), name: trimmed })
  })

  orca.panels.handle('workspace.setUnread', async ({ workspaceId, unread }) => {
    if (typeof unread !== 'boolean') throw invalidParams('unread must be a boolean')
    await setWorkspaceUnread(requireId(workspaceId, 'workspaceId'), unread)
    return { ok: true as const }
  })

  orca.panels.handle('workspace.delete', async ({ workspaceId, force }) => {
    await deleteWorkspace(requireId(workspaceId, 'workspaceId'), force === true)
    return { ok: true as const }
  })

  orca.panels.handle('terminal.launch', async ({ workspaceId }) => {
    const id = requireId(workspaceId, 'workspaceId')
    if (id.startsWith('paired:')) {
      await runOrcaJson(['terminal', 'create', ...(await remote(id)).workspace, '--focus', '--json'], { fallback: 'Could not create terminal' })
      return { terminalId: null }
    }
    const { terminalId } = await orca.host.call('terminal.create', { workspaceId: id })
    // The create call opens the terminal in the background; this brings its pane to the front.
    await orca.host.call('terminal.focus', { terminalId }).catch(() => orca.host.call('workspace.open', { workspaceId: id }))
    return { terminalId }
  })

  orca.panels.handle('agent.launch', async (launch, { signal }) => {
    const started = Date.now()
    const surface = launch.surface === 'terminal' || launch.surface === 'chat' ? { surface: launch.surface } : {}
    const workspaceId = requireId(launch.workspaceId, 'workspaceId')
    const target = workspaceId.startsWith('paired:') ? (await remote(workspaceId)).workspace : undefined
    checkLaunchTime(Date.now() - started, signal)
    await launchAgent({ ...launch, ...surface, workspaceId, agent: requireAgent(launch.agent) }, target)
    return { launched: true as const }
  })

  orca.panels.handle('worktree.new', async ({ workspaceId }) => {
    if (workspaceId !== undefined) await orca.host.call('workspace.open', { workspaceId: requireId(workspaceId, 'workspaceId') })
    await openNewWorktreeDialog()
    return { opened: true as const }
  })

  const catalogs = createCatalogs(orca)
  orca.panels.handle('models.get', async ({ agent, refresh, pairedWorkspaceId }) => {
    const id = requireAgent(agent)
    if (pairedWorkspaceId === undefined) return catalogs.get(id, refresh === true)
    const models = await probeModels(id, (await remote(pairedWorkspaceId)).workspace)
    return { agent: id, models, fetchedAt: models.length ? Date.now() : 0, supported: models.length > 0 }
  })
}
