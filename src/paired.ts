// Paired servers are separate Orca runtimes. The local plugin API never lists their workspaces.
import { execFile } from 'node:child_process'
import { childEnv } from './catalog/run'
import { fetchHosts } from './hosts'
import type { ProjectRow, WorkspaceRow } from './tree'
import { PAIRED_CREATE_TIMEOUT_MS } from './types'
import { findOrcaCli, runOrcaJson, worktreeSelector } from './worktree'

const REFRESH_MS = 30_000
const RETRY_MS = 60_000

type ServerRows = { projects: ProjectRow[]; workspaces: WorkspaceRow[] }
type PairedSnapshot = { names: Record<string, string>; servers: ReadonlyMap<string, ServerRows>; incomplete: boolean }
export type PairedCache = (nativeHosts?: readonly string[]) => PairedSnapshot

/** Repo and workspace ids, and even the meaning of `local`, are relative to the server. */
export function pairedProjects(id: string, repos: { repos?: unknown }, trees: { worktrees?: unknown; truncated?: boolean }): ServerRows {
  if (!Array.isArray(repos.repos) || !Array.isArray(trees.worktrees) || trees.truncated) throw new Error('Incomplete paired workspace list')
  const prefix = `paired:${id}:`
  const projects: ProjectRow[] = []
  const workspaces: WorkspaceRow[] = []
  for (const repo of repos.repos) {
    if (repo.hiddenAt || repo.hidden) continue
    if (typeof repo.id !== 'string' || typeof repo.path !== 'string' || typeof repo.displayName !== 'string') throw new Error('Invalid paired project')
    projects.push({
      id: prefix + repo.id, hostId: `runtime:${id}`, name: repo.displayName, path: repo.path.replaceAll('\\', '/'),
      ...(repo.kind === 'git' ? { pairedGit: true as const } : {})
    })
  }
  for (const row of trees.worktrees) {
    if (row.isArchived) continue
    if (typeof row.id !== 'string' || typeof row.repoId !== 'string' || typeof row.path !== 'string') throw new Error('Invalid paired workspace')
    const path = row.path.replaceAll('\\', '/')
    workspaces.push({
      id: prefix + row.id,
      projectId: prefix + row.repoId,
      path,
      name: typeof row.displayName === 'string' && row.displayName ? row.displayName : path,
      branch: typeof row.branch === 'string' ? row.branch.replace(/^refs\/heads\//, '') : null,
      status: { state: 'inactive', unread: row.isUnread === true, lastActivityAt: typeof row.lastActivityAt === 'number' ? row.lastActivityAt : null }
    })
  }
  return { projects, workspaces }
}

/** Resolve only known rows. Never guess a server from a path or fall back to the local runtime. */
export function pairedTarget(snapshot: PairedSnapshot, workspaceId: string) {
  for (const [host, rows] of snapshot.servers) {
    const id = host.slice('runtime:'.length)
    const prefix = `paired:${id}:`
    if (!workspaceId.startsWith(prefix) || !id || id === 'local') continue
    const row = rows.workspaces.find((item) => item.id === workspaceId)
    const project = rows.projects.find((item) => item.id === row?.projectId)
    if (!row || !project) continue
    const environment = ['--environment', id]
    const workspace = [...environment, '--worktree', worktreeSelector(workspaceId.slice(prefix.length))]
    return { environment, workspace, repo: project.pairedGit ? project.id.slice(prefix.length) : null }
  }
  throw new Error('Server workspace unavailable. Refresh the tree and try again.')
}

export function pairedCreateArgs(target: ReturnType<typeof pairedTarget>, name: string): string[] {
  if (!target.repo) throw new Error('New workspace requires a Git project.')
  if (!name.trim() || name.trim().startsWith('-')) throw new Error('Invalid workspace name.')
  return ['worktree', 'create', ...target.environment, '--repo', `id:${target.repo}`, '--name', name.trim(), '--no-parent', '--json']
}

export async function createPairedWorkspace(
  cache: ReturnType<typeof createPairedCache>, workspaceId: string, name: string, signal: AbortSignal,
  run = runOrcaJson, started = Date.now()
): Promise<void> {
  const args = pairedCreateArgs(await cache.target(workspaceId), name)
  // The panel deadline includes worker startup, server discovery and sending the reply.
  const timeoutMs = PAIRED_CREATE_TIMEOUT_MS - 5_000 - Math.max(0, Date.now() - started)
  if (signal.aborted || timeoutMs <= 0) throw new Error('Workspace creation cancelled before it started.')
  try {
    await run(args, { timeoutMs, fallback: 'Could not create workspace' })
  } finally {
    // The server may have created the checkout before the CLI lost its reply.
    cache([], true)
  }
}

async function fetchServer(id: string): Promise<ServerRows> {
  const cli = findOrcaCli()
  if (!cli) throw new Error('the orca command was not found')
  const list = async (args: string[]) => {
    const options = { env: childEnv(), timeout: 10_000, maxBuffer: 16 * 1024 * 1024 }
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(cli, [...args, '--environment', id, '--json'], options, (error, data) => error ? reject(error) : resolve(data))
    })
    return JSON.parse(stdout).result
  }
  const [repos, trees] = await Promise.all([list(['repo', 'list']), list(['worktree', 'list', '--limit', '1000'])])
  return pairedProjects(id, repos, trees)
}

