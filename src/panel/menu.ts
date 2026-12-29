// The right-click menu, drawn the way Orca draws its new-tab menu: a search field, a row of icon
// buttons, agent rows with a chevron segment, and a flyout for the chosen agent. A plugin cannot
// draw outside its frame, so both live inside the panel and are kept in view.
import { DEFAULT_BADGE_COLOR, PALETTE } from '../repo-mark'
import { el } from './dom'
import { agentFlyoutWidth, fitFlyoutWidth, FLYOUT_EDGE, flyoutCovers as coversMenu, flyoutLeft, flyoutTop } from './flyout'
import { icon, type IconName } from './icons'
import { TAB_COLORS } from '../tab-colors'
import type { WorkspaceDetails } from '../types'
import { setTip } from './tooltip'

export type AgentEntry = { id: string; label: string; glyph: () => Element }

export type Popover = {
  close: () => void
  /** A form whose typed text must not be lost: only the person closes it. */
  holdsText: boolean
  /**
   * Shows `content` beside the menu, level with `anchor`; at most one at a time. `fit` sizes it to its content
   * (a submenu) instead of the agent flyout's width; `focus: false` leaves the keyboard where it is (opened by hover).
   */
  flyout: (anchor: HTMLElement, content: HTMLElement, onClosed: () => void, options?: { fit?: boolean; focus?: boolean }) => void
  /** `restoreFocus` returns the keyboard to the agent row the flyout belonged to. */
  closeFlyout: (restoreFocus?: boolean) => void
  /** True when the panel is too narrow for a flyout of `width` (default: the agent flyout's) beside the menu, so it would be drawn over it. */
  flyoutCovers: (width?: number) => boolean
  /** The width a `fit` flyout with `content` would have. */
  measureFlyout: (content: HTMLElement) => number
  /** The open flyout's frame, if any. */
  flyoutElement: () => HTMLElement | null
  /** From now on the menu stands where it is now, not where it was opened: shorter content must not move it down. */
  keepTop: () => void
}

const EDGE = FLYOUT_EDGE
let current: Popover | null = null

export function closePopover(): void {
  current?.close()
}

/** For a change the person did not make in the panel: a form with typed text stays. */
export function closeTextlessPopover(): void {
  if (!isTextHeld()) current?.close()
}

/** True while a form with typed text is open: a question that comes with a late answer must not take its place. */
export function isTextHeld(): boolean {
  return current?.holdsText === true
}

/** Opens the menu at a point, kept inside the panel; one at a time. With `holdsText` it stays when the person leaves the panel or resizes it. */
export function openPopover(options: { x: number; y: number; onClose: () => void; holdsText?: boolean }, content: HTMLElement): Popover {
  closePopover()
  const frame = document.createElement('div')
  frame.className = 'popover'
  frame.appendChild(content)
  document.body.appendChild(frame)

  let { y } = options
  const place = (): void => {
    const { width, height } = frame.getBoundingClientRect()
    frame.style.left = `${Math.max(EDGE, Math.min(options.x, window.innerWidth - width - EDGE))}px`
    frame.style.top = `${Math.max(EDGE, Math.min(y, window.innerHeight - height - EDGE))}px`
  }
  place()
  const resize = new ResizeObserver(place)
  resize.observe(frame)

  let flyoutFrame: HTMLElement | null = null
  let flyoutAnchor: HTMLElement | null = null
  let flyoutClosed: (() => void) | null = null
  let observer: ResizeObserver | null = null

  const closeFlyout = (restoreFocus = false): void => {
    if (!flyoutFrame) return
    observer?.disconnect()
    flyoutFrame.remove()
    flyoutFrame = null
    const closed = flyoutClosed
    const anchor = flyoutAnchor
    flyoutClosed = null
    flyoutAnchor = null
    closed?.()
    if (restoreFocus) (anchor instanceof HTMLButtonElement ? anchor : anchor?.querySelector('button'))?.focus()
  }

  const flyoutCovers = (width = agentFlyoutWidth(window.innerWidth)): boolean =>
    coversMenu(frame.getBoundingClientRect(), width, window.innerWidth)

  const measureFlyout = (body: HTMLElement): number => {
    const probe = document.createElement('div')
    probe.className = 'popover submenu'
    probe.style.visibility = 'hidden'
    probe.appendChild(body)
    document.body.appendChild(probe)
    const { width } = probe.getBoundingClientRect()
    probe.remove()
    body.remove()
    return fitFlyoutWidth(width, window.innerWidth)
  }

  const flyout: Popover['flyout'] = (anchor, body, onClosed, options = {}) => {
    closeFlyout()
    const element = document.createElement('div')
    // A submenu is as wide as its content; the agent flyout and the project list have Orca's fixed width.
    element.className = options.fit ? 'popover submenu' : 'popover picker'
    if (!options.fit) element.style.width = `${agentFlyoutWidth(window.innerWidth)}px`
    element.appendChild(body)
    document.body.appendChild(element)
    flyoutFrame = element
    flyoutAnchor = anchor
    flyoutClosed = onClosed
    const placeFlyout = (): void => {
      const row = anchor.getBoundingClientRect()
      const { width, height } = element.getBoundingClientRect()
      element.style.left = `${flyoutLeft(frame.getBoundingClientRect(), width, window.innerWidth)}px`
      element.style.top = `${flyoutTop(row.top, height, window.innerHeight)}px`
    }
    placeFlyout()
    // Its height follows the model list as it loads and filters.
    observer = new ResizeObserver(placeFlyout)
    observer.observe(element)
    if (options.focus !== false) element.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true })
  }

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target
    if (!(target instanceof Node)) return
    if (flyoutFrame?.contains(target)) return
    if (frame.contains(target)) return
    close()
    if (target instanceof Element && target.closest('.row')) return
    // The browser moves the focus after this event, on `mousedown`: to what was pressed, or to nothing if that cannot take it.
    // shortcut: a tap sends `mousedown` later than the timer, wait for that event if the panel ever runs on a touch screen
    const focused = document.activeElement
    const refocus = (): void => {
      if (document.activeElement === document.body && focused instanceof HTMLElement) focused.focus({ preventScroll: true })
    }
    // The message under the tree can be selected by a drag, and a new focus would drop the selection: wait for the release.
    // A drag of already selected text ends the press with `pointercancel` instead.
    if (target instanceof Element && target.closest('.footer-text')) {
      const ended = new AbortController()
      const onEnd = (): void => {
        ended.abort()
        setTimeout(() => {
          if (getSelection()?.type !== 'Range') refocus()
        })
      }
      window.addEventListener('pointerup', onEnd, { signal: ended.signal })
      window.addEventListener('pointercancel', onEnd, { signal: ended.signal })
    } else setTimeout(refocus)
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    // During a composition Escape belongs to the input method.
    if (event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    const back = frame.querySelector<HTMLElement>('.menu-back')
    if (flyoutFrame) closeFlyout(true)
    else if (back) back.click()
    else close()
  }
  const close = (): void => {
    if (current !== popover) return
    current = null
    closeFlyout()
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('blur', close)
    window.removeEventListener('resize', onResize)
    resize.disconnect()
    frame.remove()
    options.onClose()
  }
  const onResize = options.holdsText ? place : close
  const popover: Popover = {
    close,
    holdsText: options.holdsText ?? false,
    flyout,
    closeFlyout: (restoreFocus) => closeFlyout(restoreFocus),
    flyoutCovers,
    measureFlyout,
    flyoutElement: () => flyoutFrame,
    keepTop: () => {
      y = frame.getBoundingClientRect().top
    }
  }
  current = popover
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('keydown', onKeyDown, true)
  if (!options.holdsText) window.addEventListener('blur', close)
  window.addEventListener('resize', onResize)
  return popover
}

