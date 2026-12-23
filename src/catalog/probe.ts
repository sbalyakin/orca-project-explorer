// Asks Orca's CLI for an agent's available models.
import type { ExecError } from 'node:child_process'
import type { OrcaLink } from '../orca-link'
import type { AgentModel } from '../types'
import { parseOrcaModels } from './parse'
import { OrcaRefusal } from './run'

const PROBE_TIMEOUT_MS = 25_000

/** Empty for an agent that cannot list models; rejects with the reason when the listing failed. */
export async function probeModels(link: OrcaLink, agent: string): Promise<AgentModel[]> {
  try {
    return parseOrcaModels(await link.cli(['agent', 'models', '--agent', agent, '--json'], 'Could not list the models', PROBE_TIMEOUT_MS))
  } catch (error: unknown) {
    if (error instanceof OrcaRefusal) return []
    throw listingError(error)
  }
}

/** Says how the command ended where Node's own text is only `Command failed: …`. */
function listingError(error: unknown): unknown {
  if (!(error instanceof Error) || !(error.cause instanceof Error)) return error
  const { killed, signal, code } = error.cause as ExecError
  if (killed) return new Error(`timed out after ${PROBE_TIMEOUT_MS / 1000} s`)
  if (error.message.startsWith('Command failed')) return new Error(`the orca command ended with ${signal ?? `exit code ${code}`}`)
  return error
}
