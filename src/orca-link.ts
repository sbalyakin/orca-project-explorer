// The worker's link to the running Orca for what the plugin host has no method for: internal runtime calls and
// the `orca` CLI. Passed into the worker, so tests replace it with recorded answers.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { runOrca } from './catalog/run'

type RuntimeClient = { call(method: string, params: Record<string, unknown>): Promise<{ result: unknown }> }
export type RuntimeClientClass = new (userDataPath: undefined, timeoutMs: number, pairingCode: null, environment: null) => RuntimeClient

export type OrcaLink = {
  /** An internal runtime call; answers its `result`, rejects when Orca refuses. */
  runtime: (method: string, params: Record<string, unknown>) => Promise<unknown>
  /** An `orca … --json` command (see `runOrca`): answers its output; rejects with Orca's message, or `fallback` when it gives none. */
  cli: (args: string[], fallback: string, timeoutMs?: number) => Promise<string>
}

const TIMEOUT_MS = 10_000

/**
 * What `orca <noun> list --json` prints, from the runtime call that command makes itself: about 2-6 ms against 90 ms
 * for starting the CLI. The method is internal, so when it is refused or answers another shape the CLI is asked.
 */
export async function readList(link: OrcaLink, noun: 'agent' | 'project', fallback: string): Promise<string> {
  const result = (await link.runtime(`${noun}.list`, {}).catch(() => null)) as Record<string, unknown> | null | undefined
  return Array.isArray(result?.[`${noun}s`]) ? JSON.stringify({ result }) : link.cli([noun, 'list', '--json'], fallback)
}

/** The client the installed app ships for its own CLI: undocumented, so an Orca update can move or change it. */
function installedClient(): RuntimeClientClass {
  // Orca runs plugins in its Bun runtime, which has no `resourcesPath`, or in Electron, which does.
  const resources = process.env.ORCA_APP_RESOURCES_PATH ?? process.resourcesPath
  if (!resources) throw new Error('Orca did not say where its files are')
  const path = join(resources, 'app.asar.unpacked/out/cli/runtime/client.js')
  return (createRequire(path)(path) as { RuntimeClient: RuntimeClientClass }).RuntimeClient
}

export function orcaLink(loadClient: () => RuntimeClientClass = installedClient): OrcaLink {
  return {
    runtime: async (method, params) => {
      const Client = loadClient()
      // `null`, not left out: a missing address makes the client read ORCA_PAIRING_CODE, ORCA_REMOTE_PAIRING and ORCA_ENVIRONMENT.
      return (await new Client(undefined, TIMEOUT_MS, null, null).call(method, params)).result
    },
    cli: runOrca
  }
}
