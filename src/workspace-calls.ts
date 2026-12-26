// What the row menu reads and changes of a workspace, through Orca's internal calls. Undocumented calls: docs/workspace-calls.md has
// their shapes and the answers they were checked with.
import { readList, type OrcaLink } from './orca-link'
import type { WorkspaceMenuState } from './types'
import { worktreeSelector } from './worktree'

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const rows = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : [])
const isFolder = (workspaceId: string): boolean => workspaceId.startsWith('folder:')
const isIdentity = (workspaceId: string): boolean => workspaceId.startsWith('identity:')

/** Orca lists 200 worktrees unless asked for more. */
const WORKTREE_LIMIT = 10_000

const NOT_LISTED = 'Orca does not list this workspace'

/** Git worktrees, main checkouts and the workspaces of folder projects; not the `folder:` ones. */
async function readWorktrees(link: OrcaLink): Promise<Raw[]> {
  const answer = JSON.parse(await readList(link, 'worktree', 'Could not list the workspaces', WORKTREE_LIMIT)) as unknown
  return isRaw(answer) && isRaw(answer.result) ? rows(answer.result.worktrees) : []
}

/** The plugin host names a worktree `identity:<key>`, `worktree.list` has `<repo id>::<path>` as the id and the key beside it. */
const findWorktree = (worktrees: readonly Raw[], workspaceId: string): Raw | undefined =>
  worktrees.find(({ id, identity }) => id === workspaceId || (isRaw(identity) && `identity:${identity.key}` === workspaceId))

/** What the row menu needs of these workspaces. Each list that cannot be read leaves out only its own fields. */
export async function readMenuState(link: OrcaLink, workspaceIds: readonly string[]): Promise<Record<string, WorkspaceMenuState>> {
  const [worktrees, folders, ui] = await Promise.all([
    workspaceIds.some((id) => !isFolder(id)) ? readWorktrees(link).catch(() => []) : [],
    workspaceIds.some(isFolder) ? link.runtime('folderWorkspace.list', {}).catch(() => null) : null,
    link.runtime('ui.get', {}).catch(() => null)
  ])
  const folderRows = isRaw(folders) ? rows(folders.folderWorkspaces) : []
  const mutes = isRaw(ui) && isRaw(ui.ui) ? ui.ui.notificationsMutedByWorktree : null
  const stateOf = (workspaceId: string): WorkspaceMenuState => {
    const entry = isFolder(workspaceId) ? folderRows.find(({ id }) => `folder:${id}` === workspaceId) : findWorktree(worktrees, workspaceId)
    const muteKey = isIdentity(workspaceId) ? entry?.id : workspaceId
    const error = entry?.firstAgentMessageRenameError
    return {
      ...(typeof entry?.isPinned === 'boolean' ? { pinned: entry.isPinned } : {}),
      ...(isRaw(mutes) && typeof muteKey === 'string' ? { muted: mutes[muteKey] === true } : {}),
      ...(typeof error === 'string' && error ? { renameError: error } : {})
    }
  }
  return Object.fromEntries(workspaceIds.map((id) => [id, stateOf(id)]))
}

/** No `orca` command pins a workspace, so a refusal has no fallback. */
export async function setWorkspacePinned(link: OrcaLink, workspaceId: string, isPinned: boolean): Promise<void> {
  if (!isFolder(workspaceId)) {
    await link.runtime('worktree.set', { worktree: worktreeSelector(workspaceId), isPinned, noParent: false })
    return
  }
  const answer = await link.runtime('folderWorkspace.update', { folderWorkspaceId: workspaceId.slice('folder:'.length), updates: { isPinned } })
  // Orca answers a folder workspace that is gone with null, not with an error.
  if (isRaw(answer) && answer.folderWorkspace === null) throw new Error(NOT_LISTED)
}

/** Orca stores any key it is given without a word, so an `identity:` id is first turned into the one it keeps mutes by. */
export async function setWorkspaceMuted(link: OrcaLink, workspaceId: string, muted: boolean): Promise<void> {
  const worktreeId = isIdentity(workspaceId) ? findWorktree(await readWorktrees(link), workspaceId)?.id : workspaceId
  if (typeof worktreeId !== 'string') throw new Error(NOT_LISTED)
  await link.runtime('ui.setWorkspaceNotificationMuted', { worktreeId, muted })
}
