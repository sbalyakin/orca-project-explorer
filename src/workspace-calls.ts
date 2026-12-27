// What the row menu reads and changes of a workspace, through Orca's internal calls and the `orca` CLI. Undocumented calls:
// docs/workspace-calls.md, docs/menu-state.md, docs/parent-links.md, docs/deletion.md, docs/sleep.md, docs/board-status.md and docs/windows.md have their shapes and the answers they were checked with.
import { endedError } from './catalog/run'
import { descendantsOf, parentsFor, type LinkedWorkspace } from './lineage'
import { readApplications } from './open-in'
import { callOrCli, mayHaveHappened, readList, type OrcaLink } from './orca-link'
import { workspaceSuffix } from './titles'
import { CREATE_UNANSWERED, DELETE_REQUEST_TIMEOUT_MS, type BoardStatus, type DeleteOutcome, type DeleteTarget, type Deletion, type Failure, type OpenInApplication, type SleepAnswer, type SleepTarget, type WindowDestination, type WorkspaceMenuState } from './types'
import { DELETE_TIMEOUT_MS, tryDelete, worktreeSelector } from './worktree'

type Raw = Record<string, unknown>

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const rows = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : [])
const isLink = (value: unknown): value is number | null => value === null || typeof value === 'number'
const isFolder = (workspaceId: string): boolean => workspaceId.startsWith('folder:')
const isIdentity = (workspaceId: string): boolean => workspaceId.startsWith('identity:')

/** Orca lists 200 worktrees unless asked for more. */
const WORKTREE_LIMIT = 10_000

/** Passed to the command, so that the message of a timeout can name it. */
const SET_TIMEOUT_MS = 15_000

/** Orca itself waits up to 10 s for a window to get ready. Below the 30 s of a panel request, so the panel gets the worker's reason. */
const WINDOW_TIMEOUT_MS = 20_000

/** For the lists and the windows, asked after them: the panel waits 150 ms (`STATE_WAIT_MS`), and a late answer must cost only the window items. */
const WINDOWS_BUDGET_MS = 130

const NOT_LISTED = 'Orca does not list this workspace'

/** Git worktrees, main checkouts and the workspaces of folder projects; not the `folder:` ones. */
async function readWorktrees(link: OrcaLink): Promise<Raw[]> {
  const answer = JSON.parse(await readList(link, 'worktree', 'Could not list the workspaces', WORKTREE_LIMIT)) as unknown
  return isRaw(answer) && isRaw(answer.result) ? rows(answer.result.worktrees) : []
}

/** The plugin host names a worktree `identity:<key>`, `worktree.list` has `<repo id>::<path>` as the id and the key beside it. */
const findWorktree = (worktrees: readonly Raw[], workspaceId: string): Raw | undefined =>
  worktrees.find(({ id, identity }) => id === workspaceId || (isRaw(identity) && `identity:${identity.key}` === workspaceId))

/** The id the plugin host, and so the panel, has for an entry of `worktree.list`. */
const panelIdOf = ({ id, identity }: Raw): string => (isRaw(identity) ? `identity:${identity.key}` : String(id))

/** Orca's records of parents: `workspaces` by the child's workspace key, for both kinds of parent; `worktrees` by the child's id, the links between two worktrees, which Orca copies to the first. */
type Links = { workspaces: Raw; worktrees: Raw }

/** Orca's lists of workspaces and the links to their parents. Null: could not be read. */
type Lists = { worktrees: Raw[] | null; folders: Raw[] | null; links: Links | null }

/** Whether a record by workspace key links such a child and parent; the ones with a folder workspace are all there. */
const hasLink = (links: Links | null, isNeeded: (child: string, parent: string) => boolean): boolean =>
  Object.entries(links?.workspaces ?? {}).some(([child, record]) => isRaw(record) && isNeeded(child, String(record.parentWorkspaceKey)))