/** Return immediately, publish each server as it arrives. Only a successful discovery can remove a pairing. */
export function createPairedCache(
  onChange: () => void,
  discover = fetchHosts,
  load = fetchServer,
  now: () => number = Date.now
) {
  let snapshot: PairedSnapshot = { names: {}, servers: new Map(), incomplete: true }
  let next = 0
  let asked = new Set<string>()
  let running: Promise<void> | null = null
  let retry = false
  async function refresh(nativeHosts: readonly string[]): Promise<void> {
    const names = await discover().catch(() => null)
    retry = !names
    if (!names) return
    asked = new Set(nativeHosts)
    const hosts = Object.keys(names).filter((host) => host.startsWith('runtime:'))
    const servers = new Map<string, ServerRows>()
    for (const host of hosts) {
      const previous = snapshot.servers.get(host)
      if (previous) servers.set(host, previous)
    }
    const incomplete = () => servers.size < hosts.length
    const publish = () => {
      snapshot = { names, servers: new Map(servers), incomplete: incomplete() }
      onChange()
    }
    if (servers.size !== snapshot.servers.size || snapshot.incomplete !== incomplete() || JSON.stringify(names) !== JSON.stringify(snapshot.names)) {
      publish()
    }
    // Each server uses two CLI processes. Limit concurrent pairs even with many saved servers.
    const queue = hosts.values()
    const drain = async () => {
      for (const host of queue) {
        const rows = await load(host.slice('runtime:'.length)).catch(() => null)
        // A timeout isn't evidence that the user removed any projects.
        if (!rows || JSON.stringify(rows) === JSON.stringify(servers.get(host))) continue
        servers.set(host, rows)
        publish()
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, hosts.length) }, drain))
  }
  let invalidate = false
  const read = (nativeHosts: readonly string[] = [], force = false) => {
    if (force) invalidate = true
    const unseen = nativeHosts.some((host) => !asked.has(host) && !snapshot.names[host])
    if (!running && (invalidate || now() >= next || (!retry && unseen))) {
      invalidate = false
      running = refresh(nativeHosts).finally(() => {
        next = now() + (retry ? RETRY_MS : REFRESH_MS)
        running = null
        if (invalidate) read(nativeHosts)
      })
    }
    return snapshot
  }
  // A cached panel can send a command before a restarted worker has its first server snapshot.
  return Object.assign(read, {
    async target(workspaceId: string) {
      read()
      if (running && snapshot.incomplete && ![...snapshot.servers.values()].some((rows) => rows.workspaces.some((row) => row.id === workspaceId))) {
        await running
      }
      return pairedTarget(snapshot, workspaceId)
    }
  })
}
