// Opens the menus and forms of the panel and does what their items say: of a row, a tab, a group, `+`, the two settings
// windows, and the menu that starts a terminal or an agent. `menu.ts`, `launcher.ts` and `options-menu.ts` draw them.
import '../protocol'
import { AGENT_REQUEST_TIMEOUT_MS, CHANGED_FILES_NOTE, CREATE_UNANSWERED, DELETE_REQUEST_TIMEOUT_MS, isOpenable, type Failure, type GroupNode, type InstalledAgent, type ModelCatalog, type ProjectTree, type SleepAnswer, type SleepTarget, type TreeNode, type WindowDestination, type WorkspaceMenuState, type WorkspaceNode, type WorkspaceTabs } from '../types'
import { agentLabel } from './agents'
import { needsAgentText, type DisplayOptions } from './display'
import { copyText } from './dom'
import type { Arrangement } from './drop-settings'
import { canonicalKey, isFavoriteCopy, removeFavorite } from './favorites'
import {
  favoritesWithNewGroup,
  GROUP_GONE,
  groupIdFromKey,
  groupKey,
  hiddenGroupOf,
  hideWithGroups,
  placeProject,
  removeFromGroupWithFavorites,
  replaceInManualOrder,
  ungroup,
  unhideWithGroups,
  type UserGroup
} from './groups'
import { canonicalHiddenKey, hasRowActions, isHiddenCopy } from './hidden'
import { agentIcon, icon, projectIcon } from './icons'
import { buildLauncher, type LauncherChoice } from './launcher'
import { manualOrderBucket, reorderProjects } from './manual-order'
import { buildChildForm, buildCloseConfirm, buildDeleteConfirm, buildDetailsForm, buildEditForm, PROJECT_COLORS, buildGroupMenu, buildMainMenu, buildRemoveProjectConfirm, buildRowMenu, buildSeveralMenu, buildTabMenu, buildUngroupConfirm, buildUnsavedConfirm, isTextHeld, openPopover, type DetailsValues, type Popover, type SubmenuEntry } from './menu'
import { isProjectRow } from './drag-drop'
import { buildOptionsMenu, buildProjectsMenu } from './options-menu'
import { buildProjectPicker } from './project-picker'
import { retry } from './retry'
import { rowItems, severalItems } from './row-items'
import { projectOf, projectsOf, workspaceChoices, type Row, type RowMarks } from './rows'
import { closeQuestion, hasOpen, terminalCloseNote, type RowNode, type TabNode } from './tab-rows'

/** The settings the menus change. */
type MenuSettings = Arrangement & { display: DisplayOptions }

/** What the menus need from the panel. */
export type RowMenusPanel = {
  /** Takes the focus when a menu closes. */
  treeEl: HTMLElement
  state: () => MenuSettings & Pick<RowMarks, 'selectedKey' | 'currentWorkspaceId'> & { tree: ProjectTree | null; agents: readonly InstalledAgent[] }
  setState: (marks: Partial<RowMarks>) => void
  saveSettings: (patch: Partial<MenuSettings> | ((now: MenuSettings) => Partial<MenuSettings>), changeGroups?: () => Promise<string | undefined>) => Promise<void>
  /** What the `Projects` section draws. */
  projectsNodes: () => TreeNode[]
  /** The row on screen with this key. */
  rowFor: (key: string | null) => Row | undefined
  /** Forgets a press on a row that has not become a drag. */
  cancelPress: () => void
  toggleFavoriteKey: (key: string) => void
  openWorkspace: (workspaceId: string) => Promise<void>
  /** As `openWorkspace`, but leaves the message under the tree as it is and rejects when Orca refuses. */
  openSilently: (workspaceId: string) => Promise<void>
  openTab: (node: TabNode) => Promise<void>
  /** Runs a host request, showing `pending` under the tree while it takes, and its error if it fails. */
  run: (action: () => Promise<unknown>, pending?: string) => Promise<void>
  /** Shows a message under the tree and returns its number, by which `clearFooter` takes away only this one. */
  showFooter: (text: string, isError: boolean) => number
  clearFooter: (owner: number) => void
  /** Tells that a sleep has started (true) or ended, whatever its result. */
  showSleep: (started: boolean) => void
  flash: (error: unknown) => void
  /** As `flash`, but a failed read of the tree, the tabs or the installed agents does not replace it. */
  showDeleteError: (error: unknown) => void
  reloadSoon: () => void
  /** The open tabs; null while the panel does not read them or cannot. */
  knownTabs: () => WorkspaceTabs | null
  loadTabs: () => Promise<void>
  loadTitles: (now: boolean) => void
  /** Drops the tab list and the marks that came from it. */
  forgetTabs: () => void
}

export type RowMenus = {
  /** The menu for a row, opened at a screen point: a project gets New tab / New workspace, a worktree New tab only, a user group its group menu, a tab the items of `buildTabMenu`. */
  showMenu: (row: Row, x: number, y: number) => void
  /** The menu for all of `nodes`, the selected workspaces, opened on the row of one of them. */
  showSeveralMenu: (node: WorkspaceNode, nodes: readonly WorkspaceNode[], x: number, y: number) => void
  /** Closes a tab, first asking when that stops a process or a turn, or drops unsaved edits. */
  closeTabRow: (node: TabNode, x: number, y: number) => void
  showNewGroupForm: (node: WorkspaceNode, x: number, y: number, secondProjectKey?: string) => void
  showAddMenu: (anchor: HTMLElement) => void
  showProjectSettings: (anchor: HTMLElement) => void
  showOptions: (anchor: HTMLElement) => void
}

/** Orca took 137 to 163 ms (measured 2026-12-24). */
const MARK_DELAY_MS = 500

/** How long a workspace's menu waits for the state its items name. */
const STATE_WAIT_MS = 150

/** How a message calls the fields of `Edit Details…`. */
const DETAIL_NAMES = { comment: 'comment', issue: 'GitHub issue', pullRequest: 'GitHub pull request' }

/** The keys the tree acts on, without the ones that open a menu. */
const TREE_KEYS = new Set(['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '])

type LastChoice = { model?: string; effort?: string }
const lastKey = (agent: string): string => `last:${agent}`

/** The model and effort an agent was last launched with, to start the launcher on them again; null when the read failed, so the caller must not save over it. */
async function loadLast(agent: string): Promise<LastChoice | null> {
  try {
    const stored = await retry(() => orca.storage.get(lastKey(agent)))
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {}
    const { model, effort } = stored as Record<string, unknown>
    return { ...(typeof model === 'string' ? { model } : {}), ...(typeof effort === 'string' ? { effort } : {}) }
  } catch {
    return null
  }
}