/** Reads the lists that hold these workspaces, their possible parents or, as the links tell, something under them; a list not needed is empty. */
async function readLists(link: OrcaLink, workspaceIds: readonly string[]): Promise<Lists> {
  const links = link.runtime('worktree.lineageList', {}).then(
    (answer): Links | null =>
      isRaw(answer) && isRaw(answer.workspaceLineage) ? { workspaces: answer.workspaceLineage, worktrees: isRaw(answer.lineage) ? answer.lineage : {} } : null,
    () => null
  )
  const readFolders = async (): Promise<Raw[]> => {
    const answer = await link.runtime('folderWorkspace.list', {})
    return isRaw(answer) ? rows(answer.folderWorkspaces) : []
  }
  const [worktrees, folders] = await Promise.all([
    workspaceIds.some((id) => !isFolder(id)) || hasLink(await links, (child, parent) => !isFolder(child) && isFolder(parent)) ? readWorktrees(link).catch(() => null) : [],
    workspaceIds.some((id) => isFolder(id) || isIdentity(id)) || hasLink(await links, isFolder) ? readFolders().catch(() => null) : []
  ])
  return { worktrees, folders, links: await links }
}

/** Whether an entry of a folder project has Git checkouts of its own, by its `taskFolderMembers`. */
const hasGitMember = (members: unknown): boolean => rows(members).some(({ kind }) => kind === 'git')

/** A workspace of Orca's lists with the id the panel has for it. */
type Listed = LinkedWorkspace & DeleteTarget & { isMain: boolean }

/** The workspaces of both lists; null when the links or a list could not be read. The parent of one may be in neither list: Orca keeps a link to a parent that is gone. */
function linkedWorkspaces({ worktrees, folders, links }: Lists): Listed[] | null {
  if (!worktrees || !folders || !links) return null
  /** Another worktree at the path of the parent is not the parent, so its key then matches none. */
  const parentKeyOf = (parentKey: string, parentInstanceId: unknown): string => {
    const atPath = worktrees.filter(({ id }) => `worktree:${id}` === parentKey)
    const replaced = parentInstanceId && atPath.length > 0 && !atPath.some(({ instanceId }) => instanceId === parentInstanceId)
    return replaced ? `gone:${parentKey}` : parentKey
  }
  // A record kept from an earlier worktree at the same path names another instance.
  const parentOf = (key: string, instanceId: unknown): string | null => {
    const record = links.workspaces[key]
    if (!isRaw(record) || (record.childInstanceId && record.childInstanceId !== instanceId)) return null
    return parentKeyOf(String(record.parentWorkspaceKey), record.parentInstanceId)
  }
  const worktreeParentOf = (id: unknown, instanceId: unknown): string | null => {
    const record = links.worktrees[String(id)]
    if (!isRaw(record) || record.worktreeInstanceId !== instanceId) return null
    return parentKeyOf(`worktree:${record.parentWorktreeId}`, record.parentWorktreeInstanceId)
  }
  return [
    ...worktrees.map((worktree): Listed => {
      const { id, instanceId, hostId, displayName, parentWorktreeId, isArchived, isMainWorktree, taskFolderMembers } = worktree
      const key = `worktree:${id}`
      return {
        key,
        // Orca leaves `parentWorktreeId` empty for a parent that is a folder workspace, for one that is gone and in a loop; only the records have those.
        parentKey: parentWorktreeId ? `worktree:${parentWorktreeId}` : (parentOf(key, instanceId) ?? worktreeParentOf(id, instanceId)),
        hostId: String(hostId ?? 'local'),
        archived: isArchived === true,
        workspaceId: panelIdOf(worktree),
        name: String(displayName ?? id),
        // One Orca says nothing about is not deleted either.
        isMain: isMainWorktree !== false,
        ...(hasGitMember(taskFolderMembers) ? { hasCheckouts: true as const } : {})
      }
    }),
    ...folders.map(({ id, connectionId, name, isArchived }): Listed => {
      const key = `folder:${id}`
      return { key, parentKey: parentOf(key, id), hostId: connectionId ? `ssh:${connectionId}` : 'local', archived: isArchived === true, workspaceId: key, name: String(name ?? key), isMain: false }
    })
  ]
}

