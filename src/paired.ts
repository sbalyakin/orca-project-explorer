// Paired servers are separate Orca runtimes. The local plugin API never lists their workspaces.
import { execFile } from 'node:child_process'
import { childEnv } from './catalog/run'
import { fetchHosts } from './hosts'
import type { ProjectRow, WorkspaceRow } from './tree'
import { findOrcaCli } from './worktree'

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
    projects.push({ id: prefix + repo.id, hostId: `runtime:${id}`, name: repo.displayName, path: repo.path.replaceAll('\\', '/') })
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
): PairedCache {
  let snapshot: PairedSnapshot = { names: {}, servers: new Map(), incomplete: true }
  let next = 0
  let asked = new Set<string>()
  let running = false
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
  return (nativeHosts = []) => {
    const unseen = nativeHosts.some((host) => !asked.has(host) && !snapshot.names[host])
    if (!running && (now() >= next || (!retry && unseen))) {
      running = true
      void refresh(nativeHosts).finally(() => {
        next = now() + (retry ? RETRY_MS : REFRESH_MS)
        running = false
      })
    }
    return snapshot
  }
}