export function rowMenus(panel: RowMenusPanel): RowMenus {
  const { treeEl, state, setState, saveSettings, projectsNodes, rowFor, cancelPress, toggleFavoriteKey, openWorkspace, openSilently, openTab } = panel
  const { run, showFooter, clearFooter, showSleep, flash, showDeleteError, reloadSoon, knownTabs, loadTabs, loadTitles, forgetTabs } = panel

  /** Counts menus opened, so closing an older one (when a new one replaces it) does not unmark the new row. */
  let menuCount = 0

  function showMenu(row: Row, x: number, y: number): void {
    const { node } = row
    if (!hasRowActions(node)) return
    if (node.kind === 'tab') {
      showTabMenu(node, x, y)
      return
    }
    if (node.kind === 'group' && node.userGroup) {
      showGroupMenu(node, x, y)
      return
    }
    if (node.kind !== 'workspace') return
    if (isOpenable(node)) void withStates([node], (states, settled) => showRowMenu(node, row.parentKey, x, y, states[node.workspaceId] ?? {}, settled))
    else showRowMenu(node, row.parentKey, x, y, {}, true)
  }

  function showSeveralMenu(node: WorkspaceNode, nodes: readonly WorkspaceNode[], x: number, y: number): void {
    void withStates(nodes, (states, settled) => {
      const { sleep: awake, moveStatuses, sharedWindow, openInNewWindow: movable, removeFromParent: children } = severalItems(nodes, states, isAwake)
      if (!awake && !moveStatuses) {
        flash(new Error('Could not read the statuses from Orca'))
        return
      }
      const menu = buildSeveralMenu({
        ...(awake
          ? {
              sleep: {
                count: awake.length,
                ...(awake.length > 0
                  ? {
                      onPick: () => {
                        popover.close()
                        void sleepWorkspaces(targetsOf(awake), false)
                      }
                    }
                  : {})
              }
            }
          : {}),
        ...(moveStatuses
          ? {
              moveStatuses: moveStatuses.board.map(({ id, label }) => ({
                label,
                checked: id === moveStatuses.current,
                onPick: () => {
                  popover.close()
                  // As with one workspace: Orca would store the status on one that only shows it.
                  void moveToStatus(nodes.filter(({ workspaceId }) => !settled || states[workspaceId]?.status?.current !== id), id)
                }
              }))
            }
          : {}),
        ...(sharedWindow
          ? {
              sharedWindow: {
                onShow: () => {
                  popover.close()
                  showWindow(sharedWindow)
                },
                onLeave: () => {
                  popover.close()
                  void run(async () => {
                    const { failed } = await orca.plugin.request('workspaces.moveToMainWindow', { targets: targetsOf(nodes) }, { timeoutMs: DELETE_REQUEST_TIMEOUT_MS })
                    if (failed.length > 0) throw failureOf('Could not move to the main window', failed)
                  }, 'Moving…').then(reloadSoon)
                }
              }
            }
          : {}),
        ...(movable
          ? {
              openInNewWindow: {
                count: movable.length,
                onPick: () => {
                  popover.close()
                  const workspaceIds = movable.map(({ workspaceId }) => workspaceId)
                  // The worker may read the list of workspaces twice before the claim, longer than the default limit.
                  void run(() => orca.plugin.request('workspaces.openInNewWindow', { workspaceIds }, { timeoutMs: DELETE_REQUEST_TIMEOUT_MS }), 'Moving…').then(reloadSoon)
                }
              }
            }
          : {}),
        ...(children
          ? {
              onRemoveFromParent: () => {
                popover.close()
                const remove = ({ workspaceId }: WorkspaceNode): Promise<unknown> => orca.plugin.request('workspace.setParent', { workspaceId, parentId: null })
                void changeEach(children, remove, 'Removing from the parent…', 'Could not remove from the parent')
              }
            }
          : {})
      })
      const popover = openRowMenu(node, x, y, menu)
    })
  }

  const targetsOf = (nodes: readonly WorkspaceNode[]): SleepTarget[] => nodes.map(({ workspaceId, label }) => ({ workspaceId, name: label }))

  const showWindow = (windowKey: string): void => void run(() => orca.plugin.request('window.focus', { windowKey }))

  /** Whether `Sleep` may have something to close in the workspace. */
  const isAwake = (workspaceId: string): boolean => hasOpen(workspaceId, state().tree?.nodes ?? [], knownTabs())

  /** The menu that waits for the state of its workspaces; aborted when it opens or is given up. */
  let waiting: AbortController | null = null

  /**
   * Opens a menu by `open` once Orca has told the workspaces' states, or without them after `STATE_WAIT_MS`; whatever the person does meanwhile drops it.
   * `settled` is false when a move to a status was still to end as the states were read, so they may tell the status before it.
   */
  async function withStates(nodes: readonly WorkspaceNode[], open: (states: Record<string, WorkspaceMenuState>, settled: boolean) => void): Promise<void> {
    const settled = movesLeft === 0
    waiting?.abort()
    const wait = new AbortController()
    waiting = wait
    const { signal } = wait
    const drop = (): void => wait.abort()
    window.addEventListener('pointerdown', drop, { capture: true, signal })
    window.addEventListener(
      'keydown',
      (event) => {
        // Meant for the menu, so the tree must not act on it.
        if (TREE_KEYS.has(event.key)) {
          event.preventDefault()
          event.stopPropagation()
        }
        drop()
      },
      { capture: true, signal }
    )
    window.addEventListener('blur', drop, { signal })
    // The press that opens the menu must not turn into a drag while it waits.
    cancelPress()
    const states = await Promise.race([
      orca.plugin.request('workspace.menuState', { workspaceIds: nodes.map(({ workspaceId }) => workspaceId) }).catch(() => null),
      new Promise<null>((done) => window.setTimeout(done, STATE_WAIT_MS, null))
    ])
    if (signal.aborted) return
    wait.abort()
    open(states ?? {}, settled)
  }

  /** Moves to a status run one after another, so the last choice wins; `movesLeft` counts those that have not ended. */
  let moves: Promise<unknown> = Promise.resolve()
  let movesLeft = 0

  function queueMove(move: () => Promise<unknown>): Promise<unknown> {
    movesLeft++
    const done = moves.then(move).finally(() => movesLeft--)
    moves = done.catch(() => null)
    return done
  }

  /** New tab opens the workspace menu in its place; New workspace (projects only) opens Orca's window. */
  function showRowMenu(node: WorkspaceNode, parentKey: string | null, x: number, y: number, menuState: WorkspaceMenuState, settled: boolean): void {
    const { tree, groups, hidden, favorites, display } = state()
    const items = rowItems(node, parentKey, menuState, { nodes: tree?.nodes ?? [], groups, hidden, favorites, groupBy: display.group, isAwake })
    const { sleep: sleepItem, markRead, mute, pin, moveToStatus: status, showWindow: owner, reveal, copyPath, copyName, copyRenameError, parentAndChildren, edit } = items
    const sleep = (withDescendants: boolean) => (): void => {
      popover.close()
      void sleepWorkspaces([{ workspaceId: node.workspaceId, name: node.label }], withDescendants)
    }
    const moveToWindow = (to: 'new-window' | WindowDestination) => (): void => {
      popover.close()
      // The worker may first read the list of workspaces twice, longer than the default limit. The same before a mute.
      void run(() => orca.plugin.request('workspace.moveToWindow', { workspaceId: node.workspaceId, to }, { timeoutMs: DELETE_REQUEST_TIMEOUT_MS }), 'Moving…').then(reloadSoon)
    }
    const setParent = (parentId: string | null, pending: string): void =>
      void run(() => orca.plugin.request('workspace.setParent', { workspaceId: node.workspaceId, parentId }), pending).then(reloadSoon)
    /** The list of possible parents, in place of the submenu of `item`. */
    const openParents = (item: HTMLElement, { current = null, allowed }: NonNullable<WorkspaceMenuState['parents']>): void => {
      const picker = buildProjectPicker({
        noun: 'workspaces',
        projects: workspaceChoices(state().tree?.nodes ?? [], allowed).map(({ id, label, project }) => ({
          id,
          label,
          glyph: () => (project ? projectIcon(project.icon, project.color) : icon('folder'))
        })),
        current,
        showBack: popover.flyoutCovers(),
        onBack: () => popover.closeFlyout(true),
        onPick: (id) => {
          popover.close()
          if (id !== current) setParent(id, 'Setting the parent…')
        }
      })
      popover.flyout(item, picker, () => {})
    }
    const familyItems = ({ newChild, chooseParent, openParent, removeFromParent }: Exclude<typeof parentAndChildren, false>): SubmenuEntry[] => [
      ...(newChild
        ? [
            {
              label: 'New Child Worktree…',
              onPick: () => {
                popover.close()
                showChildForm(node, x, y)
              }
            }
          ]
        : []),
      ...(chooseParent
        ? [
            {
              label: openParent ? 'Change Parent Worktree…' : 'Set Parent Worktree…',
              onPick: (item: HTMLElement) => openParents(item, menuState.parents!),
              disabled: !chooseParent.isOn
            }
          ]
        : []),
      ...(openParent
        ? [
            {
              label: 'Open Parent Worktree',
              onPick: () => {
                popover.close()
                void openWorkspace(openParent)
              }
            }
          ]
        : []),
      ...(removeFromParent
        ? [
            {
              label: 'Remove from Parent',
              onPick: () => {
                popover.close()
                setParent(null, 'Removing from the parent…')
              }
            }
          ]
        : [])
    ]
    const menu = buildRowMenu({
      isProject: isProjectRow(node),
      onNewTab: () => {
        popover.close()
        showWorkspaceMenu(node, x, y)
      },
      ...(items.newGroup
        ? {
            onNewGroup: () => {
              popover.close()
              showNewGroupForm(node, x, y)
            }
          }
        : {}),
      ...(items.removeFromGroup
        ? {
            onRemoveFromGroup: () => {
              popover.close()
              saveSettings(({ groups, favorites }) => removeFromGroupWithFavorites(groups, favorites, node.key))
            }
          }
        : {}),
      ...(items.moveToGroup
        ? {
            moveToGroup: items.moveToGroup.map((group) => ({
              label: group.name,
              onPick: () => {
                popover.close()
                moveProjectToGroupId(node.key, group.id)
              }
            }))
          }
        : {}),
      ...(items.favorite
        ? {
            favorite: {
              ...items.favorite,
              onToggle: () => {
                popover.close()
                toggleFavoriteKey(node.key)
              }
            }
          }
        : {}),
      ...(items.hidden
        ? {
            hidden: {
              ...items.hidden,
              onToggle: () => {
                popover.close()
                if (isHiddenCopy(node.key)) unhideProjectKey(node.key)
                else hideProjectKey(node.key)
              }
            }
          }
        : {}),
      ...(sleepItem
        ? {
            sleep: sleepItem.descendants
              ? [
                  { label: 'This Workspace', onPick: sleep(false), disabled: !sleepItem.isOn },
                  { label: `With Descendants (${sleepItem.descendants.count})`, onPick: sleep(true), disabled: !sleepItem.descendants.isOn }
                ]
              : sleepItem.isOn
                ? { onPick: sleep(false) }
                : {}
          }
        : {}),
      ...(markRead
        ? {
            markRead: {
              ...markRead,
              onToggle: () => {
                popover.close()
                const next = !node.unread
                void run(
                  () => orca.plugin.request('workspace.setUnread', { workspaceId: node.workspaceId, unread: next }),
                  next ? 'Marking unread…' : 'Marking read…'
                ).then(reloadSoon)
              }
            }
          }
        : {}),
      ...(copyName
        ? {
            onCopyName: () => {
              popover.close()
              copy(copyName, 'name')
            }
          }
        : {}),
      ...(mute
        ? {
            mute: {
              ...mute,
              onToggle: () => {
                popover.close()
                void run(() => orca.plugin.request('workspace.setMuted', { workspaceId: node.workspaceId, muted: !mute.active }, { timeoutMs: DELETE_REQUEST_TIMEOUT_MS }), mute.active ? 'Unmuting…' : 'Muting…').then(reloadSoon)
              }
            }
          }
        : {}),
      ...(pin
        ? {
            pin: {
              ...pin,
              onToggle: () => {
                popover.close()
                void run(() => orca.plugin.request('workspace.setPinned', { workspaceId: node.workspaceId, pinned: !pin.active }), pin.active ? 'Unpinning…' : 'Pinning…').then(reloadSoon)
              }
            }
          }
        : {}),
      ...(status
        ? {
            moveToStatus: status.board.map(({ id, label }) => ({
              label,
              checked: id === status.current,
              onPick: () => {
                popover.close()
                if (settled && id === status.current) return
                void run(() => queueMove(() => orca.plugin.request('workspace.setStatus', { workspaceId: node.workspaceId, status: id })), 'Moving…').then(reloadSoon)
              }
            }))
          }
        : {}),
      ...(owner
        ? {
            onShowWindow: () => {
              popover.close()
              showWindow(owner)
            }
          }
        : {}),
      ...(items.openInNewWindow ? { onOpenInNewWindow: moveToWindow('new-window') } : {}),
      ...(items.moveToWindow ? { moveToWindow: items.moveToWindow.map((to) => ({ label: to.label, onPick: moveToWindow(to), disabled: to.disabled })) } : {}),
      ...(items.openIn
        ? {
            openIn: items.openIn.map(({ id, label }) => ({
              label,
              onPick: () => {
                popover.close()
                void run(() => orca.plugin.request('workspace.openIn', { workspaceId: node.workspaceId, applicationId: id }), `Opening in ${label}…`)
              }
            }))
          }
        : {}),
      ...(parentAndChildren ? { parentAndChildren: familyItems(parentAndChildren) } : {}),
      ...(copyRenameError
        ? {
            onCopyRenameError: () => {
              popover.close()
              copy(copyRenameError, 'error')
            }
          }
        : {}),
      ...(copyPath
        ? {
            onCopyPath: () => {
              popover.close()
              copy(copyPath, 'path')
            }
          }
        : {}),
      ...(reveal
        ? {
            onReveal: () => {
              popover.close()
              void run(() => orca.plugin.request('workspace.reveal', { path: reveal }))
            }
          }
        : {}),
      ...(edit
        ? {
            onEdit: () => {
              popover.close()
              showEditDetails(node, x, y, edit)
            }
          }
        : {}),
      ...(items.delete
        ? {
            onDelete: () => {
              popover.close()
              showDeleteConfirm(node, x, y, menuState)
            }
          }
        : {}),
      ...(items.editProject
        ? {
            onEditProject: () => {
              popover.close()
              showEditProject(node, x, y)
            }
          }
        : {}),
      ...(items.removeProject
        ? {
            onRemoveProject: () => {
              popover.close()
              showRemoveProjectConfirm(node, x, y)
            }
          }
        : {}),
      ...(items.newWorkspace
        ? {
            onNewWorkspace: () => {
              popover.close()
              void run(() => orca.plugin.request('worktree.new', { workspaceId: node.workspaceId }))
            }
          }
        : {})
    })
    const popover = openRowMenu(node, x, y, menu)
  }

  /** Puts workspaces, or them and all under them, to sleep without a question, as Orca does. One request may leave some for the next. */
  async function sleepWorkspaces(all: SleepTarget[], withDescendants: boolean): Promise<void> {
    showSleep(true)
    const failed: Failure[] = []
    let input: { targets: SleepTarget[]; withDescendants?: true } = { targets: all, ...(withDescendants ? { withDescendants } : {}) }
    while (input.targets.length > 0) {
      const { targets } = input
      const answer: SleepAnswer = await orca.plugin.request('workspace.sleep', input, { timeoutMs: DELETE_REQUEST_TIMEOUT_MS }).catch((error: unknown) => {
        const reason = reasonOf(error)
        return { failed: targets.map(({ name }) => ({ name, reason })), left: [] }
      })
      failed.push(...answer.failed)
      input = { targets: answer.left }
    }
    showSleep(false)
    if (failed.length > 0) showDeleteError(failureOf('Could not put to sleep', failed))
    // After a failure too: a sleep that ran out of time may still have happened.
    reloadSoon()
  }

  /** Moves workspaces to a column of the board. */
  async function moveToStatus(nodes: readonly WorkspaceNode[], status: string): Promise<void> {
    if (nodes.length === 0) return
    await changeEach(nodes, ({ workspaceId }) => orca.plugin.request('workspace.setStatus', { workspaceId, status }), 'Moving…', 'Could not move', queueMove)
  }

  /** Changes workspaces one after another; a failed one does not stop the rest. `start` may let the whole wait for its turn. */
  async function changeEach(
    nodes: readonly WorkspaceNode[],
    change: (node: WorkspaceNode) => Promise<unknown>,
    pending: string,
    failure: string,
    start = (all: () => Promise<unknown>): Promise<unknown> => all()
  ): Promise<void> {
    const owner = showFooter(pending, false)
    const failed: Failure[] = []
    await start(async () => {
      for (const node of nodes) await change(node).catch((error: unknown) => failed.push({ name: node.label, reason: reasonOf(error) }))
    })
    if (failed.length > 0) showDeleteError(failureOf(failure, failed))
    else clearFooter(owner)
    reloadSoon()
  }

  const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

  /** One message for all workspaces an action failed on. */
  const failureOf = (what: string, failed: readonly Failure[]): Error => new Error(`${what} ${failed.map(({ name, reason }) => `“${name}”: ${reason}`).join('; ')}`)

  function copy(text: string, what: 'path' | 'name' | 'error'): void {
    void run(async () => {
      if (!copyText(text)) throw new Error(`Could not copy the ${what}`)
    })
  }

  function showTabMenu(node: TabNode, x: number, y: number): void {
    const { tab, reference } = node
    const { filePath, relativePath } = tab
    const menu = buildTabMenu({
      onOpen: () => {
        popover.close()
        void openTab(node)
      },
      ...(tab.endedPanes
        ? {
            markRead: {
              unread: tab.unread === true,
              onToggle: () => {
                popover.close()
                const unread = !tab.unread
                void run(() => orca.plugin.request('tab.setUnread', { tab, unread }), unread ? 'Marking unread…' : 'Marking read…').then(() => {
                  window.setTimeout(() => void loadTabs(), MARK_DELAY_MS)
                })
              }
            }
          }
        : {}),
      ...(node.canPin
        ? {
            pin: {
              active: tab.pinned === true,
              onToggle: () => {
                popover.close()
                void run(() => orca.plugin.request('tab.setPinned', { tab, pinned: !tab.pinned }), tab.pinned ? 'Unpinning…' : 'Pinning…').then(loadTabs)
              }
            }
          }
        : {}),
      ...(node.canColor
        ? {
            color: {
              selected: tab.color ?? null,
              onPick: (color: string | null) => {
                popover.close()
                void run(() => orca.plugin.request('tab.setColor', { tab, color }), 'Changing the tab color…').then(loadTabs)
              }
            }
          }
        : {}),
      onCopyId: () => {
        popover.close()
        void run(async () => {
          if (!copyText(reference)) throw new Error('Could not copy the ID')
        })
      },
      ...(node.hasAgent
        ? {
            onCopySessionId: () => {
              popover.close()
              void run(async () => {
                const { sessionId } = await orca.plugin.request('tab.sessionId', { tab })
                // The click still counts for a few seconds, so the copy may wait for the answer.
                if (!copyText(sessionId)) throw new Error('Could not copy the session ID')
              })
            }
          }
        : {}),
      // A combined diff has no relative path: it is not one file.
      ...(filePath && relativePath
        ? {
            onCopyPath: () => {
              popover.close()
              copy(filePath, 'path')
            },
            onCopyRelativePath: () => {
              popover.close()
              copy(relativePath, 'path')
            },
            ...(tab.local
              ? {
                  onReveal: () => {
                    popover.close()
                    void run(() => orca.plugin.request('tab.reveal', { tab }))
                  }
                }
              : {})
          }
        : {}),
      ...(node.canRename
        ? {
            onRename: () => {
              popover.close()
              showRenameTab(node, x, y)
            }
          }
        : {}),
      ...(node.close !== 'never'
        ? {
            onClose: () => {
              popover.close()
              // The agent may have started a turn while the menu was open.
              // shortcut: a turn begun since the last poll (3 s) is missed, read the tabs again first if that ever cuts one off
              const now = rowFor(node.key)?.node
              closeTabRow(now?.kind === 'tab' ? now : node, x, y)
            }
          }
        : {})
    })
    const popover = openRowMenu(node, x, y, menu)
  }

  function showRenameTab(node: TabNode, x: number, y: number): void {
    const form = buildEditForm({
      name: node.label,
      title: 'Rename tab',
      onSave: (name) => {
        popover.close()
        if (name === node.label) return
        void run(() => orca.plugin.request('tab.rename', { tab: node.tab, name }), 'Renaming…').then(loadTabs)
      }
    })
    const popover = openRowMenu(node, x, y, form)
  }

  function closeTabRow(node: TabNode, x: number, y: number): void {
    const close = (): void => void run(async () => {
      if (!('unsaved' in (await orca.plugin.request('tab.close', { tab: node.tab })))) return
      if (isTextHeld()) throw new Error(`“${node.label}” was not closed. It has unsaved changes.`)
      confirmDiscard(node, x, y)
    }, 'Closing…').then(loadTabs)
    if (node.close === 'never') return
    const ask = (busyNote: string, idle?: boolean): void => {
      const question = closeQuestion(node, idle)
      if (question === 'none') close()
      else if (question === 'unsaved') confirmDiscard(node, x, y)
      else if (isTextHeld()) flash(`“${node.label}” was not closed. ${question === 'busy' ? busyNote : 'It is pinned.'}`)
      else confirmClose(node, x, y, question === 'busy' ? busyNote : '', close)
    }
    if (node.close !== 'check') return ask('Its agent is working or waiting for you; closing stops the turn.')
    // A failed check asks, as one that found something running does.
    void orca.plugin.request('tab.activity', { tab: node.tab }).catch(() => ({ idle: false, running: false, programs: [] })).then(({ idle, programs }) => ask(terminalCloseNote(programs), idle))
  }

  function confirmDiscard(node: TabNode, x: number, y: number): void {
    const then = (action: () => void) => (): void => {
      popover.close()
      action()
    }
    const dialog = buildUnsavedConfirm({
      name: node.label,
      onCancel: () => popover.close(),
      onDiscard: then(() => void run(() => orca.plugin.request('tab.close', { tab: node.tab, discard: true }), 'Closing…').then(loadTabs)),
      onShow: then(() => void openTab(node))
    })
    const popover = openRowMenu(node, x, y, dialog, undefined, false)
  }

  function confirmClose(node: TabNode, x: number, y: number, note: string, close: () => void): void {
    const dialog = buildCloseConfirm({
      name: node.label,
      pinned: node.tab.pinned === true,
      note,
      onCancel: () => popover.close(),
      onConfirm: () => {
        popover.close()
        close()
      }
    })
    // The cross on a row must not move the selection; the menu has already moved it.
    const popover = openRowMenu(node, x, y, dialog, undefined, false)
  }

  /** Menu for a project group row: Favorites, Hide/Unhide, Ungroup all projects, Rename and the colours. */
  function showGroupMenu(node: GroupNode, x: number, y: number): void {
    const groupId = groupIdFromKey(node.key)
    if (!groupId) return
    const hidden = isHiddenCopy(node.key)
    const menu = buildGroupMenu({
      onRename: () => {
        popover.close()
        showRenameGroup(node, groupId, x, y)
      },
      color: {
        selected: state().groups.find((group) => group.id === groupId)?.color ?? null,
        onPick: (color) => {
          popover.close()
          editGroupId(groupId, { color })
        }
      },
      onUngroup: () => {
        popover.close()
        ungroupOrAsk(node, groupId, x, y)
      },
      ...(!hidden
        ? {
            favorite: {
              active: state().favorites.includes(canonicalKey(node.key)),
              onToggle: () => {
                popover.close()
                toggleFavoriteKey(node.key)
              }
            }
          }
        : {}),
      hidden: {
        active: hidden,
        onToggle: () => {
          popover.close()
          if (hidden) unhideProjectKey(node.key)
          else hideProjectKey(node.key)
        }
      }
    })
    const popover = openRowMenu(node, x, y, menu)
  }

  /** `New group from project` (and the create-group drop): a `New group` form with name and colour; saving creates a new group containing `node` (and optionally `secondProjectKey`). */
  function showNewGroupForm(node: WorkspaceNode, x: number, y: number, secondProjectKey?: string): void {
    const form = buildEditForm({
      name: '',
      title: 'New group',
      submitLabel: 'Create',
      color: null,
      onSave: (name, color) => {
        popover.close()
        createGroupForProject(node.key, name, color, secondProjectKey)
      }
    })
    const popover = openRowMenu(node, x, y, form)
  }

  /** Keeps the group id, so Favorites, Hidden, manual order and collapsed state stay intact. */
  function showRenameGroup(node: GroupNode, groupId: string, x: number, y: number): void {
    const form = buildEditForm({
      name: node.label,
      title: 'Rename group',
      onSave: (name) => {
        popover.close()
        if (name !== node.label) editGroupId(groupId, { name })
      }
    })
    const popover = openRowMenu(node, x, y, form)
  }

  /** `Edit Details…`: a form in place of the row menu, with the fields of `values`; saving reloads the tree. */
  function showEditDetails(node: WorkspaceNode, x: number, y: number, values: DetailsValues): void {
    const { workspaceId } = node
    let open = true
    const form = buildDetailsForm({
      values,
      onSave: async ({ name, ...details }) => {
        const rest = Object.keys(details) as (keyof typeof details)[]
        if (name === undefined && rest.length === 0) {
          popover.close()
          return null
        }
        const owner = showFooter('Saving…', false)
        let saved: DetailsValues = {}
        try {
          if (name !== undefined) {
            await orca.plugin.request('workspace.rename', { workspaceId, name })
            saved = { name }
          }
          if (rest.length > 0) await orca.plugin.request('workspace.setDetails', { workspaceId, ...details })
          popover.close()
          return null
        } catch (error: unknown) {
          const why = error instanceof Error ? error.message : String(error)
          const reason = saved.name === undefined ? why : `Saved: name. Failed: ${rest.map((key) => DETAIL_NAMES[key]).join(', ')}. ${why}`
          if (!open) showDeleteError(reason)
          return { reason, saved }
        } finally {
          clearFooter(owner)
          // Read again after a failure too: a part may be saved, and so may be a change that ran out of time.
          reloadSoon()
        }
      }
    })
    // The person may leave the panel to copy a number: the typed text must stay.
    const popover = openRowMenu(node, x, y, form, () => (open = false), true, true)
  }

  /** `New Child Worktree…`: a form with the name; the new worktree is opened, also when the form was closed meanwhile. */
  function showChildForm(node: WorkspaceNode, x: number, y: number): void {
    let open = true
    const form = buildChildForm(async (name) => {
      const owner = showFooter('Creating worktree…', false)
      try {
        const { workspaceId, warning } = await orca.plugin.request('worktree.createChild', { workspaceId: node.workspaceId, name }, { timeoutMs: DELETE_REQUEST_TIMEOUT_MS })
        popover.close()
        clearFooter(owner)
        // The form may have been closed long ago: the message under the tree can be of another action by now.
        openSilently(workspaceId).then(
          () => {
            if (warning) showDeleteError(warning)
          },
          ({ message }: Error) => showDeleteError(warning ? `${warning} Could not open it: ${message}` : message)
        )
        return null
      } catch (error: unknown) {
        const { code, message } = error as { code?: unknown; message: string }
        const reason = code === 'timeout' ? CREATE_UNANSWERED : message
        if (open) clearFooter(owner)
        else showDeleteError(reason)
        return reason
      } finally {
        // Read again after a failure too: a creation that ran out of time may still have happened.
        reloadSoon()
      }
    })
    const popover = openRowMenu(node, x, y, form, () => (open = false), true, true)
  }

  /**
   * Confirmation popover before deleting a linked worktree or non-root folder workspace. When a delete is refused
   * over changed files it opens again with the file list and Force Delete, as Orca's own toast does; Orca offers force
   * only for refusals it recognises, so any other error (timeout, not found) is shown under the tree, which is reread.
   * So is this refusal while a form with typed text is open: the dialog would take its place.
   */
  function showDeleteConfirm(node: WorkspaceNode, x: number, y: number, menuState: WorkspaceMenuState, failure?: string): void {
    const dialog = buildDeleteConfirm({
      name: node.label,
      failure,
      git: node.git,
      // Unknown for a git worktree too: one of a Multi-Repo Project has the checkouts of its other repositories.
      hasCheckouts: menuState.hasCheckouts ?? 'unknown',
      hasDescendants: menuState.descendants ? menuState.descendants.length > 0 : 'unknown',
      onCancel: () => popover.close(),
      onConfirm: () => {
        popover.close()
        const force = failure !== undefined
        const owner = showFooter('Deleting…', false)
        orca.plugin.request('workspace.delete', { workspaceId: node.workspaceId, force }, { timeoutMs: DELETE_REQUEST_TIMEOUT_MS }).then(
          () => {
            clearFooter(owner)
            reloadSoon()
          },
          (error: unknown) => {
            const text = error instanceof Error ? error.message : String(error)
            if (!text.includes(CHANGED_FILES_NOTE)) {
              showDeleteError(error)
              // The deletion may still have removed all or part of the workspace.
              reloadSoon()
              return
            }
            clearFooter(owner)
            if (isTextHeld()) {
              // Without the files: this message has no height limit, a long list would cover the tree.
              showDeleteError(`Could not delete “${node.label}”. ${CHANGED_FILES_NOTE}`)
              reloadSoon()
              return
            }
            // The host may prefix a worker error, so the dialog starts at the note.
            showDeleteConfirm(node, x, y, menuState, text.slice(text.indexOf(CHANGED_FILES_NOTE)))
          }
        )
      }
    })
    const popover = openRowMenu(node, x, y, dialog)
  }

  /** `Edit Project…`: the name and the badge colour; only what changed is sent. */
  function showEditProject(node: WorkspaceNode, x: number, y: number): void {
    const color = node.badgeColor ?? node.color ?? ''
    const form = buildEditForm({
      title: 'Edit project',
      name: node.label,
      color,
      palette: PROJECT_COLORS,
      cancel: true,
      onSave: (name, picked) => {
        popover.close()
        const changes = { ...(name === node.label ? {} : { name }), ...(picked === null || picked === color ? {} : { color: picked }) }
        if (Object.keys(changes).length === 0) return
        const owner = showFooter('Saving…', false)
        // Read again after a failure too: a change that ran out of time may still have happened.
        orca.plugin.request('project.update', { workspaceId: node.workspaceId, ...changes }).then(() => clearFooter(owner), showDeleteError).then(reloadSoon)
      }
    })
    const popover = openRowMenu(node, x, y, form, undefined, true, true)
  }

  /** Asks, then makes Orca forget the project. Its saved settings stay, as for any project that leaves the tree (`docs/decisions.md`). */
  function showRemoveProjectConfirm(node: WorkspaceNode, x: number, y: number): void {
    const dialog = buildRemoveProjectConfirm({
      name: node.label,
      onCancel: () => popover.close(),
      onConfirm: () => {
        popover.close()
        const owner = showFooter('Removing project…', false)
        // Read again after a failure too: a removal that ran out of time may still have happened.
        orca.plugin.request('project.remove', { workspaceId: node.workspaceId }).then(() => clearFooter(owner), showDeleteError).then(reloadSoon)
      }
    })
    const popover = openRowMenu(node, x, y, dialog)
  }

  /** The `+` menu, under its button: a new workspace (Orca's window, which picks the project itself) or a new tab. */
  function showAddMenu(anchor: HTMLElement): void {
    const box = anchor.getBoundingClientRect()
    const x = box.left
    const y = box.bottom + 2
    const menu = buildRowMenu({
      labels: { tab: 'Create new tab', workspace: 'Create new workspace' },
      onNewTab: () => {
        popover.close()
        showWorkspaceMenu(null, x, y, true)
      },
      onNewWorkspace: () => {
        popover.close()
        void run(() => orca.plugin.request('worktree.new', {}))
      }
    })
    const popover = openRowMenu(null, x, y, menu)
  }

  /** Applies a display choice and saves it. */
  function setDisplay(patch: Partial<DisplayOptions>): void {
    saveSettings({ display: { ...state().display, ...patch } })
  }

  function createGroupForProject(projectKey: string, name: string, color: string | null, secondProjectKey?: string): void {
    const keys = (secondProjectKey ? [projectKey, secondProjectKey] : [projectKey]).map(canonicalKey)
    // Only a drop makes a group inside Favorites; the menu's `New group from project` puts it in Projects.
    const inFavorites = secondProjectKey !== undefined && isFavoriteCopy(projectKey)
    const projects = new Map(projectsOf(state().tree?.nodes ?? []).map((project) => [project.key, project.workspaceId]))
    const workspaceIds = keys.flatMap((key) => projects.get(key) ?? [])
    if (workspaceIds.length < keys.length) {
      flash('Orca no longer lists this project')
      return
    }
    let groupId: string | undefined
    const patch = ({ groups, favorites, display, manualOrder }: MenuSettings): Partial<MenuSettings> => {
      if (groupId === undefined) return {}
      const id = groupId
      const created = { id, name, projects: [], ...(color ? { color } : {}) }
      const nextFavorites = favoritesWithNewGroup(favorites, id, keys, inFavorites)
      const next: Partial<MenuSettings> = { groups: keys.reduce<UserGroup[]>((list, key) => placeProject(list, key, id), [...groups, created]) }
      if (inFavorites || nextFavorites.length !== favorites.length) next.favorites = nextFavorites
      let { flat } = manualOrder
      if (display.sort === 'manual' && display.group === 'none') {
        // A group in Favorites is not drawn in Projects: it only inherits a slot the target already had saved.
        const visibleTopKeys = inFavorites ? [] : projectsNodes().map((node) => node.key)
        flat = replaceInManualOrder(flat, visibleTopKeys, keys[0]!, groupKey(id)).filter((key) => key !== keys[1])
      }
      // The rows of a group in Favorites follow this order in every Sort by.
      if (inFavorites) flat = reorderProjects(flat, keys, keys[1]!, keys[0]!, 'after')
      if (flat !== manualOrder.flat) next.manualOrder = { ...manualOrder, flat }
      return next
    }
    void saveSettings(patch, async () => {
      const created = await orca.plugin.request('group.create', { name, color, workspaceIds })
      groupId = created.groupId
      return created.warning
    })
  }

  function moveProjectToGroupId(projectKey: string, groupId: string): void {
    // Deleted in Orca while the menu was open: nothing would be asked, and the project would still leave Favorites.
    if (!state().groups.some(({ id }) => id === groupId)) {
      flash(GROUP_GONE)
      return
    }
    const key = canonicalKey(projectKey)
    saveSettings(({ groups, favorites }) => ({
      groups: placeProject(groups, key, groupId),
      ...(favorites.includes(key) ? { favorites: removeFavorite(favorites, key) } : {})
    }))
  }

  function editGroupId(groupId: string, change: { name?: string; color?: string | null }): void {
    const patch = ({ groups }: MenuSettings): Partial<MenuSettings> => ({
      groups: groups.map((group) => (group.id === groupId ? { ...group, ...change, color: (change.color === undefined ? group.color : change.color) ?? undefined } : group))
    })
    void saveSettings(patch, async () => {
      await orca.plugin.request('group.update', { groupId, ...change })
      return undefined
    })
  }

  /** The groups whose ungrouping waits for Orca. */
  const ungrouping = new Set<string>()

  /** `inside`: the ids of the groups in it that the person agreed to delete with it. */
  function ungroupRow(node: GroupNode, groupId: string, inside: string[]): void {
    // A second one would find the group gone and take its projects for shown by the person.
    if (ungrouping.has(groupId)) return
    ungrouping.add(groupId)
    const { groups, hidden } = state()
    const drawn = projectsOf([node]).map(({ key }) => canonicalHiddenKey(key))
    // A timed read may list these as hidden before Orca answers; only the group, if still hidden, decides whether they stay so.
    const shown = groups.find(({ id }) => id === groupId)?.projects.filter((key) => !hidden.includes(key)) ?? []
    const patch = (now: MenuSettings): Partial<MenuSettings> => {
      const from = { ...now, hidden: now.hidden.filter((key) => !shown.includes(key)) }
      const next = ungroup(from, groupId, drawn)
      return {
        groups: next.groups,
        hidden: next.hidden,
        ...(String(next.favorites) === String(now.favorites) ? {} : { favorites: next.favorites }),
        ...(String(next.manualOrder.flat) === String(now.manualOrder.flat) ? {} : { manualOrder: next.manualOrder })
      }
    }
    void saveSettings(patch, async () => {
      await orca.plugin.request('group.ungroup', { groupId, inside, hidden: state().hidden.includes(groupKey(groupId)) })
      return undefined
    }).finally(() => ungrouping.delete(groupId))
  }

  /** Asks first when Orca would delete more than this group. */
  function ungroupOrAsk(node: GroupNode, groupId: string, x: number, y: number): void {
    const { groups, hidden, favorites } = state()
    const inside = groups.find(({ id }) => id === groupId)?.inside ?? []
    if (inside.length === 0) {
      ungroupRow(node, groupId, inside)
      return
    }
    const under = groups.filter(({ id }) => inside.includes(id))
    const dialog = buildUngroupConfirm({
      name: node.label,
      inside: under.map(({ name }) => name),
      // A project hidden in Orca itself stays hidden.
      shownAgain: under.filter(({ id, projects }) => hidden.includes(groupKey(id)) && projects.some((key) => !hidden.includes(key))).map(({ name }) => name),
      // A project that is also a favorite by itself stays there.
      unfavorited: under.filter(({ id, projects }) => favorites.includes(groupKey(id)) && projects.some((key) => !hidden.includes(key) && !favorites.includes(key))).map(({ name }) => name),
      onCancel: () => popover.close(),
      onConfirm: () => {
        popover.close()
        ungroupRow(node, groupId, inside)
      }
    })
    const popover = openRowMenu(node, x, y, dialog)
  }

  function hideProjectKey(key: string): void {
    const nodes = state().tree?.nodes ?? []
    saveSettings(({ hidden, favorites, groups }) => hideWithGroups(hidden, favorites, groups, nodes, key))
  }

  function unhideProjectKey(key: string): void {
    const from = hiddenGroupOf(state().hidden, state().groups, key)
    saveSettings(({ hidden, groups }) => unhideWithGroups(hidden, groups, key, from))
  }

  function showProjectSettings(anchor: HTMLElement): void {
    const box = anchor.getBoundingClientRect()
    const { display } = state()
    const bucket = (): 'folder' | 'flat' => manualOrderBucket(state().display.group)
    const menu = buildProjectsMenu({
      group: display.group,
      onGroup: (group) => setDisplay({ group }),
      folders: display.folders,
      onFolders: (folders) => setDisplay({ folders }),
      guides: display.guides,
      onGuides: (guides) => setDisplay({ guides }),
      sort: {
        sort: display.sort,
        dir: display.sortDir,
        canReset: () => state().manualOrder[bucket()].length > 0,
        onPick: (sort, sortDir) => setDisplay({ sort, sortDir }),
        onReset: () => saveSettings({ manualOrder: { ...state().manualOrder, [bucket()]: [] } })
      }
    })
    openRowMenu(null, box.right, box.bottom + 2, menu)
  }

  /** The display options window, under the gear; a choice applies and is saved at once, and the window stays open as Orca's does. */
  function showOptions(anchor: HTMLElement): void {
    const box = anchor.getBoundingClientRect()
    const { display } = state()
    const menu = buildOptionsMenu({
      detail: display.detail,
      density: display.density,
      onDensity: (density) => setDisplay({ density }),
      projectColor: display.projectColor,
      onProjectColor: (projectColor) => setDisplay({ projectColor }),
      time: display.time,
      onTime: (time) => setDisplay({ time }),
      wave: display.wave,
      onWave: (wave) => setDisplay({ wave }),
      cacheTimer: display.cacheTimer,
      onCacheTimer: (cacheTimer) => setDisplay({ cacheTimer }),
      tabs: display.tabs,
      onTabs: (tabs) => {
        setDisplay({ tabs })
        if (tabs === 'show') void loadTabs()
        else forgetTabs()
      },
      tabParts: display,
      onTabPart: setDisplay,
      onDetail: (detail) => {
        setDisplay({ detail })
        if (needsAgentText(detail)) loadTitles(true)
      }
    })
    openRowMenu(null, box.right, box.bottom + 2, menu)
  }

  /** The project a new tab starts on: the open workspace's, else the selected row's, else none. */
  function defaultProject(): WorkspaceNode | null {
    const { tree, selectedKey, currentWorkspaceId } = state()
    const nodes = tree?.nodes ?? []
    const selected = rowFor(selectedKey)?.node
    return projectOf(nodes, currentWorkspaceId) ?? (selected && selected.kind !== 'group' ? projectOf(nodes, selected.workspaceId) : null)
  }

  /**
   * Opens a menu for a row: marks the row as the menu's target and clears the mark on close, unless a newer menu has
   * taken over (so New tab, which closes one menu and opens the next, keeps the row marked). A menu with no row
   * (the `+` one) marks nothing. The row is also selected, unless `select` is false. Returns the popover.
   */
  function openRowMenu(node: RowNode | null, x: number, y: number, content: HTMLElement, onClose: () => void = () => {}, select = true, holdsText = false): Popover {
    const menuSeq = ++menuCount
    waiting?.abort()
    // A menu opened while the left button is held (right click, ContextMenu key) must not turn into a drag.
    cancelPress()
    if (node) setState({ ...(select ? { selectedKey: node.key } : {}), menuKey: node.key })
    const popover = openPopover(
      {
        x,
        y,
        holdsText,
        onClose: () => {
          onClose()
          if (menuSeq === menuCount) setState({ menuKey: null })
          treeEl.focus({ preventScroll: true })
        }
      },
      content
    )
    ;(content.querySelector<HTMLElement>('[data-autofocus]') ?? content).focus()
    return popover
  }

  /**
   * The menu to start a terminal or an agent, opened at a screen point. A row's menu has its workspace fixed; with
   * `withProject` (the `+` menu, `node` is then null) a field on top picks the project, whose main workspace is used.
   */
  function showWorkspaceMenu(node: WorkspaceNode | null, x: number, y: number, withProject = false): void {
    let target: WorkspaceNode | null = node ?? (withProject ? defaultProject() : null)
    /** Runs `action` on the target's workspace after closing the menu; nothing while no project is chosen. */
    const onTarget = (action: (workspaceId: string) => void): void => {
      if (!target) return
      popover.close()
      action(target.workspaceId)
    }
    let openAgent: string | null = null
    let disposeSetup: (() => void) | null = null
    // A later request replaces an earlier one still reading the saved choice.
    let setupRequest = 0

    const menu = buildMainMenu({
      ...(withProject ? { project: { onPress: (anchor: HTMLElement) => openProjects(anchor) } } : {}),
      agents: state().agents.map((agent) => ({ id: agent.id, label: agent.name, glyph: () => agentIcon(agent.id, agent.name) })),
      onOpen: () => onTarget((workspaceId) => void openWorkspace(workspaceId)),
      onTerminal: () => onTarget((workspaceId) => void run(() => orca.plugin.request('terminal.launch', { workspaceId }), 'Opening terminal…')),
      // The pending footer goes up before the read, which can wait out Orca's throttling, so a second click is not taken for a new launch.
      onLaunch: (agent) => onTarget((workspaceId) => void run(async () => {
        const last = await loadLast(agent)
        await startAgent(workspaceId, agent, { prompt: '', ...last }, last !== null)
      }, launchingText(agent))),
      onSetup: (agent, anchor) => void openSetup(agent, anchor),
      onHover: (agent) => {
        if (agent === undefined || agent !== openAgent) popover.closeFlyout()
      },
      hoverOpensSetup: () => !popover.flyoutCovers()
    })
    const popover = openRowMenu(node, x, y, menu.element, () => disposeSetup?.())
    const showTarget = (): void => menu.setProject(target ? { label: target.label, glyph: projectIcon(target.icon, target.color) } : null)
    if (withProject) showTarget()

    /** The project list beside the field; picking one retargets the menu. */
    function openProjects(anchor: HTMLElement): void {
      // An agent flyout still being prepared must not open over the list.
      setupRequest++
      openAgent = null
      menu.markOpen(null)
      const projects = projectsOf(state().tree?.nodes ?? [])
      const picker = buildProjectPicker({
        noun: 'projects',
        projects: projects.map((project) => ({ id: project.workspaceId, label: project.label, glyph: () => projectIcon(project.icon, project.color) })),
        current: target?.workspaceId ?? null,
        showBack: popover.flyoutCovers(),
        onBack: () => popover.closeFlyout(true),
        onPick: (id) => {
          target = projects.find((project) => project.workspaceId === id) ?? target
          showTarget()
          popover.closeFlyout(true)
        }
      })
      popover.flyout(anchor, picker, () => {})
    }

    async function openSetup(agent: string, anchor: HTMLElement): Promise<void> {
      if (openAgent === agent) return
      const request = ++setupRequest
      openAgent = agent
      menu.markOpen(agent)
      const last = await loadLast(agent)
      if (request !== setupRequest) return
      const launcher = buildLauncher({
        agentLabel: agentName(agent),
        initial: last ?? {},
        load: (refresh) => orca.plugin.request('models.get', { agent, refresh }),
        subscribe: (listener) => {
          const subscription = orca.plugin.on('models.updated', (catalog: ModelCatalog) => {
            if (catalog.agent === agent) listener(catalog)
          })
          return () => subscription.dispose()
        },
        onBack: () => popover.closeFlyout(true),
        showBack: popover.flyoutCovers(),
        onLaunch: (choice) => onTarget((workspaceId) => void launchAgent(workspaceId, agent, choice, last !== null))
      })
      const { dispose } = launcher
      // Opening one flyout closes the last; its callback must not undo the new one's state.
      popover.flyout(anchor, launcher.element, () => {
        dispose()
        if (disposeSetup === dispose) disposeSetup = null
        if (openAgent === agent) {
          openAgent = null
          menu.markOpen(null)
        }
      })
      disposeSetup = dispose
    }
  }

  function agentName(id: string): string {
    return state().agents.find((agent) => agent.id === id)?.name ?? agentLabel(id)
  }

  const launchingText = (agent: string): string => `Launching ${agentName(agent)}…`

  function launchAgent(workspaceId: string, agent: string, choice: LauncherChoice, remember: boolean): Promise<void> {
    return run(() => startAgent(workspaceId, agent, choice, remember), launchingText(agent))
  }

  /** `remember` is false when the stored choice could not be read: saving then could put defaults over it. */
  function startAgent(workspaceId: string, agent: string, choice: LauncherChoice, remember: boolean): Promise<unknown> {
    const remembered: LastChoice = { ...(choice.model ? { model: choice.model } : {}), ...(choice.effort ? { effort: choice.effort } : {}) }
    if (remember) orca.storage.set(lastKey(agent), remembered).catch(flash)
    return orca.plugin.request('agent.launch', { workspaceId, agent, ...choice }, { timeoutMs: AGENT_REQUEST_TIMEOUT_MS })
  }

  return { showMenu, showSeveralMenu, closeTabRow, showNewGroupForm, showAddMenu, showProjectSettings, showOptions }
}