/** This workspace among all that can be under it; null when the links or a list they lead to could not be read, or no list has it. */
function findFamily(lists: Lists, workspaceId: string): { root: Listed; listed: Listed[] } | null {
  const listed = linkedWorkspaces(hasLink(lists.links, isFolder) ? lists : { ...lists, folders: lists.folders ?? [] })
  const root = listed?.find((workspace) => workspace.workspaceId === workspaceId)
  return listed && root ? { root, listed } : null
}

/** The workspaces under this one; null when they are not known. */
function findDescendants(lists: Lists, workspaceId: string): Listed[] | null {
  const family = findFamily(lists, workspaceId)
  return family && descendantsOf(family.root, family.listed)
}

/** The parent of this workspace and the ones it can have; null when the links or a list could not be read, and for a kind Orca gives no parent: only git worktrees and main checkouts have an identity. */
function findParents(lists: Lists, workspaceId: string): WorkspaceMenuState['parents'] | null {
  const listed = isIdentity(workspaceId) ? linkedWorkspaces(lists) : null
  const child = listed?.find((workspace) => workspace.workspaceId === workspaceId)
  if (!listed || !child) return null
  return {
    ...(child.parentKey ? { current: listed.find(({ key }) => key === child.parentKey)?.workspaceId ?? null } : {}),
    allowed: parentsFor(child, listed).map((parent) => ({ workspaceId: parent.workspaceId, name: parent.name }))
  }
}