/** `onNewWorkspace` is absent for a linked worktree, whose menu has New tab only. */
export type RowMenuOptions = {
  onNewTab: () => void
  onNewWorkspace?: () => void
  /** Present for an openable workspace on this Mac: adds `Sleep` below a separator, plain or, with a list, as a submenu; without `onPick` it is off. */
  sleep?: { onPick?: () => void } | readonly SubmenuEntry[]
  /** Present for an openable workspace: adds `Mark Read` (when unread) or `Mark Unread` below a separator. */
  markRead?: { unread: boolean; onToggle: () => void }
  /** Present for an ungrouped project row in `Group by: None`: adds `New group from project` below a separator. */
  onNewGroup?: () => void
  /** Present for a grouped project row in `Group by: None`: adds `Remove from group` below a separator. */
  onRemoveFromGroup?: () => void
  /** Present for a project row in `Group by: None` when target groups exist: adds the `Move to group` submenu with them below a separator. */
  moveToGroup?: readonly SubmenuEntry[]
  /** Present for a project or worktree row, except a project inside a favorited group: adds `Add to Favorites` / `Remove from Favorites` below a separator. */
  favorite?: { active: boolean; onToggle: () => void }
  /** Present for a project row on this Mac: adds `Edit Project…` before the favorite and group items. */
  onEditProject?: () => void
  /** Present for a project row: adds `Hide` (outside Hidden) or `Unhide` (inside Hidden) below a separator. */
  hidden?: { active: boolean; onToggle: () => void }
  /** Present when Orca answered whether the workspace is muted: adds `Mute Notifications` or `Unmute Notifications` after the read mark. */
  mute?: { active: boolean; onToggle: () => void }
  /** Present for a workspace with a detail the form can offer (a linked worktree always has its name): adds `Edit Details…` below a separator. */
  onEdit?: () => void
  /** Present when Orca answered whether the workspace is pinned there: adds `Pin` or `Unpin` after `Edit Details…`. */
  pin?: { active: boolean; onToggle: () => void }
  /** Present when Orca answered with its board: adds the `Move to Status` submenu with the board's statuses after `Pin`. */
  moveToStatus?: readonly SubmenuEntry[]
  /** Present when a window other than the main one holds the workspace: adds `Show Window` below a separator. */
  onShowWindow?: () => void
  /** Present when Orca lets the workspace have a window of its own: adds `Open in New Window` after `Show Window`. */
  onOpenInNewWindow?: () => void
  /** Present when Orca named windows to move to: adds the `Move to Window` submenu with them after `Open in New Window`. */
  moveToWindow?: readonly SubmenuEntry[]
  /** Present for an openable workspace on this Mac when Orca has applications for it: adds the `Open in` submenu with them after `Move to Window`. */
  openIn?: readonly SubmenuEntry[]
  /** Present for a workspace on this Mac: adds `Open in Finder` below a separator. */
  onReveal?: () => void
  /** Present for a workspace whose folder is known: adds `Copy Path` after `Open in Finder`. */
  onCopyPath?: () => void
  /** Present for an openable workspace: adds `Copy Name` after `Copy Path`. */
  onCopyName?: () => void
  /** Present when Orca could not name the workspace by itself: adds `Copy Auto-Name Error` after `Copy Name`. */
  onCopyRenameError?: () => void
  /** Present for a git worktree or a main checkout on this Mac, with the entries about its parent only when Orca answered with its links: adds the `Parent & Children` submenu below a separator. */
  parentAndChildren?: readonly SubmenuEntry[]
  /** Present for a linked worktree or non-root folder workspace: adds a red `Delete` item below a separator. */
  onDelete?: () => void
  /** Present for a project row on this Mac: adds a red `Remove Project from Orca` item below a separator. */
  onRemoveProject?: () => void
  /** The item texts; the `+` button's menu says "Create new …". */
  labels?: { tab: string; workspace: string }
  /** A project row: the items of its workspace stand behind `Main Workspace`. */
  isProject?: boolean
}

