// The worker's link to the running Orca for what the plugin host has no method for: internal runtime calls and
// the `orca` CLI. Passed into the worker, so tests replace it with recorded answers.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { runOrca } from './catalog/run'

type RuntimeClient = { call(method: string, params: Record<string, unknown>, options: { timeoutMs: number }): Promise<{ result: unknown }> }
export type RuntimeClientClass = new (userDataPath: undefined, timeoutMs: number, pairingCode: null, environment: null) => RuntimeClient

export type OrcaLink = {
  /** An internal runtime call, by default limited to 10 s; answers its `result`, rejects when Orca refuses. */
  runtime: (method: string, params: Record<string, unknown>, timeoutMs?: number) => Promise<unknown>
  /** An `orca … --json` command (see `runOrca`): answers its output; rejects with Orca's message, or `fallback` when it gives none. */
  cli: (args: string[], fallback: string, timeoutMs?: number) => Promise<string>
}

const TIMEOUT_MS = 10_000

/**
 * What `orca <noun> list --json` prints, from the runtime call that command makes itself: about 2-6 ms against 90 ms
 * for starting the CLI. The method is internal, so when it is refused or answers another shape the CLI is asked.
 */
export async function readList(link: OrcaLink, noun: 'agent' | 'project' | 'worktree', fallback: string, limit?: number): Promise<string> {
  const result = (await link.runtime(`${noun}.list`, limit ? { limit } : {}).catch(() => null)) as Record<string, unknown> | null | undefined
  if (Array.isArray(result?.[`${noun}s`])) return JSON.stringify({ result })
  return link.cli([noun, 'list', ...(limit ? ['--limit', String(limit)] : []), '--json'], fallback)
}

/** Whether Orca may have made the change of a failed runtime call or still be making it, so it must not be asked for twice. */
export function mayHaveHappened(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  // A failure to connect has the same code, `runtime_unavailable`, and only the message tells them apart.
  return code === 'runtime_timeout' || (code === 'runtime_unavailable' && /closed the connection before responding|changed while the request was in flight/.test(String(message)))
}

/**
 * A change made by the runtime call an `orca` command makes itself, without starting that command: about 50 ms less.
 * The method is internal, so when it fails the command is asked, which also words Orca's refusals; then the answer is null.
 */
export async function callOrCli(link: OrcaLink, method: string, params: Record<string, unknown>, args: string[], fallback: string, timeoutMs?: number): Promise<unknown> {
  try {
    return await link.runtime(method, params, timeoutMs)
  } catch (error) {
    if (mayHaveHappened(error)) throw error
    await link.cli(args, fallback, timeoutMs)
    return null
  }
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
    runtime: async (method, params, timeoutMs = TIMEOUT_MS) => {
      const Client = loadClient()
      // `null`, not left out: a missing address makes the client read ORCA_PAIRING_CODE, ORCA_REMOTE_PAIRING and ORCA_ENVIRONMENT.
      // The limit again in the call: the client raises the constructor's one to 180 s for `worktree.set`.
      return (await new Client(undefined, timeoutMs, null, null).call(method, params, { timeoutMs })).result
    },
    cli: runOrca
  }
}
