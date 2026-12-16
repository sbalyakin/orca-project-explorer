// Host names for the tree's host sections. The plugin API gives each project a `hostId` but no name;
// `orca host list --json` names SSH targets under --host and paired servers under --environment.
import { execFile } from 'node:child_process'
import { childEnv } from './catalog/run'
import { findOrcaCli } from './worktree'

const TIMEOUT_MS = 10_000

/** Host names by the id `project.list` uses (`local`, `ssh:…`, `runtime:…`); `null` when the output is unreadable. */
export function parseHosts(stdout: string): Record<string, string> | null {
  let hosts: unknown
  try {
    hosts = (JSON.parse(stdout) as { result?: { hosts?: unknown } }).result?.hosts
  } catch {
    return null
  }
  if (!Array.isArray(hosts)) return null
  const names: Record<string, string> = {}
  for (const row of hosts as Record<string, unknown>[]) {
    if (!row || typeof row !== 'object') continue
    let id: string
    if (row.kind === 'environment') {
      if (typeof row.id !== 'string' || !/^[a-zA-Z0-9][\w.-]*$/.test(row.id)) continue
      id = `runtime:${row.id}`
    } else {
      if (typeof row.selector !== 'string' || !row.selector.startsWith('--host ')) continue
      id = row.selector.slice('--host '.length).trim()
    }
    const name = [row.machineName, row.name].find((value): value is string => typeof value === 'string' && value.trim() !== '')
    if (id && name) names[id] = name.trim()
    else if (row.kind === 'environment') names[id] = id
  }
  return names
}

/** `null` when the CLI is missing, fails or answers something unreadable. */
export function fetchHosts(): Promise<Record<string, string> | null> {
  const cli = findOrcaCli()
  if (!cli) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(cli, ['host', 'list', '--json'], { timeout: TIMEOUT_MS, env: childEnv() }, (error, stdout) => resolve(error ? null : parseHosts(stdout)))
  })
}