/** The menu of a project or worktree row: plain items, laid out like Orca's popup menu. */
export function buildRowMenu(options: RowMenuOptions): HTMLElement {
  const { onEditProject, onNewTab, onNewWorkspace, onNewGroup, onRemoveFromGroup, moveToGroup, favorite, hidden, sleep, markRead, mute, onEdit, pin, moveToStatus, onShowWindow, onOpenInNewWindow, moveToWindow, openIn, onReveal, onCopyPath, onCopyName, onCopyRenameError, parentAndChildren, onDelete, onRemoveProject, isProject } = options
  const labels = options.labels ?? { tab: 'New tab', workspace: 'New workspace' }
  const top: PlainEntry[] = [['add', labels.tab, onNewTab]]
  if (onNewWorkspace) top.push(['branch', labels.workspace, onNewWorkspace])
  const place: PlainEntry[] = []
  if (onEditProject) place.push(['edit', 'Edit Project…', onEditProject])
  if (favorite) place.push(['star', favorite.active ? 'Remove from Favorites' : 'Add to Favorites', favorite.onToggle])
  if (hidden) place.push([hidden.active ? 'eye' : 'eye-off', hidden.active ? 'Unhide' : 'Hide', hidden.onToggle])
  if (onNewGroup) place.push(['folderPlus', 'New group from project', onNewGroup])
  if (onRemoveFromGroup) place.push(['folderOutput', 'Remove from group', onRemoveFromGroup])
  if (moveToGroup) place.push(['folderInput', 'Move to group', moveToGroup])
  const attention: PlainEntry[] = []
  if (sleep) attention.push(['sleep', 'Sleep', 'length' in sleep ? sleep : (sleep.onPick ?? null)])
  if (markRead) attention.push([markRead.unread ? 'bellOff' : 'bell', markRead.unread ? 'Mark Read' : 'Mark Unread', markRead.onToggle])
  if (mute) attention.push([mute.active ? 'unmute' : 'mute', mute.active ? 'Unmute Notifications' : 'Mute Notifications', mute.onToggle])
  const details: PlainEntry[] = []
  if (onEdit) details.push(['edit', 'Edit Details…', onEdit])
  if (pin) details.push([pin.active ? 'unpin' : 'pin', pin.active ? 'Unpin' : 'Pin', pin.onToggle])
  if (moveToStatus) details.push(['board', 'Move to Status', moveToStatus])
  const elsewhere: PlainEntry[] = []
  if (onShowWindow) elsewhere.push(['showWindow', 'Show Window', onShowWindow])
  if (onOpenInNewWindow) elsewhere.push(['open', 'Open in New Window', onOpenInNewWindow])
  if (moveToWindow) elsewhere.push(['appWindow', 'Move to Window', moveToWindow])
  if (openIn) elsewhere.push(['folderOpen', 'Open in', openIn])
  const folder: PlainEntry[] = []
  if (onReveal) folder.push(['open', 'Open in Finder', onReveal])
  if (onCopyPath) folder.push(['copy', 'Copy Path', onCopyPath])
  if (onCopyName) folder.push(['copy', 'Copy Name', onCopyName])
  if (onCopyRenameError) folder.push(['copy', 'Copy Auto-Name Error', onCopyRenameError])
  const family: PlainEntry[] = []
  if (parentAndChildren) family.push(['fork', 'Parent & Children', parentAndChildren])
  const danger: PlainEntry[] = []
  if (onDelete) danger.push(['trash', 'Delete', onDelete, true])
  if (onRemoveProject) danger.push(['trash', 'Remove Project from Orca', onRemoveProject, true])
  const workspace = [attention, details, elsewhere, folder, family]
  if (!isProject || workspace.every((group) => group.length === 0)) return buildPlainMenu(top, place, ...workspace, danger)

  // In place of the menu, not beside it: these items have submenus of their own, and there is one flyout.
  const inner = buildPlainMenu(...workspace)
  const enter = (): void => {
    current?.closeFlyout()
    // Or the second click of a double-click would fall on the tree under a shorter list.
    inner.style.minHeight = `${menu.offsetHeight}px`
    menu.replaceWith(inner)
    inner.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }
  const menu = buildPlainMenu(top, place, [['home', 'Main Workspace', enter]], danger)
  const item = [...menu.querySelectorAll<HTMLElement>('.menu-item')].find((each) => each.textContent === 'Main Workspace')!
  item.append(icon('chevron'))
  const leave = (): void => {
    current?.closeFlyout()
    // Or the second click of a double-click on `Back` would fall on the tree.
    current?.keepTop()
    inner.replaceWith(menu)
    item.focus()
  }
  item.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight') return
    event.preventDefault()
    enter()
  })
  const { back, separator } = backRow(leave)
  back.classList.add('menu-back')
  inner.prepend(back, separator)
  // The second click of a double-click on `Main Workspace` or `Back` must not pick the item that came under the pointer.
  for (const list of [menu, inner]) list.addEventListener('click', (event) => event.detail > 1 && event.stopPropagation(), true)
  inner.addEventListener('keydown', (event) => {
    // Enter still held after it opened this list must not pick `Sleep`.
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
    // Prevented: Left has just closed a submenu.
    if (event.key === 'ArrowLeft' && !event.defaultPrevented) leave()
  })
  return menu
}

/** The `Back` row on top of a list that stands where its menu was, with the line under it. */
function backRow(onBack: () => void): { back: HTMLElement; separator: HTMLElement } {
  const back = el('button', 'menu-item')
  back.type = 'button'
  back.tabIndex = -1
  back.setAttribute('aria-label', 'Back to menu')
  back.append(icon('back'), el('span', 'launch-label', 'Back'))
  back.addEventListener('click', onBack)
  const separator = el('div', 'menu-separator')
  separator.setAttribute('role', 'separator')
  return { back, separator }
}

export type SeveralMenuOptions = {
  /** Present when a selected workspace is on this Mac: how many `Sleep` would close; without `onPick` it is off. */
  sleep?: { count: number; onPick?: () => void }
  /** Present when Orca answered with its board: the `Move Statuses To` submenu with the board's statuses. */
  moveStatuses?: readonly SubmenuEntry[]
  /** Present when Orca lets a selected workspace have a window: how many go to one new window together. */
  openInNewWindow?: { count: number; onPick: () => void }
  /** In place of `openInNewWindow` when the same window, not the main one, holds all: `Show Window` and `Move to Main Window`. */
  sharedWindow?: { onShow: () => void; onLeave: () => void }
  /** Present when a selected workspace has a parent. */
  onRemoveFromParent?: () => void
}

const workspaceCount = (count: number): string => `${count} ${count === 1 ? 'Workspace' : 'Workspaces'}`

/** The menu of several selected workspaces, in the order of a row's own menu and with Orca's words. */
export function buildSeveralMenu({ sleep, moveStatuses, openInNewWindow, sharedWindow, onRemoveFromParent }: SeveralMenuOptions): HTMLElement {
  const windows: PlainEntry[] = []
  if (sharedWindow) windows.push(['showWindow', 'Show Window', sharedWindow.onShow], ['appWindow', 'Move to Main Window', sharedWindow.onLeave])
  else if (openInNewWindow) windows.push(['open', `Open ${workspaceCount(openInNewWindow.count)} in New Window`, openInNewWindow.onPick])
  return buildPlainMenu(
    sleep ? [['sleep', `Sleep ${workspaceCount(sleep.count)}`, sleep.onPick ?? null]] : [],
    moveStatuses ? [['board', 'Move Statuses To', moveStatuses]] : [],
    windows,
    onRemoveFromParent ? [['fork', 'Remove from Parent', onRemoveFromParent]] : []
  )
}

/** The keys of a plain menu: Up and Down move between `items` and stop at the ends, Left calls `onLeft` if given, Tab closes. */
function handleMenuKeys(menu: HTMLElement, items: readonly HTMLElement[], onLeft?: () => void): void {
  menu.addEventListener('keydown', (event) => {
    const at = items.findIndex((item) => item === document.activeElement)
    const go = (target: HTMLElement | undefined): void => {
      target?.focus()
      event.preventDefault()
    }
    switch (event.key) {
      case 'ArrowDown':
        return go(items[Math.min(items.length - 1, at + 1)])
      case 'ArrowUp':
        return go(items[Math.max(0, at - 1)])
      case 'ArrowLeft':
        if (!onLeft) return
        event.preventDefault()
        onLeft()
        return
      case 'Tab':
        closePopover()
        return
    }
  })
}

export type GroupMenuOptions = {
  onRename: () => void
  color: ColorOptions
  onUngroup: () => void
  favorite?: { active: boolean; onToggle: () => void }
  hidden: { active: boolean; onToggle: () => void }
}

/** The menu of a project group row: no New tab or New workspace; it ends as a tab's menu does, with Rename and the colours. */
export function buildGroupMenu({ favorite, hidden, onUngroup, onRename, color }: GroupMenuOptions): HTMLElement {
  const place: PlainEntry[] = []
  if (favorite) place.push(['star', favorite.active ? 'Remove from Favorites' : 'Add to Favorites', favorite.onToggle])
  place.push([hidden.active ? 'eye' : 'eye-off', hidden.active ? 'Unhide' : 'Hide', hidden.onToggle])
  const menu = buildPlainMenu(place, [['folderX', 'Ungroup all projects', onUngroup]], [['edit', 'Rename', onRename]])
  addColorRow(menu, 'Group Color', color)
  return menu
}

