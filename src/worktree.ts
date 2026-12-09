// Shared `orca ... --json` CLI runner and workspace metadata commands that have no plugin host method.
import { execFile } from 'node:child_process'
import { childEnv, findCommand } from './catalog/run'
import { CHANGED_FILES_NOTE } from './types'

const APP_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'
const TIMEOUT_MS = 15_000

/** Turns a `workspace.list` id into the `--worktree` selector `orca` accepts. */
export function worktreeSelector(workspaceId: string): string {
  if (workspaceId.startsWith('identity:') || workspaceId.startsWith('folder:')) return workspaceId
  return `id:${workspaceId}`
}

/**
 * Checks the output of an `orca ... --json` call. Returns `null` on success, or the error message:
 * `orca` writes `{"ok":false,"error":{"message":...}}` to stdout even when stderr is empty.
 */
export function parseOrcaJsonError(stdout: string, stderr: string, error: Error | null, fallback: string): string | null {
  let reply: { ok?: unknown; error?: { message?: unknown } } | null = null
  try {
    reply = JSON.parse(stdout) as { ok?: unknown; error?: { message?: unknown } }
  } catch {
    // Non-JSON output counts as success when the process exited cleanly.
  }
  const ok = !error && reply?.ok !== false
  if (ok) return null
  if (typeof reply?.error?.message === 'string' && reply.error.message.trim()) return reply.error.message.trim()
  return (stderr || error?.message || fallback).trim().slice(-300)
}

export function findOrcaCli(): string | null {
  return findCommand(['orca'], [APP_CLI])
}

export function runOrcaJson(args: string[], options: { timeoutMs?: number; fallback: string }): Promise<void> {
  const cli = findOrcaCli()
  if (!cli) return Promise.reject(new Error('the orca command was not found'))
  return new Promise((resolve, reject) => {
    execFile(cli, args, { timeout: options.timeoutMs ?? TIMEOUT_MS, env: childEnv() }, (error, stdout, stderr) => {
      const failure = parseOrcaJsonError(stdout, stderr, error, options.fallback)
      if (failure === null) resolve()
      else reject(new Error(failure))
    })
  })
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

export function setWorkspaceUnread(workspaceId: string, unread: boolean): Promise<void> {
  return runOrcaJson(setUnreadArgs(workspaceId, unread), { fallback: `Could not mark workspace ${unread ? 'unread' : 'read'}` })
}

export function deleteWorkspace(workspaceId: string, force: boolean): Promise<void> {
  return runOrcaJson(deleteWorktreeArgs(workspaceId, force), { fallback: 'Could not delete workspace' }).catch((error: Error) => {
    throw new Error(deleteFailureText(error.message))
  })
}