/** What a deletion of this workspace with its descendants takes and in which order; null when that is not known or it is a main checkout. */
function planDeletion(lists: Lists, workspaceId: string): Deletion | null {
  const family = findFamily(lists, workspaceId)
  if (!family || family.root.isMain) return null
  const { root } = family
  // Sorted, so that another order in Orca's lists does not look like a change of the family.
  const listed = [...family.listed].sort((a, b) => (a.key < b.key ? -1 : 1))
  const goes = [root, ...descendantsOf(root, listed).filter(({ isMain }) => !isMain)].reverse()
  const onAnyHost = descendantsOf(root, listed.map((workspace) => ({ ...workspace, hostId: root.hostId })))
  const target = ({ workspaceId, name, hasCheckouts }: Listed): DeleteTarget => ({ workspaceId, name, ...(hasCheckouts ? { hasCheckouts } : {}) })
  return { goes: goes.map(target), stays: onAnyHost.filter(({ key }) => !goes.some((other) => other.key === key)).map(target) }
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

/** A workspace as the window calls take it, by the key Orca keeps it by. The panel offers them only for workspaces on this Mac. */
const windowItem = (workspaceKey: string): Raw => ({ kind: 'workspace', hostId: 'local', workspaceKey })

/** The window that holds the workspace and those Orca lets it move to; null when Orca does not say or no time is left to ask. */
async function readWindows(link: OrcaLink, workspaceKey: string, timeoutMs: number): Promise<WorkspaceMenuState['windows'] | null> {
  if (timeoutMs <= 0) return null
  const answer = await link.runtime('window.destinations', { item: windowItem(workspaceKey) }, timeoutMs).catch(() => null)
  if (!isRaw(answer) || typeof answer.currentOwnerWindowKey !== 'string') return null
  const destinations = rows(answer.destinations).flatMap(({ label, windowKey, action, releaseWindowKey, disabled }): WindowDestination[] => {
    if (typeof label !== 'string' || typeof windowKey !== 'string') return []
    const place = { label, windowKey, ...(disabled === true ? { disabled: true as const } : {}) }
    if (action === 'claim') return [{ ...place, action }]
    return action === 'release' && typeof releaseWindowKey === 'string' ? [{ ...place, action, releaseWindowKey }] : []
  })
  return { owner: answer.currentOwnerWindowKey, canOpenNew: answer.canOpenInNewWindow === true, destinations }
}

/** What the row menu needs of these workspaces. Each list that cannot be read leaves out only its own fields. */
export async function readMenuState(link: OrcaLink, workspaceIds: readonly string[]): Promise<Record<string, WorkspaceMenuState>> {
  const startedAt = Date.now()
  // Not awaited with the lists: the windows are asked after those, and the two waits together would be longer than the panel's.
  const applications = readOpenIn(link)
  const [lists, ui] = await Promise.all([readLists(link, workspaceIds), link.runtime('ui.get', {}).catch(() => null)])
  const windowsMs = WINDOWS_BUDGET_MS - (Date.now() - startedAt)
  const mutes = isRaw(ui) &&isRaw(ui.ui) ? ui.ui.notificationsMutedByWorktree : null
  const board = boardOf(ui)
  const stateOf = async (workspaceId: string): Promise<WorkspaceMenuState> => {
    const entry = isFolder(workspaceId) ? lists.folders?.find(({ id }) => `folder:${id}` === workspaceId) : findWorktree(lists.worktrees ?? [], workspaceId)
    const orcaKey = isIdentity(workspaceId) ? entry?.id : workspaceId
    const error = entry?.firstAgentMessageRenameError
    const hasLinks = workspaceSuffix(workspaceId) === ''
    const descendants = findDescendants(lists, workspaceId)
    const parents = findParents(lists, workspaceId)
    const deletion = planDeletion(lists, workspaceId)
    const windows = typeof orcaKey === 'string' ? await readWindows(link, orcaKey, windowsMs) : null
    const openIn = await applications
    return {
      ...(typeof entry?.isPinned === 'boolean' ? { pinned: entry.isPinned } : {}),
      ...(isRaw(mutes) && typeof orcaKey === 'string' ? { muted: mutes[orcaKey] === true } : {}),
      ...(entry && board.length > 0 ? { status: { board, current: statusOn(board, entry.workspaceStatus) } } : {}),
      ...(typeof error === 'string' && error ? { renameError: error } : {}),
      ...(typeof entry?.comment === 'string' ? { comment: entry.comment } : {}),
      // `worktree.list` has the link fields of a folder project's workspace too, but no folder workspace is offered links.
      ...(hasLinks && isLink(entry?.linkedIssue) ? { issue: entry.linkedIssue } : {}),
      ...(hasLinks && isLink(entry?.linkedPR) ? { pullRequest: entry.linkedPR } : {}),
      ...(descendants ? { descendants: descendants.map((workspace) => workspace.workspaceId) } : {}),
      ...(deletion && deletion.goes.length + deletion.stays.length > 1 ? { deletion } : {}),
      ...(hasGitMember(entry?.taskFolderMembers) ? { hasCheckouts: true as const } : {}),
      ...(windows ? { windows } : {}),
      ...(parents ? { parents } : {}),
      ...(openIn.length > 0 ? { openIn } : {})
    }
  }
  return Object.fromEntries(await Promise.all(workspaceIds.map(async (id) => [id, await stateOf(id)] as const)))
}

/** No `orca` command puts a workspace to sleep, so a refusal has no fallback. */
async function sleepWorkspace(link: OrcaLink, workspaceId: string): Promise<void> {
  const answer = await link.runtime('worktree.sleep', { worktree: worktreeSelector(workspaceId) }, DELETE_TIMEOUT_MS).catch((error: unknown) => {
    throw mayHaveHappened(error) ? new Error('Orca did not answer in time and may still put it to sleep, so the tree is read again to show what happened') : error
  })
  if (!isRaw(answer)) return
  const failures = [
    ...(answer.chatFailed === true ? ['Orca could not confirm that its chats stopped'] : []),
    ...(typeof answer.vmSuspendFailure === 'string' ? [`Orca could not suspend its virtual machine: ${answer.vmSuspendFailure}`] : [])
  ]
  if (failures.length > 0) throw new Error(failures.join('. '))
}

/** How long after its start a request may begin one more sleep or a deletion and still answer before the panel stops waiting, with 5 s to spare. */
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
  const failed: Failure[] = []
  while (left.length > 0 && Date.now() - startedAt < START_WINDOW_MS) {
    const { workspaceId, name } = left.shift()!
    await sleepWorkspace(link, workspaceId).catch((error: unknown) => failed.push({ name, reason: messageOf(error) }))
  }
  return { failed, left }
}

