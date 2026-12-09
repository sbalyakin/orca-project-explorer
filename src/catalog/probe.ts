// Asks Orca's CLI for an agent's available models.
import { execFile } from 'node:child_process'
import type { AgentModel } from '../types'
import { parseOrcaModels } from './parse'
import { childEnv, findCommand } from './run'

const APP_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'
const PROBE_TIMEOUT_MS = 25_000

export async function probeModels(agent: string): Promise<AgentModel[]> {
  const cli = findCommand(['orca'], [APP_CLI])
  if (!cli) return []
  const stdout = await new Promise<string | null>((resolve) => {
    execFile(
      cli,
      ['agent', 'models', '--agent', agent, '--json'],
      { timeout: PROBE_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, env: childEnv() },
      (error, out) => {
        if (error) resolve(null)
        else resolve(out)
      }
    )
  })
  if (!stdout) return []
  return parseOrcaModels(stdout)
}
