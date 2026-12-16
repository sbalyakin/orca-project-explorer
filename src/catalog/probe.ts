// Asks Orca's CLI for an agent's available models.
import { execFile } from 'node:child_process'
import { parseOrcaJsonError } from '../worktree'
import type { AgentModel } from '../types'
import { parseOrcaModels } from './parse'
import { childEnv, findCommand } from './run'

const APP_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'
const PROBE_TIMEOUT_MS = 25_000

export function remoteModels(stdout: string, stderr: string, error: Error | null): AgentModel[] {
  if (error && 'killed' in error && error.killed) throw new Error('Server model request timed out.')
  const failure = parseOrcaJsonError(stdout, stderr, error, 'Server model request failed.')
  if (failure) throw new Error(failure)
  return parseOrcaModels(stdout, true)
}

export async function probeModels(agent: string, target?: string[]): Promise<AgentModel[]> {
  const cli = findCommand(['orca'], [APP_CLI])
  if (!cli) {
    if (target) throw new Error('the orca command was not found')
    return []
  }
  const { stdout, stderr, error } = await new Promise<{ stdout: string; stderr: string; error: Error | null }>((resolve) => {
    execFile(
      cli,
      ['agent', 'models', '--agent', agent, ...(target ?? []), '--json'],
      { timeout: PROBE_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, env: childEnv() },
      (error, stdout, stderr) => resolve({ stdout, stderr, error })
    )
  })
  if (target) return remoteModels(stdout, stderr, error)
  return error ? [] : parseOrcaModels(stdout)
}