export type TabMenuOptions = {
  onOpen: () => void
  /** Present for a tab with a finished agent. */
  markRead?: { unread: boolean; onToggle: () => void }
  pin?: { active: boolean; onToggle: () => void }
  onCopyId: () => void
  onCopySessionId?: () => void
  /** Present for a tab of one file. */
  onCopyPath?: () => void
  onCopyRelativePath?: () => void
  onReveal?: () => void
  onRename?: () => void
  onClose?: () => void
  color?: ColorOptions
}

type ColorOptions = { selected: string | null; onPick: (color: string | null) => void }

/** The menu of a tab row: only the actions Orca can do to that tab. Grouped and ordered as the menu of Orca's own tab. */
export function buildTabMenu({ onOpen, markRead, pin, onCopyId, onCopySessionId, onCopyPath, onCopyRelativePath, onReveal, onRename, onClose, color }: TabMenuOptions): HTMLElement {
  const tab: PlainEntry[] = [['open', 'Open', onOpen]]
  if (markRead) tab.push([markRead.unread ? 'bellOff' : 'bell', markRead.unread ? 'Mark Read' : 'Mark Unread', markRead.onToggle])
  if (pin) tab.push([pin.active ? 'unpin' : 'pin', pin.active ? 'Unpin' : 'Pin', pin.onToggle])
  const copy: PlainEntry[] = [['copy', 'Copy Tab ID', onCopyId]]
  if (onCopySessionId) copy.push(['copy', 'Copy Session ID', onCopySessionId])
  const paths: PlainEntry[] = []
  if (onCopyPath) paths.push(['copy', 'Copy Path', onCopyPath])
  if (onCopyRelativePath) paths.push(['copy', 'Copy Relative Path', onCopyRelativePath])
  const menu = buildPlainMenu(
    tab,
    copy,
    onClose ? [['close', 'Close', onClose]] : [],
    paths,
    onReveal ? [['open', 'Reveal in Finder', onReveal]] : [],
    onRename ? [['edit', 'Rename', onRename]] : []
  )
  if (color) addColorRow(menu, 'Tab Color', color)
  return menu
}

/** Orca's `Tab Color` row at the end of a menu, of a tab or of a group. A click applies the colour; Left and Right move along it, Up returns to the items. */
function addColorRow(menu: HTMLElement, title: string, { selected, onPick }: ColorOptions): void {
  const lastItem = menu.lastElementChild as HTMLElement
  const caption = el('div', 'color-row-title')
  caption.id = 'color-row-title'
  caption.textContent = title
  const row = el('div', 'swatches color-row')
  row.setAttribute('role', 'group')
  row.setAttribute('aria-labelledby', caption.id)
  const swatches = colorSwatches('menuitemradio').map(({ swatch, value }) => {
    swatch.tabIndex = -1
    swatch.setAttribute('aria-checked', String(value === selected))
    swatch.addEventListener('click', () => onPick(value))
    return swatch
  })
  const go = (event: KeyboardEvent, target: HTMLElement | undefined): void => {
    // The menu's own keys do not know the swatches.
    event.stopPropagation()
    event.preventDefault()
    target?.focus()
  }
  lastItem.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') go(event, swatches.find((swatch) => swatch.getAttribute('aria-checked') === 'true') ?? swatches[0])
  })
  row.addEventListener('keydown', (event) => {
    const at = swatches.findIndex((swatch) => swatch === document.activeElement)
    if (event.key === 'ArrowLeft') go(event, swatches[at - 1])
    else if (event.key === 'ArrowRight') go(event, swatches[at + 1])
    else if (event.key === 'ArrowUp') go(event, lastItem)
    else if (event.key === 'ArrowDown') go(event, undefined)
  })
  row.append(...swatches)
  menu.append(caption, row)
}

/** A round button for each of `TAB_COLORS`, `None` first. */
function colorSwatches(role: 'menuitemradio' | 'radio', colors = TAB_COLORS): { swatch: HTMLButtonElement; value: string | null }[] {
  return colors.map(({ value, name }) => {
    const automatic = value === DEFAULT_BADGE_COLOR
    const swatch = el('button', automatic ? 'swatch automatic' : value ? 'swatch' : 'swatch none')
    swatch.type = 'button'
    swatch.setAttribute('role', role)
    swatch.setAttribute('aria-label', name)
    if (value && !automatic) swatch.style.backgroundColor = value
    return { swatch, value }
  })
}

/** Names of `PALETTE`. Its first, the default, is no gray: Orca draws letters and lucide icons with it in a colour no other project has chosen. */
const PROJECT_COLOR_NAMES = ['Automatic', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Purple', 'Pink']
const PROJECT_COLORS = PALETTE.map((value, i) => ({ value, name: PROJECT_COLOR_NAMES[i]! }))

/** An item's icon, text and what it does: an action, the submenu it opens, or null for an item that is off; true at the end makes it red. */
type PlainEntry = readonly [IconName, string, (() => void) | readonly SubmenuEntry[] | null, boolean?]

/** A menu of plain items and submenus, with a separator between groups; an empty group is skipped. */
export function buildPlainMenu(...groups: (readonly PlainEntry[])[]): HTMLElement {
  const menu = el('div', 'menu')
  menu.setAttribute('role', 'menu')
  const submenus: Submenu[] = []
  const makeItem = ([name, text, action, destructive]: PlainEntry): HTMLButtonElement => {
    const item = el('button', destructive ? 'menu-item destructive' : 'menu-item')
    item.type = 'button'
    item.setAttribute('role', 'menuitem')
    const label = el('span', 'launch-label')
    label.textContent = text
    item.append(icon(name), label)
    if (action === null) item.disabled = true
    else if (typeof action === 'function') item.addEventListener('click', action)
    else submenus.push({ item, entries: action })
    return item
  }
  const items: HTMLButtonElement[] = []
  for (const group of groups) {
    if (group.length === 0) continue
    if (menu.childElementCount > 0) {
      const separator = el('div', 'menu-separator')
      separator.setAttribute('role', 'separator')
      menu.append(separator)
    }
    const made = group.map(makeItem)
    menu.append(...made)
    // A disabled button takes no focus, so the keys pass over it.
    items.push(...made.filter((item) => !item.disabled))
  }
  // A press on an item that is off falls on the menu itself and would take the focus out of it, and the keys with it.
  menu.addEventListener('mousedown', (event) => {
    if (event.target === menu) event.preventDefault()
  })
  // With every item off the menu itself takes the focus, or the keys would go on to act on the tree under it.
  if (items.length === 0) menu.tabIndex = -1
  else items[0].dataset.autofocus = ''
  handleMenuKeys(menu, items)
  if (submenus.length > 0) addSubmenus(items, submenus)
  return menu
}

/** `checked` is present for a choice of a list: true for the one in force. `onPick` gets the menu's item, the anchor for a flyout that takes the submenu's place. */
export type SubmenuEntry = 'separator' | { label: string; onPick: (item: HTMLElement) => void; checked?: boolean; disabled?: boolean }

type Submenu = { item: HTMLElement; entries: readonly SubmenuEntry[] }

/** How long a submenu stays open after the pointer enters another item of its menu. */
const SUBMENU_GRACE_MS = 250

/** Opens and closes the submenus of a menu with these `items`, by hover, click and keys; how is in `docs/submenus.md`. */
function addSubmenus(items: readonly HTMLElement[], submenus: readonly Submenu[]): void {
  let closeTimer = 0
  let open: Submenu | null = null

  const show = (submenu: Submenu, byHover: boolean, focus = !byHover): void => {
    window.clearTimeout(closeTimer)
    closeTimer = 0
    const popover = current
    if (!popover) return
    if (open === submenu) {
      // Already open: a click, Enter or Right moves the keyboard into it.
      if (focus) popover.flyoutElement()?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
      return
    }
    // A list picked from a submenu stands in its place: the pointer passing over the menu must not take it away.
    if (byHover && !open && popover.flyoutElement()) return
    const { item } = submenu
    const build = (showBack: boolean): HTMLElement => buildSubmenu(submenu, showBack, () => popover.closeFlyout(true))
    const plain = build(false)
    const covers = popover.flyoutCovers(popover.measureFlyout(plain))
    // Over the menu it would hide the item under the pointer, so only a click or a key opens it then.
    if (byHover && covers) return
    item.classList.add('open')
    item.setAttribute('aria-expanded', 'true')
    popover.flyout(
      item,
      covers ? build(true) : plain,
      () => {
        open = null
        item.classList.remove('open')
        item.setAttribute('aria-expanded', 'false')
      },
      { fit: true, focus }
    )
    // After the line above, which closes the submenu that was open.
    open = submenu
  }

  /** Closes the open submenu unless the pointer is over it or its item; over another submenu's item it opens that one. */
  const settle = (): void => {
    closeTimer = 0
    const frame = current?.flyoutElement()
    if (!open || !frame || frame.matches(':hover')) return
    const under = submenus.find(({ item }) => item.matches(':hover'))
    if (under === open) return
    const hadFocus = frame.contains(document.activeElement)
    current?.closeFlyout(hadFocus)
    if (under) show(under, true, hadFocus)
  }

  const settleSoon = (): void => {
    window.clearTimeout(closeTimer)
    // A short grace, so a diagonal path from the item to the submenu across the next item keeps it open.
    closeTimer = window.setTimeout(settle, SUBMENU_GRACE_MS)
  }

  for (const submenu of submenus) {
    const { item } = submenu
    item.setAttribute('aria-haspopup', 'menu')
    item.append(icon('chevron'))
    item.addEventListener('click', () => show(submenu, false))
    item.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight') return
      event.preventDefault()
      show(submenu, false)
    })
    // Moving, not entering: rows sliding under a resting pointer must not open the submenu.
    item.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return
      if (!open || open === submenu) show(submenu, true)
      else if (closeTimer === 0) settleSoon()
    })
  }
  for (const item of items) {
    item.addEventListener('pointerenter', settleSoon)
    // The focus is still in the menu, on any item, when the submenu was opened by hover or has nothing to pick.
    item.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' || !open) return
      event.preventDefault()
      current?.closeFlyout(true)
    })
  }
}

