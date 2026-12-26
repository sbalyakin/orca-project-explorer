// Workspace metadata commands of the `orca` CLI that have no plugin host method.
import type { ExecError } from 'node:child_process'
import { endedError } from './catalog/run'
import { callOrCli, mayHaveHappened, type OrcaLink } from './orca-link'
import { CHANGED_FILES_NOTE, type DeleteOutcome, type WorkspaceDetails } from './types'

/** Below `DELETE_REQUEST_TIMEOUT_MS`, so the panel still gets the worker's reason. */
export const DELETE_TIMEOUT_MS = 110_000

/** Below the 30 s of a panel request, for the same reason. */
const DETAILS_TIMEOUT_MS = 15_000

/** Turns a `workspace.list` id into the `--worktree` selector `orca` accepts. */
export function worktreeSelector(workspaceId: string): string {
  if (workspaceId.startsWith('identity:') || workspaceId.startsWith('folder:')) return workspaceId
  return `id:${workspaceId}`
}

export function setUnreadArgs(workspaceId: string, unread: boolean): string[] {
  return ['worktree', 'set', '--worktree', worktreeSelector(workspaceId), unread ? '--unread' : '--read', '--json']
}

export function deleteWorktreeArgs(workspaceId: string, force = false): string[] {
  return ['worktree', 'rm', '--worktree', worktreeSelector(workspaceId), ...(force ? ['--force'] : []), '--json']
}

/**
 * Rewords the `worktree rm` refusal for a worktree with changes. The CLI reports it only as `runtime_error`, in 1.4.323 with
 * a verdict, the path and the `git status --short` lines, earlier with `Failed to delete worktree at <path>. <the same lines>`,
 * where the file list is the one sign to match.
 */
export function deleteFailureText(message: string): string {
  const [verdict, , ...files] = message.split('\n')
  if (verdict === 'Worktree has uncommitted or untracked changes.') return [CHANGED_FILES_NOTE, ...files.map((line) => line.trim())].join('\n')
  const match = /^Failed to delete worktree at .+?\. ([\s\S]+)$/.exec(message)
  const lines = match ? match[1].split('\n').map((line) => line.trim()) : []
  // The CLI joins the first line after `. `, which eats git's leading space (` M a` arrives as `M a`).
  const isStatus = lines.length > 0 && lines.every((line) => /^[MADRCTU?!]{1,2} +\S/.test(line))
  return isStatus ? `${CHANGED_FILES_NOTE}\n${lines.join('\n')}` : message
}

export async function setWorkspaceUnread(link: OrcaLink, workspaceId: string, unread: boolean): Promise<void> {
  const args = setUnreadArgs(workspaceId, unread)
  const fallback = `Could not mark workspace ${unread ? 'unread' : 'read'}`
  const worktree = worktreeSelector(workspaceId)
  // The CLI changes a folder workspace by another method, after a check of its own.
  if (worktree.startsWith('folder:')) await link.cli(args, fallback)
  else await callOrCli(link, 'worktree.set', { worktree, isUnread: unread, ...(unread ? {} : { acknowledgeAttention: true }), noParent: false }, args, fallback)
}

export async function setWorkspaceDetails(link: OrcaLink, workspaceId: string, { comment, issue, pullRequest }: WorkspaceDetails): Promise<void> {
  const flags = [
    // One argument, so a leading `--` is not read as an option.
    ...(comment === undefined ? [] : [`--comment=${comment}`]),
    ...(issue === undefined ? [] : ['--issue', String(issue)]),
    ...(pullRequest === undefined ? [] : ['--pr', String(pullRequest)])
  ]
  const args = ['worktree', 'set', '--worktree', worktreeSelector(workspaceId), ...flags, '--json']
  await link.cli(args, 'Could not save the details', DETAILS_TIMEOUT_MS).catch((error: Error) => {
    const ended = endedError(error, DETAILS_TIMEOUT_MS)
    if (ended === error && !mayHaveHappened(error)) throw error
    throw new Error(`Could not save the details: ${ended.message.replace(/\.$/, '')}. Orca may still have saved them.`)
  })
}

const STILL_DELETING = 'Orca is still deleting it in the background'

/** Whether `worktree rm` ended well before the workspace was gone. */
function isStillDeleting(stdout: string): boolean {
  try {
    return (JSON.parse(stdout) as { result?: { removing?: unknown } | null } | null)?.result?.removing === true
  } catch {
    return false
  }
}

export async function tryDelete(link: OrcaLink, workspaceId: string, force: boolean): Promise<DeleteOutcome> {
  try {
    const stdout = await link.cli(deleteWorktreeArgs(workspaceId, force), 'Could not delete workspace', DELETE_TIMEOUT_MS)
    return isStillDeleting(stdout) ? { state: 'unknown', reason: STILL_DELETING } : { state: 'deleted' }
  } catch (failure) {
    const error = failure as Error & { result?: { replacementCheckoutAtPath?: unknown; replacementCheckoutUnconfirmed?: unknown } | null }
    if (error.result?.replacementCheckoutAtPath === true) {
      const why = error.result.replacementCheckoutUnconfirmed === true ? 'it could not check the path with Git' : 'Git lists a checkout at this path'
      return { state: 'refused', reason: `Orca kept the workspace: ${why}` }
    }
    const ended = endedError(error, DELETE_TIMEOUT_MS)
    if (ended !== error) return { state: 'unknown', reason: `Could not delete workspace: ${ended.message}` }
    // Without an answer of Orca it may still be deleting, unless the command did not start: then the code is a word, as `ENOENT`.
    const isUnanswered = error.cause instanceof Error && typeof (error.cause as ExecError).code !== 'string'
    return { state: isUnanswered || mayHaveHappened(error) ? 'unknown' : 'refused', reason: deleteFailureText(error.message) }
  }
}

export async function deleteWorkspace(link: OrcaLink, workspaceId: string, force: boolean): Promise<void> {
  const outcome = await tryDelete(link, workspaceId, force)
  // Nothing waits for this one workspace to be gone, so a deletion Orca is still finishing is no error.
  if (outcome.state !== 'deleted' && outcome.reason !== STILL_DELETING) throw new Error(outcome.reason)
}

/** Makes Orca forget a project. Without a fallback: why not `orca project setup-delete` is in `docs/menu.md`. */
export async function removeProject(link: OrcaLink, projectId: string): Promise<void> {
  await link.runtime('repo.rm', { repo: `id:${projectId}` }).catch((error: Error) => {
    throw new Error(
      mayHaveHappened(error)
        ? 'Orca did not answer in time and may still remove the project. The tree is read again to show what happened.'
        : `Could not remove the project: ${error.message}`
    )
  })
}
