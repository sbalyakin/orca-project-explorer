// Asks Orca's CLI for an agent's available models.
import type { OrcaLink } from '../orca-link'
import type { AgentModel } from '../types'
import { parseOrcaModels } from './parse'

const PROBE_TIMEOUT_MS = 25_000

/** Empty when the CLI is missing or fails, as for an agent that cannot list models. */
export async function probeModels(link: OrcaLink, agent: string): Promise<AgentModel[]> {
  const stdout = await link.cli(['agent', 'models', '--agent', agent, '--json'], 'Could not list the models', PROBE_TIMEOUT_MS).catch(() => '')
  return parseOrcaModels(stdout)
}
