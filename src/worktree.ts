// Workspace metadata commands of the `orca` CLI that have no plugin host method.
import type { OrcaLink } from './orca-link'
import { CHANGED_FILES_NOTE } from './types'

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
  await link.cli(setUnreadArgs(workspaceId, unread), `Could not mark workspace ${unread ? 'unread' : 'read'}`)
}

export async function deleteWorkspace(link: OrcaLink, workspaceId: string, force: boolean): Promise<void> {
  await link.cli(deleteWorktreeArgs(workspaceId, force), 'Could not delete workspace').catch((error: Error) => {
    throw new Error(deleteFailureText(error.message))
  })
}