/** The content of a submenu. `showBack`: it covers its menu, so a mouse needs a visible way back to it: a `Back` row on top. */
function buildSubmenu({ item: anchor, entries }: Submenu, showBack: boolean, onBack: () => void): HTMLElement {
  const menu = el('div', 'menu')
  menu.setAttribute('role', 'menu')
  const addSeparator = (): void => {
    const separator = el('div', 'menu-separator')
    separator.setAttribute('role', 'separator')
    menu.append(separator)
  }
  if (showBack) {
    const { back, separator } = backRow(onBack)
    menu.append(back, separator)
  }
  const items: HTMLElement[] = []
  for (const entry of entries) {
    if (entry === 'separator') {
      addSeparator()
      continue
    }
    const { label, onPick, checked, disabled = false } = entry
    const item = el('button', 'menu-item')
    item.type = 'button'
    item.setAttribute('role', checked === undefined ? 'menuitem' : 'menuitemradio')
    if (checked !== undefined) {
      item.setAttribute('aria-checked', String(checked))
      item.append(el('span', checked ? 'sort-radio on' : 'sort-radio'))
    }
    item.append(el('span', 'launch-label', label))
    item.disabled = disabled
    item.addEventListener('click', () => onPick(anchor))
    menu.append(item)
    // A disabled button takes no focus, so the keys pass over it.
    if (!disabled) items.push(item)
  }
  if (items.length > 0) items[0].dataset.autofocus = ''
  // A press on a disabled item or a separator would take the focus out of the submenu, and the keys with it.
  menu.addEventListener('mousedown', (event) => event.preventDefault())
  // Enter still held after it opened the submenu must not pick the entry that got the focus.
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
  })
  handleMenuKeys(menu, items, onBack)
  return menu
}

export { PROJECT_COLORS }

export type EditFormOptions = {
  name: string
  title: string
  submitLabel?: string
  /** The `New group` form: adds a `Color` swatch row with this colour selected (null: `None`), and Tab moves focus instead of closing. */
  color?: string | null
  /** The swatches of that row, when not Orca's tab colours. */
  palette?: typeof TAB_COLORS
  /** Adds `Cancel` before the save button, as in Orca's dialogs. */
  cancel?: true
  /** Called with the trimmed name when it is not blank, and the selected colour in `New group`. */
  onSave: (name: string, color: string | null) => void
}

/** The `Color` row of a group form: Orca's tab colours as round swatches, one selected (a radio group). */
function buildSwatchRow(selected: string | null, palette = TAB_COLORS): { field: HTMLElement; row: HTMLElement; value: () => string | null } {
  const field = el('div', 'edit-label')
  const caption = el('span', '')
  caption.id = 'group-color-label'
  caption.textContent = 'Color'
  const row = el('div', 'swatches color-row')
  row.setAttribute('role', 'radiogroup')
  row.setAttribute('aria-labelledby', caption.id)
  const colors = colorSwatches('radio', palette)
  const swatches = colors.map(({ swatch }) => swatch)
  // -1: a colour outside the row, so nothing is checked and Save leaves it alone.
  let at = colors.findIndex(({ value }) => value === selected)
  const select = (index: number): void => {
    at = index
    swatches.forEach((swatch, i) => {
      swatch.setAttribute('aria-checked', String(i === at))
      // Roving tab stop: Tab enters the row once, on the selected swatch.
      swatch.tabIndex = i === Math.max(0, at) ? 0 : -1
    })
  }
  swatches.forEach((swatch, i) => swatch.addEventListener('click', () => select(i)))
  row.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    select((event.key === 'ArrowRight' ? at + 1 : Math.max(0, at) + swatches.length - 1) % swatches.length)
    swatches[at].focus()
  })
  select(at)
  row.append(...swatches)
  field.append(caption, row)
  return { field, row, value: () => colors[at]?.value ?? null }
}

/**
 * Name form (`Rename` of a tab or a group, and with `color` the `New group` form). Enter saves, Escape cancels;
 * Tab cancels the one-field form and moves between name, swatch row and Save in `New group`.
 */
