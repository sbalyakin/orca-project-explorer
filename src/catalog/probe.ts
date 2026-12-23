// Asks Orca's CLI for an agent's available models.
import type { OrcaLink } from '../orca-link'
import type { AgentModel } from '../types'
import { parseOrcaModels } from './parse'
import { endedError, OrcaRefusal } from './run'

const PROBE_TIMEOUT_MS = 25_000

/** Empty for an agent that cannot list models; rejects with the reason when the listing failed. */
export async function probeModels(link: OrcaLink, agent: string): Promise<AgentModel[]> {
  try {
    return parseOrcaModels(await link.cli(['agent', 'models', '--agent', agent, '--json'], 'Could not list the models', PROBE_TIMEOUT_MS))
  } catch (error: unknown) {
    if (error instanceof OrcaRefusal && error.code === 'capability_unsupported') return []
    throw endedError(error as Error, PROBE_TIMEOUT_MS)
  }
}
