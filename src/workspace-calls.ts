// What the row menu reads and changes of a workspace, through Orca's internal calls and the `orca` CLI. Undocumented calls:
// docs/workspace-calls.md has their shapes and the answers they were checked with.
import { endedError } from './catalog/run'
import { descendantsOf, type LinkedWorkspace } from './lineage'
import { readApplications } from './open-in'
import { mayHaveHappened, readList, type OrcaLink } from './orca-link'
import { DELETE_REQUEST_TIMEOUT_MS, type BoardStatus, type OpenInApplication, type SleepAnswer, type SleepTarget, type WorkspaceMenuState } from './types'
import { DELETE_TIMEOUT_MS, worktreeSelector } from './worktree'

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const rows = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : [])
const isFolder = (workspaceId: string): boolean => workspaceId.startsWith('folder:')
const isIdentity = (workspaceId: string): boolean => workspaceId.startsWith('identity:')

/** Orca lists 200 worktrees unless asked for more. */
const WORKTREE_LIMIT = 10_000

/** Passed to the command, so that the message of a timeout can name it. */
const STATUS_TIMEOUT_MS = 15_000

const NOT_LISTED = 'Orca does not list this workspace'

/** Git worktrees, main checkouts and the workspaces of folder projects; not the `folder:` ones. */
async function readWorktrees(link: OrcaLink): Promise<Raw[]> {
  const answer = JSON.parse(await readList(link, 'worktree', 'Could not list the workspaces', WORKTREE_LIMIT)) as unknown
  return isRaw(answer) && isRaw(answer.result) ? rows(answer.result.worktrees) : []
}

/** The plugin host names a worktree `identity:<key>`, `worktree.list` has `<repo id>::<path>` as the id and the key beside it. */
const findWorktree = (worktrees: readonly Raw[], workspaceId: string): Raw | undefined =>
  worktrees.find(({ id, identity }) => id === workspaceId || (isRaw(identity) && `identity:${identity.key}` === workspaceId))

/** Orca's lists of workspaces and the links to their parents, by the child's workspace key. Null: could not be read. */
type Lists = { worktrees: Raw[] | null; folders: Raw[] | null; links: Raw | null }

/** Reads the lists that hold these workspaces or, as the links tell, something under them; a list not needed is empty. */
async function readLists(link: OrcaLink, workspaceIds: readonly string[]): Promise<Lists> {
  const links = link.runtime('worktree.lineageList', {}).then(
    (answer) => (isRaw(answer) && isRaw(answer.workspaceLineage) ? answer.workspaceLineage : null),
    () => null
  )
  const linked = async (isNeeded: (child: string, parent: string) => boolean): Promise<boolean> =>
    Object.entries((await links) ?? {}).some(([child, record]) => isRaw(record) && isNeeded(child, String(record.parentWorkspaceKey)))
  const readFolders = async (): Promise<Raw[]> => {
    const answer = await link.runtime('folderWorkspace.list', {})
    return isRaw(answer) ? rows(answer.folderWorkspaces) : []
  }
  const [worktrees, folders] = await Promise.all([
    workspaceIds.some((id) => !isFolder(id)) || (await linked((child, parent) => !isFolder(child) && isFolder(parent))) ? readWorktrees(link).catch(() => null) : [],
    workspaceIds.some(isFolder) || (await linked(isFolder)) ? readFolders().catch(() => null) : []
  ])
  return { worktrees, folders, links: await links }
}

/** A workspace of Orca's lists with the id the panel has for it. */
type Listed = LinkedWorkspace & SleepTarget

/** The workspaces under this one; null when the links or a list could not be read, or no list has it. */
function findDescendants({ worktrees, folders, links }: Lists, workspaceId: string): Listed[] | null {
  if (!worktrees || !folders || !links) return null
  const parentOf = (key: string, instanceId: unknown): string | null => {
    const record = links[key]
    // A record kept from an earlier worktree at the same path names another instance.
    if (!isRaw(record) || (record.childInstanceId && record.childInstanceId !== instanceId)) return null
    return String(record.parentWorkspaceKey)
  }
  const listed = [
    ...worktrees.map(({ id, identity, instanceId, hostId, displayName, parentWorktreeId }): Listed => {
      const key = `worktree:${id}`
      return {
        key,
        // Orca leaves `parentWorktreeId` empty for a parent that is a folder workspace; only the record has that one.
        parentKey: parentWorktreeId ? `worktree:${parentWorktreeId}` : parentOf(key, instanceId),
        hostId: String(hostId ?? 'local'),
        workspaceId: isRaw(identity) ? `identity:${identity.key}` : String(id),
        name: String(displayName ?? id)
      }
    }),
    ...folders.map(({ id, connectionId, name }): Listed => {
      const key = `folder:${id}`
      return { key, parentKey: parentOf(key, id), hostId: connectionId ? `ssh:${connectionId}` : 'local', workspaceId: key, name: String(name ?? key) }
    })
  ]
  const root = listed.find((workspace) => workspace.workspaceId === workspaceId)
  return root ? descendantsOf(root, listed) : null
}

/** The columns of the person's board in their order, from the answer of `ui.get`. */
const boardOf = (answer: unknown): BoardStatus[] =>
  rows(isRaw(answer) && isRaw(answer.ui) ? answer.ui.workspaceStatuses : null).flatMap(({ id, label }) =>
    typeof id === 'string' && typeof label === 'string' ? [{ id, label }] : []
  )