export function buildEditForm(options: EditFormOptions): HTMLElement {
  const form = el('form', 'edit-form')
  const title = el('div', 'options-title')
  title.textContent = options.title
  const save = saveButton(options.submitLabel ?? 'Save')
  const input = nameInput(options.name, save)
  const swatches = options.color === undefined ? null : buildSwatchRow(options.color, options.palette)
  let cancel: HTMLButtonElement | null = null
  let actions: HTMLElement = save
  if (options.cancel) {
    cancel = el('button', 'btn ghost', 'Cancel')
    cancel.type = 'button'
    cancel.addEventListener('click', () => closePopover())
    actions = el('div', 'confirm-actions')
    actions.append(cancel, save)
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const name = input.value.trim()
    if (name !== '') options.onSave(name, swatches?.value() ?? null)
  })
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') {
      // A swatch is a button, so Enter on it would only select; in the form Enter saves.
      if (event.key === 'Enter' && swatches?.row.contains(event.target as Node)) {
        event.preventDefault()
        form.requestSubmit()
      }
      return
    }
    if (!swatches) {
      closePopover()
      return
    }
    moveFocus(event, [input, swatches.row.querySelector<HTMLElement>('[tabindex="0"]'), cancel, save])
  })
  form.append(title, formField('Name', input), ...(swatches ? [swatches.field] : []), actions)
  return form
}

function formField(text: string, control: HTMLElement): HTMLElement {
  const label = el('label', 'edit-label', text)
  label.append(control)
  return label
}

function textInput(value: string): HTMLInputElement {
  const input = el('input', 'edit-input')
  input.type = 'text'
  input.value = value
  return input
}

/** The name field of a form, focused when it opens; a blank name turns `save` off. */
function nameInput(name: string, save: HTMLButtonElement): HTMLInputElement {
  const input = textInput(name)
  input.maxLength = 200
  input.dataset.autofocus = ''
  const sync = (): void => {
    save.disabled = input.value.trim() === ''
  }
  input.addEventListener('input', sync)
  sync()
  // Select the old name so typing replaces it.
  queueMicrotask(() => input.select())
  return input
}

function saveButton(text: string): HTMLButtonElement {
  const save = el('button', 'btn primary edit-save', text)
  save.type = 'submit'
  return save
}

/** Where a form that stays open says why it was not saved. */
function problemLine(): { problem: HTMLElement; showProblem: (text: string) => void } {
  const problem = el('div', 'confirm-text confirm-failure edit-problem')
  problem.setAttribute('role', 'alert')
  const showProblem = (text: string): void => {
    problem.textContent = text
    // In a low panel the form scrolls.
    problem.scrollIntoView({ block: 'nearest' })
  }
  return { problem, showProblem }
}

/** Tab in a form: goes to the next of its `stops`, and from the last to the first. */
function moveFocus(event: KeyboardEvent, stops: readonly (HTMLElement | null)[]): void {
  event.preventDefault()
  const open = stops.filter((stop): stop is HTMLElement => stop !== null && !(stop instanceof HTMLButtonElement && stop.disabled))
  const from = open.findIndex((stop) => stop.contains(document.activeElement))
  const next = open[(from + (event.shiftKey ? open.length - 1 : 1) + open.length) % open.length]
  next.focus()
  // As the browser's own Tab does.
  if (next instanceof HTMLInputElement) next.select()
}

/** The fields of `Edit Details…`; one that is not known is absent or undefined. */
export type DetailsValues = WorkspaceDetails & { name?: string }

export type DetailsFormOptions = {
  /** The present values: only their fields are offered. */
  values: DetailsValues
  /** Called with the changed fields, maybe none. Closes the form when they are saved, else answers why not and what was saved before that. */
  onSave: (changes: DetailsValues) => Promise<{ reason: string; saved: DetailsValues } | null>
}

/** The form of `Edit Details…`. Enter saves, but adds a line in the comment; Tab moves along the fields and Save, Escape cancels. */
export function buildDetailsForm({ values, onSave }: DetailsFormOptions): HTMLElement {
  const form = el('form', 'edit-form details-form')
  const save = saveButton('Save')
  const name = values.name === undefined ? null : nameInput(values.name, save)
  const comment = values.comment === undefined ? null : el('textarea', 'edit-input edit-comment')
  if (comment) {
    comment.rows = 3
    comment.value = values.comment ?? ''
  }
  const link = (key: 'issue' | 'pullRequest', text: string) => (values[key] === undefined ? [] : [{ key, text, input: textInput(String(values[key] ?? '')) }])
  const links = [...link('issue', 'GitHub issue'), ...link('pullRequest', 'GitHub pull request')]
  const controls = [name, comment, ...links.map(({ input }) => input)].filter((control) => control !== null)
  controls[0].dataset.autofocus = ''
  const { problem, showProblem } = problemLine()

  // The fields change some texts: a name loses its outer spaces, a comment gets one sort of line ends.
  let present: DetailsValues = { ...values, name: name?.value.trim(), comment: comment?.value }
  let saving = false
  const submit = async (): Promise<void> => {
    if (saving) return
    problem.textContent = ''
    const changes: DetailsValues = {}
    const newName = name?.value.trim()
    if (newName === '') return
    if (newName !== present.name) changes.name = newName
    if (comment?.value !== present.comment) changes.comment = comment?.value
    for (const { key, text, input } of links) {
      const typed = input.value.trim()
      const number = typed === '' ? null : Number(typed)
      if (number !== null && !(/^\d+$/.test(typed) && number > 0 && Number.isSafeInteger(number))) {
        input.focus()
        showProblem(`${text} must be a positive whole number.`)
        return
      }
      if (number !== present[key]) changes[key] = number
    }
    const lock = (on: boolean): void => {
      saving = on
      for (const control of controls) control.readOnly = on
    }
    lock(true)
    const failure = await onSave(changes)
    lock(false)
    if (!failure) return
    // A failed change may still have reached Orca, so its present value is unknown and the next Save sends the field again.
    const unknown = Object.fromEntries(Object.keys(changes).map((key) => [key, undefined]))
    present = { ...present, ...unknown, ...failure.saved }
    showProblem(failure.reason)
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void submit()
  })
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') moveFocus(event, [...controls, save])
  })
  form.append(el('div', 'options-title', 'Edit details'))
  if (name) form.append(formField('Name', name))
  if (comment) form.append(formField('Comment', comment))
  form.append(...links.map(({ text, input }) => formField(text, input)), problem, save)
  return form
}

/** The form of `New Child Worktree…`. `onCreate` gets the trimmed name once, however often Enter is pressed, and closes the form or answers why it failed. Tab moves between the name and Create, Escape cancels. */
export function buildChildForm(onCreate: (name: string) => Promise<string | null>): HTMLElement {
  const form = el('form', 'edit-form details-form')
  const create = saveButton('Create')
  const input = nameInput('', create)
  const { problem, showProblem } = problemLine()
  const submit = async (): Promise<void> => {
    const name = input.value.trim()
    if (name === '' || input.readOnly) return
    problem.textContent = ''
    input.readOnly = true
    create.textContent = 'Creating…'
    const reason = await onCreate(name)
    input.readOnly = false
    create.textContent = 'Create'
    if (reason !== null) showProblem(reason)
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void submit()
  })
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') moveFocus(event, [input, create])
  })
  form.append(el('div', 'options-title', 'New child worktree'), formField('Name', input), problem, create)
  return form
}