/** Deletes one workspace of a deletion with descendants; before the first one checks that the `confirmed` plan still holds. */
export async function deleteStep(link: OrcaLink, workspaceId: string, force: boolean, confirmed?: Deletion): Promise<DeleteOutcome | { state: 'changed'; deletion: Deletion }> {
  if (confirmed) {
    const startedAt = Date.now()
    const chosen = confirmed.goes.at(-1)!
    const lists = await readLists(link, [chosen.workspaceId])
    const deletion = planDeletion(lists, chosen.workspaceId)
    if (!deletion) {
      const isRead = lists.worktrees && lists.folders && lists.links
      return { state: 'refused', reason: isRead ? `Orca does not list “${chosen.name}”, so nothing was deleted` : 'Could not read the descendants from Orca' }
    }
    // Not the names: a rename does not change what is deleted.
    const taken = ({ goes, stays }: Deletion): string => JSON.stringify([goes, stays].map((targets) => targets.map(({ workspaceId, hasCheckouts }: DeleteTarget) => [workspaceId, hasCheckouts])))
    if (taken(deletion) !== taken(confirmed)) return { state: 'changed', deletion }
    if (Date.now() - startedAt >= START_WINDOW_MS) return { state: 'refused', reason: 'Orca took too long to list the descendants' }
  }
  return tryDelete(link, workspaceId, force)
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

/** The keys Orca keeps the mutes and windows of workspaces by; an `identity:` id is first looked up, and one Orca does not list has none. */
async function orcaKeysOf(link: OrcaLink, workspaceIds: readonly string[]): Promise<(string | undefined)[]> {
  const worktrees = workspaceIds.some(isIdentity) ? await readWorktrees(link) : []
  return workspaceIds.map((id) => {
    const key = isIdentity(id) ? findWorktree(worktrees, id)?.id : id
    return typeof key === 'string' ? key : undefined
  })
}

async function orcaKeyOf(link: OrcaLink, workspaceId: string): Promise<string> {
  const [key] = await orcaKeysOf(link, [workspaceId])
  if (key === undefined) throw new Error(NOT_LISTED)
  return key
}

/** Orca stores any key it is given without a word, so the key must be the right one. */
export async function setWorkspaceMuted(link: OrcaLink, workspaceId: string, muted: boolean): Promise<void> {
  await link.runtime('ui.setWorkspaceNotificationMuted', { worktreeId: await orcaKeyOf(link, workspaceId), muted })
}

/** Orca answers a refused window call with a code, mostly without a message. */
const WINDOW_REFUSALS: Record<string, string> = {
  busy: 'The workspace is already moving between windows',
  item_not_found: 'Orca no longer has this workspace',
  workspace_archived: 'An archived workspace cannot move to another window',
  invalid_target: 'That window is closed or cannot hold this workspace'
}

/** The same when Orca does not say which of several workspaces it refused. */
const TOGETHER_REFUSALS: Record<string, string> = {
  ...WINDOW_REFUSALS,
  busy: 'One of the workspaces is already moving between windows',
  item_not_found: 'Orca no longer has one of these workspaces',
  invalid_target: 'One of these workspaces cannot have a window'
}

/** Why Orca refused a window call, in words: ours for a known code, else its message unless that only repeats the code. */
function windowRefusal(refusal: unknown, general: string, known: Record<string, string>): string {
  const { code, message } = (refusal ?? {}) as { code?: unknown; message?: unknown }
  const isWords = typeof message === 'string' && /\s/.test(message) && !(typeof code === 'string' && message.includes(code))
  return known[String(code)] ?? (isWords ? message : general)
}

/** Waits for a window call and tells its failure in words; `action` completes "Orca could not …". */
async function windowChange(call: Promise<unknown>, isDone: (answer: Raw) => boolean, action: string, known = WINDOW_REFUSALS): Promise<void> {
  const general = `Orca could not ${action}`
  const answer = await call.catch((error: Error) => {
    const ended = endedError(error, WINDOW_TIMEOUT_MS)
    if (ended !== error) throw new Error(`${general}: ${ended.message}`)
    throw new Error(mayHaveHappened(error) ? `Orca did not answer in time and may still ${action}` : windowRefusal(error, general, known))
  })
  // Null: the `orca` command did it.
  if (answer !== null && !(isRaw(answer) && isDone(answer))) throw new Error(windowRefusal(answer, general, known))
}

/** Brings a window of Orca to the front. */
export async function focusWindow(link: OrcaLink, windowKey: string): Promise<void> {
  const args = ['window', 'focus', '--window', windowKey, '--json']
  await windowChange(callOrCli(link, 'window.focus', { windowKey }, args, 'Could not show the window', WINDOW_TIMEOUT_MS), ({ focused }) => focused === true, 'show the window')
}

/** Sent with a claim, as by Orca's own menu: else Orca takes the caller for an agent, shows the window without focus and does not select the workspace in an open one. */
const byUser = { cause: 'user', select: true }

/** One claim for all, so that they get one window. No fallback: the `orca` command opens a window for each workspace. */
export async function openInNewWindow(link: OrcaLink, workspaceIds: readonly string[]): Promise<void> {
  const items = (await orcaKeysOf(link, workspaceIds)).map((key) => {
    if (key === undefined) throw new Error(TOGETHER_REFUSALS.item_not_found)
    return windowItem(key)
  })
  const claim = link.runtime('window.claim', { items, target: 'new-window', ...byUser }, WINDOW_TIMEOUT_MS)
  await windowChange(claim, ({ ok }) => ok === true, 'move the workspaces to a new window', TOGETHER_REFUSALS)
}

/** Gives a workspace to a new window or an open one, or releases it from its window, as the destination says. Only the first has an `orca` command. */
export async function moveToWindow(link: OrcaLink, workspaceId: string, to: 'new-window' | WindowDestination): Promise<void> {
  const item = windowItem(await orcaKeyOf(link, workspaceId))
  const move = (): Promise<unknown> => {
    if (to === 'new-window') {
      const args = ['open', '--new-window', '--worktree', worktreeSelector(workspaceId), '--json']
      return callOrCli(link, 'window.claim', { item, target: to, ...byUser }, args, 'Could not open a new window', WINDOW_TIMEOUT_MS)
    }
    if (to.action === 'claim') return link.runtime('window.claim', { item, target: { windowKey: to.windowKey }, ...byUser }, WINDOW_TIMEOUT_MS)
    // A release takes no `cause`.
    return link.runtime('window.release', { windowKey: to.releaseWindowKey, item, select: true }, WINDOW_TIMEOUT_MS)
  }
  await windowChange(move(), ({ ok }) => ok === true, 'move the workspace to the window')
}

/** As `START_WINDOW_MS`, for a move out of a window: the question which window it is and the release. */
const RELEASE_START_WINDOW_MS = DELETE_REQUEST_TIMEOUT_MS - 2 * WINDOW_TIMEOUT_MS - 5000

/**
 * Releases workspaces from their windows one after another; a failed one does not stop the rest. A child mostly has no claim of its own and
 * cannot be released: it follows its parent. So one that cannot leave yet is asked about again once another has left.
 */
export async function moveToMainWindow(link: OrcaLink, targets: readonly SleepTarget[]): Promise<Failure[]> {
  const startedAt = Date.now()
  const failed: Failure[] = []
  const keys = await orcaKeysOf(link, targets.map(({ workspaceId }) => workspaceId))
  let left = targets.flatMap(({ name }, index) => {
    const key = keys[index]
    if (key === undefined) failed.push({ name, reason: NOT_LISTED })
    return key === undefined ? [] : [{ name, key }]
  })
  for (let moved = true; moved && left.length > 0; ) {
    moved = false
    const kept: typeof left = []
    for (const target of left) {
      const { name, key } = target
      if (Date.now() - startedAt >= RELEASE_START_WINDOW_MS) {
        failed.push({ name, reason: 'Orca took too long to move the others, so it was not moved' })
        continue
      }
      const windows = await readWindows(link, key, WINDOW_TIMEOUT_MS)
      if (!windows) {
        failed.push({ name, reason: 'Orca did not say which window holds it' })
        continue
      }
      if (windows.owner === 'main') continue
      const toMain = windows.destinations.find(({ action, windowKey }) => action === 'release' && windowKey === 'main')
      if (!toMain) {
        kept.push(target)
        continue
      }
      await moveToWindow(link, key, toMain).then(
        () => (moved = true),
        (error: unknown) => failed.push({ name, reason: messageOf(error) })
      )
    }
    left = kept
  }
  return [...failed, ...left.map(({ name }) => ({ name, reason: 'Orca keeps it in the window of its parent or project' }))]
}

/** Orca stores any status it is given and exits with 0, so one that is not on the board is refused here. */
export async function setWorkspaceStatus(link: OrcaLink, workspaceId: string, status: string): Promise<void> {
  const board = boardOf(await link.runtime('ui.get', {}))
  if (!board.some(({ id }) => id === status)) throw new Error('This status is not on the Orca board')
  await setByCommand(link, workspaceId, ['--workspace-status', status], 'Could not move the workspace')
}

/** Orca itself refuses a parent that would close a loop. Null removes the link, also one to a parent that is gone. */
export async function setWorkspaceParent(link: OrcaLink, workspaceId: string, parentId: string | null): Promise<void> {
  if (parentId === null) await setByCommand(link, workspaceId, ['--no-parent'], 'Could not remove the workspace from its parent')
  else await setByCommand(link, workspaceId, ['--parent-worktree', worktreeSelector(parentId)], 'Could not set the parent')
}

/** Orca marks this skipped setup in its answer without a text. */
const SETUP_CHANGED = 'The project setup in orca.yaml was skipped because it changed since it was approved in Orca.'

/** Creates a worktree under this one, from its branch, and answers its id, with what Orca warns about, as a parent it did not record or a setup it skipped. Without `--setup`, so Orca's own setting decides whether the project's setup runs. */
export async function createChildWorktree(link: OrcaLink, parentId: string, name: string): Promise<{ workspaceId: string; warning?: string }> {
  const parent = findWorktree(await readWorktrees(link), parentId)
  if (!parent) throw new Error(NOT_LISTED)
  // A detached checkout has no branch, and git gives the head of a branch without a commit as zeros.
  const hasCommit = /[1-9a-f]/.test(String(parent.head ?? ''))
  // shortcut: Orca reads a local `<remote>/<x>` as the remote's branch, pass the full ref once it is tried live (docs/workspace-calls.md)
  const branch = hasCommit ? /^refs\/heads\/(.+)$/.exec(String(parent.branch))?.[1] : undefined
  // The name in one argument, so a leading `--` is not read as an option.
  const args = ['worktree', 'create', '--repo', `id:${parent.repoId}`, `--name=${name}`, '--parent-worktree', `id:${parent.id}`, ...(branch ? ['--base-branch', branch] : []), '--json']
  const failure = 'Could not create the worktree'
  const answer = await link.cli(args, failure, DELETE_REQUEST_TIMEOUT_MS).catch((error: Error) => {
    if (mayHaveHappened(error)) throw new Error(CREATE_UNANSWERED)
    const ended = endedError(error, DELETE_REQUEST_TIMEOUT_MS)
    throw ended === error ? error : new Error(`${failure}: ${ended.message}. The worktree may still appear in the tree.`)
  })
  const { result } = JSON.parse(answer) as { result: { worktree: Raw; warning?: string; setupTrustMismatch?: object; warnings?: { message: string }[] } }
  // Not a failure: the worktree exists, and a rejection would invite a second one.
  const warning = [result.warning, result.setupTrustMismatch && SETUP_CHANGED, ...(result.warnings ?? []).map(({ message }) => message)].filter(Boolean).join(' ')
  return { workspaceId: panelIdOf(result.worktree), ...(warning ? { warning } : {}) }
}

/** `orca worktree set` with these options, run once; a refusal has Orca's reason, any other end of the command starts with `failure` and says that the change may be made. */
async function setByCommand(link: OrcaLink, workspaceId: string, options: readonly string[], failure: string): Promise<void> {
  const args = ['worktree', 'set', '--worktree', worktreeSelector(workspaceId), ...options, '--json']
  await link.cli(args, failure, SET_TIMEOUT_MS).catch((error: Error) => {
    const ended = endedError(error, SET_TIMEOUT_MS)
    if (ended === error && !mayHaveHappened(error)) throw error
    throw new Error(`${failure}: ${ended.message.replace(/\.$/, '')}. Orca may still have made the change.`)
  })
}
