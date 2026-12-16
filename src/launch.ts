// Starts an agent through Orca's own CLI, the one call that takes a model, effort, prompt and
// chat-or-terminal choice (the plugin host API's `agent.launch` takes only an agent and a prompt).
import { AGENT_REQUEST_TIMEOUT_MS, type AgentLaunch } from './types'
import { runOrcaJson, worktreeSelector } from './worktree'

export { worktreeSelector }

const LAUNCH_TIMEOUT_MS = 60_000

/** Don't start a second, potentially invisible operation after slow server discovery. */
export function checkLaunchTime(elapsedMs: number, signal: AbortSignal): void {
  if (signal.aborted || elapsedMs + LAUNCH_TIMEOUT_MS + 5_000 > AGENT_REQUEST_TIMEOUT_MS) {
    throw new Error('Agent not started. The request was cancelled or took too long.')
  }
}

export function launchArgs(launch: AgentLaunch, target?: string[]): string[] {
  if (!target && launch.workspaceId.startsWith('paired:')) throw new Error('Missing server target')
  const workspace = target ?? ['--worktree', worktreeSelector(launch.workspaceId)]
  const args = ['agent', 'launch', '--agent', launch.agent, ...workspace, '--focus', '--json']
  if (launch.surface) args.push('--surface', launch.surface)
  // The CLI refuses an effort without a model.
  if (launch.model) {
    args.push('--model', launch.model)
    if (launch.effort) args.push('--effort', launch.effort)
  }
  if (launch.prompt?.trim()) args.push('--prompt', launch.prompt)
  return args
}

export function launchAgent(launch: AgentLaunch, target?: string[]): Promise<void> {
  return runOrcaJson(launchArgs(launch, target), { timeoutMs: LAUNCH_TIMEOUT_MS, fallback: 'launch failed' })
}