/**
 * `failure` turns the popover into Orca's failed-delete prompt: the error text and a Force Delete button. `hasCheckouts`: Git checkouts
 * of its own go from disk with the workspace. `hasDescendants`: others are under it, and stay. Both are `unknown` when Orca did not tell.
 * `git`: it is a git worktree, so a checkout itself.
 */
export type DeleteConfirmOptions = { name: string; failure?: string; git?: true; hasCheckouts: boolean | 'unknown'; hasDescendants: boolean | 'unknown'; onConfirm: () => void; onCancel: () => void }

/** Confirmation popover before deleting a workspace. */
export function buildDeleteConfirm({ name, failure, git, hasCheckouts, hasDescendants, onConfirm, onCancel }: DeleteConfirmOptions): HTMLElement {
  const checkouts =
    hasCheckouts === 'unknown'
      ? ` Orca did not tell in time whether it has ${git ? 'other Git checkouts' : 'Git checkouts of its own'}: any it has are deleted from disk, files Git ignores included.`
      : hasCheckouts
        ? ' Orca also deletes its Git checkouts from disk, files Git ignores included.'
        : ''
  const descendants =
    hasDescendants === 'unknown'
      ? ' Orca did not tell in time whether other workspaces are under it: any that are will stay.'
      : hasDescendants
        ? ' The workspaces under it stay.'
        : ''
  return buildConfirm({
    ariaLabel: `Delete ${name}`,
    title: failure === undefined ? `Delete “${name}”?` : `Failed to delete workspace “${name}”`,
    note: failure ?? `Removes a Git worktree from git and disk (branch kept), or removes a folder workspace from Orca, and stops its sessions.${checkouts}${descendants}`,
    noteClass: failure === undefined ? 'confirm-text' : 'confirm-text confirm-failure',
    confirmLabel: failure === undefined ? 'Delete' : 'Force Delete',
    onConfirm,
    onCancel
  })
}

/** Confirmation popover before Orca forgets a project. */
export function buildRemoveProjectConfirm({ name, onConfirm, onCancel }: { name: string; onConfirm: () => void; onCancel: () => void }): HTMLElement {
  return buildConfirm({
    ariaLabel: `Remove ${name} from Orca`,
    title: `Remove “${name}” from Orca?`,
    note: 'Orca forgets the project. Its files and worktrees stay on disk. Its running terminals are stopped.',
    noteClass: 'confirm-text',
    confirmLabel: 'Remove Project',
    onConfirm,
    onCancel
  })
}

/** Confirmation popover before `Ungroup all projects` of a group with other groups in it, which Orca deletes with it. `shownAgain`: those of them whose projects are hidden only with the group; `unfavorited`: those whose projects are in Favorites only with it. */
export function buildUngroupConfirm({ name, inside, shownAgain, unfavorited, onConfirm, onCancel }: { name: string; inside: readonly string[]; shownAgain: readonly string[]; unfavorited: readonly string[]; onConfirm: () => void; onCancel: () => void }): HTMLElement {
  const quoted = (names: readonly string[]) => names.map((group) => `“${group}”`).join(', ')
  return buildConfirm({
    ariaLabel: `Ungroup ${name}`,
    title: `Ungroup “${name}”?`,
    note: `Orca also deletes the groups in it: ${quoted(inside)}. All their projects stay in Orca, without a group.${shownAgain.length > 0 ? ` The projects hidden with ${quoted(shownAgain)} will be shown again.` : ''}${unfavorited.length > 0 ? ` The projects of ${quoted(unfavorited)} will leave Favorites.` : ''}`,
    noteClass: 'confirm-text',
    confirmLabel: 'Ungroup',
    onConfirm,
    onCancel
  })
}

/** Confirmation popover before closing a tab whose process or turn would stop. */
/** `note` says what closing stops, if anything; a pinned tab's question is worded as Orca's own. */
export function buildCloseConfirm({ name, pinned, note, onConfirm, onCancel }: { name: string; pinned: boolean; note: string; onConfirm: () => void; onCancel: () => void }): HTMLElement {
  const [title, text] = pinned ? ['Close pinned tab?', `“${name}” is pinned. Are you sure you want to close it? ${note}`.trim()] : [`Close “${name}”?`, note]
  return buildConfirm({ ariaLabel: `Close ${name}`, title, note: text, noteClass: 'confirm-text', confirmLabel: 'Close', onConfirm, onCancel })
}

/** Orca's own question. The plugin cannot save Orca's draft, so in place of `Save` it brings the file up, to be saved there. */
export function buildUnsavedConfirm({ name, onDiscard, onShow, onCancel }: { name: string; onDiscard: () => void; onShow: () => void; onCancel: () => void }): HTMLElement {
  const root = buildConfirm({
    ariaLabel: `Unsaved changes in ${name}`,
    title: 'Unsaved Changes',
    note: `“${name}” has unsaved changes. To keep them, show the file and save it there.`,
    noteClass: 'confirm-text',
    confirmLabel: 'Don’t Save',
    onConfirm: onDiscard,
    onCancel
  })
  // As in Orca's own question, only the way that keeps the edits stands out.
  root.querySelector('.btn.destructive')?.classList.remove('destructive')
  const show = el('button', 'btn primary')
  show.type = 'button'
  show.textContent = 'Show File'
  show.addEventListener('click', onShow)
  root.querySelector('.confirm-actions')?.append(show)
  return root
}

type ConfirmOptions = { ariaLabel: string; title: string; note: string; noteClass: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }

/** Cancel takes initial focus so Enter cannot confirm by accident. */
function buildConfirm(options: ConfirmOptions): HTMLElement {
  const root = el('div', 'edit-form')
  root.setAttribute('role', 'alertdialog')
  root.setAttribute('aria-label', options.ariaLabel)
  const title = el('div', 'options-title')
  title.textContent = options.title
  const note = el('div', options.noteClass)
  note.textContent = options.note
  const actions = el('div', 'confirm-actions')
  const cancel = el('button', 'btn')
  cancel.type = 'button'
  cancel.textContent = 'Cancel'
  cancel.dataset.autofocus = ''
  cancel.addEventListener('click', options.onCancel)
  const confirm = el('button', 'btn destructive')
  confirm.type = 'button'
  confirm.textContent = options.confirmLabel
  confirm.addEventListener('click', options.onConfirm)
  actions.append(cancel, confirm)
  root.append(title, note, actions)
  return root
}

/** The project field above the search: shows the project a new tab goes to; pressing it opens the project list. */
export type ProjectField = { onPress: (anchor: HTMLElement) => void }

export type MainMenuOptions = {
  /** Absent for a workspace's own menu, whose target is fixed. */
  project?: ProjectField
  agents: readonly AgentEntry[]
  onOpen: () => void
  onTerminal: () => void
  /** Pressing an agent row: launch it as it was last launched. */
  onLaunch: (agent: string) => void
  /** The chevron, hovering it, or ArrowRight: the agent's setup flyout. */
  onSetup: (agent: string, row: HTMLElement) => void
  /** The pointer reached `agent`'s row, or (no agent) a part of the menu that is not an agent row. */
  onHover: (agent?: string) => void
  /** False when a flyout would cover the menu: hovering the chevron must not hide the menu under the pointer. */
  hoverOpensSetup: () => boolean
}

