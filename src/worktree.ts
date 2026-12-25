// Workspace metadata commands of the `orca` CLI that have no plugin host method.
import { endedError } from './catalog/run'
import { callOrCli, type OrcaLink } from './orca-link'
import { CHANGED_FILES_NOTE } from './types'

/** Below `DELETE_REQUEST_TIMEOUT_MS`, so the panel still gets the worker's reason. */
const DELETE_TIMEOUT_MS = 110_000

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
 * Rewords the `worktree rm` refusal for a worktree with changes. The CLI reports it only as `runtime_error` with
 * `Failed to delete worktree at <path>. <git status --short lines>`, so the file list is the one sign to match.
 */
export function deleteFailureText(message: string): string {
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

export async function deleteWorkspace(link: OrcaLink, workspaceId: string, force: boolean): Promise<void> {
  await link.cli(deleteWorktreeArgs(workspaceId, force), 'Could not delete workspace', DELETE_TIMEOUT_MS).catch((error: Error) => {
    const ended = endedError(error, DELETE_TIMEOUT_MS)
    throw new Error(ended === error ? deleteFailureText(error.message) : `Could not delete workspace: ${ended.message}`)
  })
}