/** The column Orca shows a workspace under: its stored one while the board has it, else `in-progress`, else the first. */
const statusOn = (board: readonly BoardStatus[], stored: unknown): string =>
  (board.find(({ id }) => id === stored) ?? board.find(({ id }) => id === 'in-progress') ?? board[0]).id

/** Below the panel's 150 ms (`STATE_WAIT_MS`), after which the menu would open without the rest of the state too. */
const APPLICATIONS_WAIT_MS = 100

/** The applications of `Open in`, without their commands; none when they cannot be read or come too late for the menu. */
async function readOpenIn(link: OrcaLink): Promise<OpenInApplication[]> {
  const applications = readApplications(link).then(
    (list) => list.map(({ id, label }) => ({ id, label })),
    (error: unknown) => {
      console.warn(`Could not read the applications of Open in: ${error}`)
      return []
    }
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<OpenInApplication[]>((done) => {
    timer = setTimeout(() => {
      console.warn('The applications of Open in came too late for the menu')
      done([])
    }, APPLICATIONS_WAIT_MS)
  })
  return Promise.race([applications, late]).finally(() => clearTimeout(timer))
}

/** What the row menu needs of these workspaces. Each list that cannot be read leaves out only its own fields. */
export async function readMenuState(link: OrcaLink, workspaceIds: readonly string[]): Promise<Record<string, WorkspaceMenuState>> {
  const [lists, ui, openIn] = await Promise.all([
    readLists(link, workspaceIds),
    link.runtime('ui.get', {}).catch(() => null),
    readOpenIn(link)
  ])
  const mutes = isRaw(ui) && isRaw(ui.ui) ? ui.ui.notificationsMutedByWorktree : null
  const board = boardOf(ui)
  const stateOf = (workspaceId: string): WorkspaceMenuState => {
    const entry = isFolder(workspaceId) ? lists.folders?.find(({ id }) => `folder:${id}` === workspaceId) : findWorktree(lists.worktrees ?? [], workspaceId)
    const muteKey = isIdentity(workspaceId) ? entry?.id : workspaceId
    const error = entry?.firstAgentMessageRenameError
    const descendants = findDescendants(lists, workspaceId)
    return {
      ...(typeof entry?.isPinned === 'boolean' ? { pinned: entry.isPinned } : {}),
      ...(isRaw(mutes) && typeof muteKey === 'string' ? { muted: mutes[muteKey] === true } : {}),
      ...(entry && board.length > 0 ? { status: { board, current: statusOn(board, entry.workspaceStatus) } } : {}),
      ...(typeof error === 'string' && error ? { renameError: error } : {}),
      ...(descendants ? { descendants: descendants.map((workspace) => workspace.workspaceId) } : {}),
      ...(openIn.length > 0 ? { openIn } : {})
    }
  }
  return Object.fromEntries(workspaceIds.map((id) => [id, stateOf(id)]))
}

/** No `orca` command puts a workspace to sleep, so a refusal has no fallback. */
async function sleepWorkspace(link: OrcaLink, workspaceId: string): Promise<void> {
  const answer = await link.runtime('worktree.sleep', { worktree: worktreeSelector(workspaceId) }, DELETE_TIMEOUT_MS).catch((error: unknown) => {
    throw mayHaveHappened(error) ? new Error('Orca did not answer in time and may still put it to sleep, so the tree is read again to show what happened') : error
  })
  if (isRaw(answer) && answer.chatFailed === true) throw new Error('Orca could not confirm that its chats stopped')
}

/** How long after its start a request may begin one more sleep and still answer before the panel stops waiting, with 5 s to spare. */
const START_WINDOW_MS = DELETE_REQUEST_TIMEOUT_MS - DELETE_TIMEOUT_MS - 5000

/** Puts workspaces to sleep one after another; a failed one does not stop the rest. */
export async function sleepWorkspaces(link: OrcaLink, targets: readonly SleepTarget[], withDescendants: boolean): Promise<SleepAnswer> {
  const startedAt = Date.now()
  const left = [...targets]
  if (withDescendants) {
    const ids = targets.map(({ workspaceId }) => workspaceId)
    const lists = await readLists(link, ids)
    for (const id of ids) {
      const descendants = findDescendants(lists, id)
      if (!descendants) throw new Error('Could not read the descendants from Orca')
      left.push(...descendants.map(({ workspaceId, name }) => ({ workspaceId, name })))
    }
  }
  const failed: SleepAnswer['failed'] = []
  while (left.length > 0 && Date.now() - startedAt < START_WINDOW_MS) {
    const { workspaceId, name } = left.shift()!
    await sleepWorkspace(link, workspaceId).catch((error: unknown) => failed.push({ name, reason: error instanceof Error ? error.message : String(error) }))
  }
  return { failed, left }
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

/** Orca stores any status it is given and exits with 0, so one that is not on the board is refused here. */
export async function setWorkspaceStatus(link: OrcaLink, workspaceId: string, status: string): Promise<void> {
  const board = boardOf(await link.runtime('ui.get', {}))
  if (!board.some(({ id }) => id === status)) throw new Error('This status is not on the Orca board')
  const args = ['worktree', 'set', '--worktree', worktreeSelector(workspaceId), '--workspace-status', status, '--json']
  const failure = 'Could not move the workspace'
  await link.cli(args, failure, STATUS_TIMEOUT_MS).catch((error: Error) => {
    const ended = endedError(error, STATUS_TIMEOUT_MS)
    throw ended === error ? error : new Error(`${failure}: ${ended.message}`)
  })
}