export type MainMenu = {
  element: HTMLElement
  markOpen: (agent: string | null) => void
  /** Shows the chosen project in the field; `null` means none, and the terminal, open and agent items stay off. */
  setProject: (project: { label: string; glyph: Element } | null) => void
}

function iconButton(name: 'squareTerminal' | 'open', label: string, onPress: () => void): HTMLButtonElement {
  const button = el('button', 'icon-button')
  button.type = 'button'
  setTip(button, label)
  button.setAttribute('aria-label', label)
  button.appendChild(icon(name))
  button.addEventListener('click', onPress)
  return button
}

export function buildMainMenu(options: MainMenuOptions): MainMenu {
  const menu = el('div', 'menu')
  menu.setAttribute('role', 'menu')

  const projectField = options.project ? buildProjectField(options.project) : null
  const omnibox = el('div', projectField ? 'omnibox after-field' : 'omnibox')
  const search = el('input', 'omnibox-input')
  search.type = 'text'
  search.placeholder = 'Search agents…'
  search.setAttribute('aria-label', 'Search agents')
  search.dataset.autofocus = ''
  omnibox.appendChild(search)

  const iconRow = el('div', 'icon-row')
  const iconButtons = [iconButton('squareTerminal', 'Terminal', options.onTerminal), iconButton('open', 'Open workspace', options.onOpen)]
  iconRow.append(...iconButtons)

  const list = el('div', 'agent-list')
  const empty = el('div', 'menu-empty')
  empty.textContent = 'No agents match your search.'
  empty.hidden = true
  const segments: HTMLButtonElement[] = []
  const rows = options.agents.map((agent) => {
    const row = el('div', 'launch-row')
    row.dataset.agent = agent.id
    const main = el('button', 'launch-main')
    main.type = 'button'
    main.setAttribute('role', 'menuitem')
    const label = el('span', 'launch-label')
    label.textContent = agent.label
    main.append(agent.glyph(), label)
    const segment = el('button', 'launch-segment')
    segment.type = 'button'
    segment.tabIndex = -1
    segment.setAttribute('aria-label', `${agent.label} setup`)
    segment.setAttribute('aria-haspopup', 'menu')
    segment.appendChild(icon('chevron'))
    segments.push(segment)
    main.addEventListener('click', () => options.onLaunch(agent.id))
    main.addEventListener('pointerenter', () => options.onHover(agent.id))
    segment.addEventListener('click', (event) => {
      event.stopPropagation()
      options.onSetup(agent.id, row)
    })
    // Moving, not entering: rows sliding under a resting pointer must not open a flyout.
    segment.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse' && !row.classList.contains('open') && options.hoverOpensSetup()) options.onSetup(agent.id, row)
    })
    row.append(main, segment)
    return { agent, row, main, label: agent.label }
  })
  list.append(...rows.map(({ row }) => row))
  for (const target of [omnibox, iconRow]) target.addEventListener('pointerenter', () => options.onHover())

  const separator = (className: string): HTMLElement => {
    const node = el('div', className)
    node.setAttribute('role', 'separator')
    return node
  }
  if (projectField) menu.append(projectField.element, separator('menu-separator'))
  menu.append(omnibox, separator('menu-separator flush'), iconRow, separator('menu-separator'), list, empty)

  const visibleRows = () => rows.filter(({ row }) => !row.hidden)
  const stops = (): HTMLElement[] =>
    [...(projectField ? [projectField.button] : []), search, iconButtons[0], ...visibleRows().map(({ main }) => main)].filter(
      (stop) => !(stop instanceof HTMLButtonElement && stop.disabled)
    )

  search.addEventListener('input', () => {
    const needle = search.value.trim().toLowerCase()
    for (const { row, label } of rows) row.hidden = needle !== '' && !label.toLowerCase().includes(needle)
    empty.hidden = visibleRows().length > 0
  })

  menu.addEventListener('keydown', (event) => {
    const active = document.activeElement as HTMLElement | null
    const all = stops()
    const inIcons = active instanceof HTMLButtonElement && iconButtons.includes(active)
    const index = inIcons ? all.indexOf(iconButtons[0]) : active ? all.indexOf(active) : -1
    const go = (target: HTMLElement | undefined): void => {
      target?.focus()
      event.preventDefault()
    }
    switch (event.key) {
      case 'ArrowDown':
        return go(all[Math.min(all.length - 1, index + 1)])
      case 'ArrowUp':
        return go(all[Math.max(0, index - 1)])
      case 'Home':
        if (active === search) return
        return go(all[0])
      case 'End':
        if (active === search) return
        return go(all[all.length - 1])
      case 'ArrowLeft':
      case 'ArrowRight': {
        if (inIcons) {
          const at = iconButtons.indexOf(active)
          return go(iconButtons[Math.max(0, Math.min(iconButtons.length - 1, at + (event.key === 'ArrowRight' ? 1 : -1)))])
        }
        const found = rows.find(({ main }) => main === active)
        if (found && event.key === 'ArrowRight') {
          options.onSetup(found.agent.id, found.row)
          event.preventDefault()
        }
        if (projectField && active === projectField.button && event.key === 'ArrowRight') {
          projectField.press()
          event.preventDefault()
        }
        return
      }
      case 'Enter':
        if (active === search) {
          visibleRows()[0]?.main.click()
          event.preventDefault()
        }
        return
      case 'Tab':
        closePopover()
        return
    }
  })

  return {
    element: menu,
    markOpen: (agent) => {
      for (const { agent: entry, row } of rows) row.classList.toggle('open', entry.id === agent)
    },
    setProject: (project) => {
      projectField?.show(project)
      const off = projectField !== null && project === null
      menu.classList.toggle('no-project', off)
      for (const button of [...iconButtons, ...segments, ...rows.map(({ main }) => main)]) button.disabled = off
    }
  }
}

/** The field's button: the project's mark and name on the left, a chevron on the right. */
function buildProjectField(field: ProjectField): { element: HTMLElement; button: HTMLButtonElement; press: () => void; show: MainMenu['setProject'] } {
  // The wrapper is the flyout's anchor: closing the flyout with Escape returns focus to the button inside it.
  const element = el('div', 'project-field')
  const button = el('button', 'menu-item')
  button.type = 'button'
  button.setAttribute('role', 'menuitem')
  button.setAttribute('aria-haspopup', 'menu')
  const mark = el('span', 'project-mark')
  const label = el('span', 'launch-label')
  button.append(mark, label, icon('chevron'))
  const press = (): void => field.onPress(element)
  button.addEventListener('click', press)
  element.appendChild(button)
  const show: MainMenu['setProject'] = (project) => {
    label.textContent = project?.label ?? 'Select project…'
    label.classList.toggle('placeholder', project === null)
    mark.replaceChildren(...(project ? [project.glyph] : []))
    button.setAttribute('aria-label', `Project: ${label.textContent}`)
  }
  show(null)
  return { element, button, press, show }
}
