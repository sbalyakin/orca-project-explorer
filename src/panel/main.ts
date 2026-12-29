// The panel: your projects as a folder tree, and a right-click menu to start a terminal or an
// agent in a workspace. Orca wraps this module in a page; there is no build step.
import type {} from 'orca/frame'
import '../protocol'
import { isOpenable, type GroupNode, type InstalledAgent, type ProjectTree, type SidebarLooks, type TabAgent, type TreeNode, type WorkspaceTabs } from '../types'
import { DEFAULT_DISPLAY, parseDisplay, needsAgentText, parseTexts, recordTitle, settingsWritable, type DisplayOptions, type SettingsLoad, type WorkspaceTexts } from './display'
import { defaultAgents, parseStoredAgents } from './agents'
import { icon, type IconName } from './icons'
import { readPluginFontCache, restorePluginFont, syncPluginFont } from './fontload'
import { reloadPace } from './reload-pace'
import { retry } from './retry'
import { closeTextlessPopover } from './menu'
import { groupTree } from './grouping'
import { rowDrag } from './drag'
import { rowMenus } from './row-menus'
import { projectsDragOptions } from './drag-drop'
import { FAVORITES_SECTION_KEY, canonicalKey, parseFavorites, removeFavorite } from './favorites'
import { favoriteWithGroups, groupMoves, isUserGroupKey, userGroups, withGroups, type UserGroup } from './groups'
import { HIDDEN_SECTION_KEY, hiddenChanges, hiddenHeaderAttention, hiddenKeys, isHiddenCopy, parseCollapsed, parseHidden, resolveReveal, splitSections } from './hidden'
import { glintTicks } from './layout'
import { EMPTY_MANUAL_ORDER, manualOrderBucket, parseManualOrder, type ManualOrder } from './manual-order'
import { allCollapsed, filterNodes, foldKey, keepLooks, navigate, rowMarksOnly, setFolded, toggleAllCollapsed, visibleRows, type NavKey, type Row, type RowMarks } from './rows'
import { applyMonitoring, dropGoneFailedPanes, failedPaneKeys, prunePanes, recordChats, recordPane, workspaceIds, type PaneStates } from './monitoring'
import { chosenNodes, chosenRange, isChosen, stillChosen, toggleChosen } from './selection'
import { lookFor, parseLooks } from './sidebar'
import { CSS } from './style'
import { hiddenTabKinds, NO_TABS, tabReader, type TabNode, type TabsView } from './tab-rows'
import { shrinkImages } from './thumbs'
import { installTooltips, setTip } from './tooltip'
import { signatureOf, treeReader } from './tree-reader'
import { createStatusMark, lightGroups, refreshAges, refreshRowMarks, renderMessage, renderRows, tickCacheTimers, type ViewState } from './view'

/** Bump the version when `ProjectTree` changes shape, so an old cache is not drawn. */
const TREE_KEY = 'tree:v3' // v2 had no groups
const SIDEBAR_KEY = 'sidebar:v1'
/** The last titles and replies, so the title and message modes have text on the first frame. */
const TEXTS_KEY = 'texts:v1'
const INSTALLED_AGENTS_KEY = 'agents:v1'
const LOOK_RELOAD_MIN_MS = 5000

type State = RowMarks & {
  tree: ProjectTree | null
  /** The last tab list read; empty while the `Tabs` switch is off or the list cannot be read. */
  tabs: WorkspaceTabs
  treeSignature: string
  error: string | null
  /** Saved settings: until they are read the panel shows no rows, so nothing can save defaults over them. */
  settings: SettingsLoad
  collapsed: ReadonlySet<string>
  filter: string
  agents: readonly InstalledAgent[]
  display: DisplayOptions
  manualOrder: ManualOrder
  favorites: readonly string[]
  /** Projects hidden in Orca and user groups hidden here; only the groups are saved. */
  hidden: readonly string[]
  /** Orca's project groups as the last tree has them; nothing of them is saved here. */
  groups: readonly UserGroup[]
}

/** What the person arranges. Every action changes it through `saveSettings`; only `loadSettings`, `reveal` and a read of the tree set it without saving. */
type Settings = Pick<State, 'collapsed' | 'display' | 'manualOrder' | 'favorites' | 'hidden' | 'groups'>
const SETTING_KEYS: Record<Exclude<keyof Settings, 'groups'>, string> = {
  collapsed: 'collapsed',
  display: 'display:v1',
  manualOrder: 'manualOrder:v1',
  favorites: 'favorites:v1',
  hidden: 'hidden:v1'
}

let state: State = {
  tree: null,
  tabs: {},
  treeSignature: '',
  error: null,
  settings: 'loading',
  collapsed: new Set([HIDDEN_SECTION_KEY]),
  filter: '',
  selectedKey: null,
  chosen: new Set(),
  currentWorkspaceId: null,
  menuKey: null,
  agents: defaultAgents(),
  display: DEFAULT_DISPLAY,
  manualOrder: EMPTY_MANUAL_ORDER,
  favorites: [],
  hidden: [],
  groups: []
}
let rows: Row[] = []
let pendingReveal: string | null = null
/** The row last clicked without Shift, where the range of a Shift-click starts. */
let rangeStartKey: string | null = null
/** What each workspace's latest agent says; shown after the name when the options ask for it. */
const titles: WorkspaceTexts = new Map()

// ---------------------------------------------------------------- page

const style = document.createElement('style')
style.textContent = CSS
document.head.appendChild(style)

const search = document.createElement('input')
search.className = 'search'
search.type = 'search'
search.placeholder = 'Filter projects'
search.setAttribute('aria-label', 'Filter projects')
const treeEl = document.createElement('div')
treeEl.className = 'tree'
treeEl.tabIndex = 0
treeEl.setAttribute('role', 'tree')
treeEl.setAttribute('aria-label', 'Projects')
treeEl.setAttribute('aria-multiselectable', 'true')
const footer = document.createElement('div')
footer.className = 'footer'
footer.setAttribute('role', 'status')
const footerText = document.createElement('span')
footerText.className = 'footer-text'
const footerClose = toolButton('close', 'Dismiss', () => clearFooter())
footer.append(footerText, footerClose)
// Shown only while there is a message, so an idle panel gives the tree its full height.
footer.hidden = true

function toolButton(name: IconName, label: string, onPress: () => void): HTMLButtonElement {
  const button = document.createElement('button')
  button.className = 'tool'
  button.type = 'button'
  setTip(button, label)
  button.setAttribute('aria-label', label)
  button.appendChild(icon(name))
  button.addEventListener('click', onPress)
  return button
}

/** One button for both directions; its label and icon name what a press will do (see `syncFoldButton`). */
const foldButton = toolButton('collapseAll', 'Collapse all', () => {
  saveSettings({ collapsed: toggleAllCollapsed(projectsNodes(), state.collapsed, tabsView()) })
})

/** The tree as drawn: the worker's folders, one list, or status sections, per the Group by and Sort by options. */
function shownNodes(): TreeNode[] {
  const { display } = state
  const bucket = manualOrderBucket(display.group)
  return groupTree(state.tree?.nodes ?? [], display.group, display.sort, display.sortDir, state.manualOrder[bucket], state.groups)
}

function projectsNodes(): TreeNode[] {
  const raw = state.tree?.nodes ?? []
  const grouped = shownNodes()
  return splitSections(raw, grouped, state.favorites, state.hidden, state.groups, state.manualOrder.flat).mainNodes
}

/** Whether the tree lists tabs; the saved choice counts only once it was read. */
function tabsShown(): boolean {
  return settingsWritable(state.settings) && state.display.tabs === 'show'
}

function tabsView(): TabsView {
  return tabsShown() ? { byWorkspace: state.tabs, agents: tabAgents, panes, hidden: hiddenTabKinds(state.display) } : NO_TABS
}

function syncFoldButton(nodes: readonly TreeNode[]): void {
  const expand = allCollapsed(nodes, state.collapsed, tabsView())
  const label = expand ? 'Expand all' : 'Collapse all'
  setTip(foldButton, label)
  foldButton.setAttribute('aria-label', label)
  foldButton.replaceChildren(icon(expand ? 'expandAll' : 'collapseAll'))
}

const toolbar = document.createElement('div')
toolbar.className = 'toolbar'
// The field is drawn like the left sidebar's Search button (`SidebarNav.tsx`): a Lucide magnifier inside.
const searchBox = document.createElement('label')
searchBox.className = 'search-box'
const searchIcon = icon('filter')
searchIcon.setAttribute('stroke-width', '1.75')
// The native cancel button is hidden by the stylesheet (it ignores the theme), so the field draws its own.
const clearButton = document.createElement('button')
clearButton.className = 'search-clear'
clearButton.type = 'button'
clearButton.hidden = true
setTip(clearButton, 'Clear filter')
clearButton.setAttribute('aria-label', 'Clear filter')
clearButton.appendChild(icon('close'))
clearButton.addEventListener('click', () => {
  setFilter('')
  search.focus()
})
searchBox.append(searchIcon, search, clearButton)
const settingsButton = document.createElement('button')
settingsButton.className = 'tool'
settingsButton.type = 'button'
settingsButton.setAttribute('aria-label', 'Display options')
settingsButton.setAttribute('aria-haspopup', 'dialog')
setTip(settingsButton, 'Display options')
settingsButton.appendChild(icon('settings'))
settingsButton.addEventListener('click', () => menus.showOptions(settingsButton))
toolbar.append(searchBox, settingsButton)

// The header under the filter, as Orca's sidebar header: the fold button appears only while the pointer is over it.
const header = document.createElement('div')
header.className = 'header'
const headerTitle = document.createElement('span')
headerTitle.className = 'header-title'
headerTitle.textContent = 'Projects'
foldButton.classList.add('header-fold')
const headerActions = document.createElement('div')
headerActions.className = 'header-actions'
// The settings button shows only while the pointer is over the header; `+` opens the create menu.
for (const [name, label, popup, open] of [
  ['settings', 'Project settings', 'dialog', 'showProjectSettings'],
  ['add', 'Create…', 'menu', 'showAddMenu']
] as const) {
  const button = document.createElement('button')
  button.className = name === 'settings' ? 'tool header-settings' : 'tool'
  button.type = 'button'
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-haspopup', popup)
  setTip(button, label)
  button.appendChild(icon(name))
  button.addEventListener('click', () => menus[open](button))
  headerActions.appendChild(button)
}
header.append(headerTitle, foldButton, headerActions)

/** The frame of `Favorites` or `Hidden`; `status`, if any, shows the strongest mark inside while the section is folded. */
type SectionView = { key: string; prefix: 'fav' | 'hidden'; element: HTMLElement; count: HTMLElement; chevron: HTMLElement; status?: HTMLElement; list: HTMLElement }

function createSection(key: string, prefix: SectionView['prefix'], label: string, status?: HTMLElement): SectionView {
  const element = document.createElement('div')
  element.className = `${prefix}-section`
  element.hidden = true
  const sectionHeader = document.createElement('div')
  sectionHeader.className = `header ${prefix}-header`
  const title = document.createElement('span')
  title.className = 'header-title'
  title.textContent = label
  const count = document.createElement('span')
  count.className = 'section-count'
  const chevron = document.createElement('span')
  chevron.className = 'worktrees-mark'
  sectionHeader.append(title, count, chevron, ...(status ? [status] : []))
  sectionHeader.addEventListener('click', () => toggle(key, state.collapsed.has(key)))
  const list = document.createElement('div')
  list.className = `tree ${prefix}-tree`
  list.setAttribute('role', 'tree')
  list.setAttribute('aria-label', label)
  list.setAttribute('aria-multiselectable', 'true')
  element.append(sectionHeader, list)
  return { key, prefix, element, count, chevron, status, list }
}

const favView = createSection(FAVORITES_SECTION_KEY, 'fav', 'Favorites')
const { element: favSectionEl, list: favListEl } = favView
const hiddenStatusEl = document.createElement('span')
hiddenStatusEl.className = 'hidden-status'
const hiddenView = createSection(HIDDEN_SECTION_KEY, 'hidden', 'Hidden', hiddenStatusEl)
const { element: hiddenSectionEl, list: hiddenListEl } = hiddenView

const scrollEl = document.createElement('div')
scrollEl.className = 'scroll'
// The `Projects` header and tree: lit as one block while a drop would take a row out of Favorites or a group.
const projectsSectionEl = document.createElement('div')
projectsSectionEl.className = 'projects-section'
projectsSectionEl.append(header, treeEl)
scrollEl.append(favSectionEl, projectsSectionEl, hiddenSectionEl)
document.body.append(toolbar, scrollEl, footer)
installTooltips()
// ---------------------------------------------------------------- state

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Each message under the tree gets a number, so a finished action clears only its own. */
let footerOwner = 0
/** The failed reload on screen, cleared by the next good one. */
let loadErrorOwner: number | null = null
/** The last failed deletion; it is on screen while `footerOwner` is the same. */
let deleteErrorOwner: number | null = null
/** Whether no action or failure has its text in the footer. */
let footerFree = true
/** How many sleeps are under way; while there is one, the footer tells it whenever it has nothing else to say. */
let sleeps = 0

function showFooter(text: string, isError: boolean): number {
  const shown = text || (sleeps > 0 ? 'Putting to sleep…' : '')
  footerText.textContent = shown
  footer.classList.toggle('error', isError)
  footer.hidden = shown === ''
  footerFree = text === ''
  loadErrorOwner = null
  return ++footerOwner
}

function showSleep(started: boolean): void {
  sleeps += started ? 1 : -1
  // The end of a sleep takes away only its own message; its start, as any action, an older one too.
  if (started || footerFree) showFooter('', false)
}

function clearFooter(owner = footerOwner): void {
  if (owner === footerOwner) showFooter('', false)
}

/** Shows a failure under the tree until it is dismissed or the next action starts; the tree itself stays as it was. */
function flash(error: unknown): number {
  return showFooter(errorText(error), true)
}

/** Shows a failed read of the tree, the tabs or the installed agents, but never over the reason of a failed deletion; then answers null. */
function flashRead(error: unknown): number | null {
  return footerOwner === deleteErrorOwner ? null : flash(error)
}

/** Runs a host request, saying what is going on under the tree while it takes. */
async function run(action: () => Promise<unknown>, pending = ''): Promise<void> {
  const owner = showFooter(pending, false)
  try {
    await action()
    clearFooter(owner)
  } catch (error: unknown) {
    flash(error)
  }
}

function render(scrollToSelected = false): void {
  if (drag.defersRender(scrollToSelected)) return
  const { display } = state
  treeEl.dataset.density = display.density
  favListEl.dataset.density = display.density
  hiddenListEl.dataset.density = display.density
  // Header buttons write settings too, so they wait with the rows.
  toolbar.inert = header.inert = !settingsWritable(state.settings)
  if (state.settings !== 'ready') {
    treeEl.removeAttribute('aria-activedescendant')
    syncFoldButton([])
    favSectionEl.hidden = true
    hiddenSectionEl.hidden = true
    if (state.settings === 'loading') return renderMessage(treeEl, 'Loading settings…')
    renderMessage(treeEl, `Could not load settings: ${state.settings.failed}`, true)
    const again = document.createElement('button')
    again.type = 'button'
    again.className = 'btn settings-retry'
    again.textContent = 'Reload settings'
    again.addEventListener('click', () => void loadSettings())
    treeEl.append(again)
    return
  }
  if (!state.tree) {
    treeEl.removeAttribute('aria-activedescendant')
    syncFoldButton([])
    favSectionEl.hidden = true
    hiddenSectionEl.hidden = true
    renderMessage(treeEl, state.error ? `Could not load projects: ${state.error}` : 'Loading…', state.error !== null)
    return
  }
  const grouped = shownNodes()
  const favoritesSet = new Set(state.favorites)
  const needle = state.filter.trim().toLowerCase()
  const filtering = needle !== ''
  const favoritesDraggable = !filtering
  const hiddenDraggable = !filtering
  const { favSection, mainNodes, hiddenSection } = splitSections(state.tree.nodes, grouped, state.favorites, state.hidden, state.groups, state.manualOrder.flat)
  const tabs = tabsView()
  const sectionState: ViewState = {
    ...state,
    detailMode: display.detail,
    folderMark: display.folders,
    guides: 'none',
    projectColor: display.projectColor,
    showTime: display.time === 'show',
    showWave: display.wave === 'show',
    showCacheTimer: display.cacheTimer === 'show',
    showTabIcons: display.tabIcons === 'show',
    draggable: false,
    favorites: favoritesSet,
    favoritesDraggable,
    hiddenDraggable,
    titles
  }
  const favRows = drawSection(favView, favSection, needle, tabs, sectionState)
  const hiddenRows = drawSection(hiddenView, hiddenSection, needle, tabs, sectionState)

  syncFoldButton(mainNodes)
  const treeRows = visibleRows(mainNodes, state.collapsed, state.filter, tabs)
  rows = [...favRows, ...treeRows, ...hiddenRows]
  // Needs no redraw: what leaves the selection has no row.
  state = { ...state, chosen: stillChosen(rows, state.chosen) }
  if (treeRows.length === 0) {
    renderMessage(
      treeEl,
      filtering
        ? favRows.length > 0 || hiddenRows.length > 0
          ? 'No other matching projects'
          : 'No matching projects'
        : favSection
          ? 'All projects are in Favorites'
          : hiddenSection
            ? 'All projects are hidden'
            : 'No projects yet'
    )
  } else {
    const dragOpts = projectsDragOptions(display.group, display.sort, filtering)
    renderRows(treeEl, treeRows, {
      ...state,
      detailMode: display.detail,
      folderMark: display.folders,
      guides: display.group === 'folder' ? display.guides : 'none',
      projectColor: display.projectColor,
      showTime: display.time === 'show',
      showWave: display.wave === 'show',
      showCacheTimer: display.cacheTimer === 'show',
      showTabIcons: display.tabIcons === 'show',
      draggable: dragOpts.manualReorder,
      favorites: favoritesSet,
      favoritesDraggable: dragOpts.favoritesEnabled,
      hiddenDraggable: Boolean(dragOpts.hiddenEnabled),
      groupsDraggable: Boolean(dragOpts.groupsEnabled),
      titles
    })
  }
  syncSelection(scrollToSelected)
}

/** Draws `Favorites` or `Hidden` and returns its visible rows; a section without rows is not shown. */
function drawSection(view: SectionView, section: GroupNode | null, needle: string, tabs: TabsView, viewState: ViewState): Row[] {
  const { element, count, chevron, status, list } = view
  const filtering = needle !== ''
  const nodes = section ? (filtering ? filterNodes(section.children, needle) : section.children) : []
  element.hidden = nodes.length === 0
  if (nodes.length === 0) {
    status?.replaceChildren()
    list.replaceChildren()
    return []
  }
  const expanded = filtering || !state.collapsed.has(view.key)
  count.textContent = String(nodes.length)
  chevron.replaceChildren(icon(expanded ? 'chevronDown' : 'chevron'))
  const attention = hiddenHeaderAttention(section, !expanded)
  status?.replaceChildren(...(attention !== 'none' ? [createStatusMark(attention)] : []))
  list.hidden = !expanded
  if (!expanded) {
    list.replaceChildren()
    return []
  }
  const shown = visibleRows(nodes, state.collapsed, needle, tabs)
  renderRows(list, shown, viewState, `${view.prefix}-row`)
  return shown
}

function syncSelection(scrollToSelected: boolean): void {
  lightGroups(scrollEl)
  const selected = scrollEl.querySelector('.row.selected')
  if (!selected) {
    treeEl.removeAttribute('aria-activedescendant')
    return
  }
  treeEl.setAttribute('aria-activedescendant', selected.id)
  if (scrollToSelected) selected.scrollIntoView({ block: 'nearest' })
}

function setFilter(filter: string): void {
  search.value = filter
  clearButton.hidden = filter === ''
  setState({ filter })
}

function setState(next: Partial<State>, scrollToSelected = false): void {
  const before = state
  state = { ...state, ...next }
  if (state.tree && !drag.holdsRows() && rowMarksOnly(next)) {
    refreshRowMarks(scrollEl, rows, before, state)
    syncSelection(scrollToSelected)
  } else {
    render(scrollToSelected)
  }
}

/** How many changes of Orca's groups are under way. Until each has answered no read replaces `state.groups`: a patch made again must find them as they were, or as another answered change left them. */
let groupChanges = 0

/**
 * The one way for an action to change settings: draws all of `patch` at once and writes exactly its keys, so pass only what changes.
 * Projects are hidden and grouped in Orca, and that comes first: when Orca refuses, nothing is saved, so a project keeps its place in Favorites.
 * A patch that may hide, show or move a project is a function: it is made again once Orca has agreed, over what was changed meanwhile.
 * `changeGroups` is asked instead of moving the projects one by one; it answers what the person must know though the change was made.
 * Ends once Orca has answered, also when it refused.
 */
async function saveSettings(patch: Partial<Settings> | ((now: Settings) => Partial<Settings>), changeGroups?: () => Promise<string | undefined>): Promise<void> {
  if (!settingsWritable(state.settings)) return
  const make = typeof patch === 'function' ? patch : () => patch
  const first = make(state)
  const nodes = state.tree?.nodes ?? []
  const before = state.hidden
  const wanted = first.hidden ?? before
  const changes = hiddenChanges(nodes, before, wanted)
  const moves = () => groupMoves(nodes, state.groups, make(state).groups ?? state.groups)
  const regroups = changeGroups !== undefined || moves().length > 0
  if (changes.length === 0 && !regroups) return writeSettings(first)
  let warning: string | undefined
  const regroup = async (): Promise<{ reason: unknown } | null> => {
    try {
      if (changeGroups) warning = await changeGroups()
      else for (const move of moves()) warning = (await orca.plugin.request('project.setGroup', move)).warning ?? warning
      return null
    } catch (error) {
      return { reason: error }
    }
  }
  if (regroups) groupChanges++
  /** Waits for every answer, then gives the first refusal. */
  const ask = async (asked: typeof changes) => {
    const answers = await Promise.allSettled(asked.map((change) => orca.plugin.request('project.setHidden', change)))
    return answers.find((answer) => answer.status === 'rejected')
  }
  await run(async () => {
    const refused = (await ask(changes)) ?? (regroups ? await regroup() : null)
    if (refused) {
      // All or nothing: a project hidden alone would not come back with its group. Also those refused: one that ran out of time may be done.
      const left = await ask(changes.map((change) => ({ ...change, hidden: !change.hidden })))
      // A read meanwhile may have listed them as changed, and the same action again would then ask Orca for nothing. The next read is drawn in any case.
      const changed = (key: string) => !isUserGroupKey(key) && before.includes(key) !== wanted.includes(key)
      setState({ hidden: [...state.hidden.filter((key) => !changed(key)), ...before.filter(changed)], treeSignature: '' })
      throw left ? new Error(`${errorText(refused.reason)} (some projects may stay hidden in Orca)`) : refused.reason
    }
    const next = make(state)
    // What the person took back meanwhile, as by `Unhide` in a group that is being ungrouped.
    const takenBack = hiddenChanges(nodes, wanted, next.hidden ?? state.hidden).filter(({ workspaceId }) => changes.some((change) => change.workspaceId === workspaceId))
    writeSettings(next)
    // The next read is drawn even if it equals the tree on screen: Orca may have changed the project back by then.
    state = { ...state, treeSignature: '' }
    const kept = await ask(takenBack)
    if (kept) throw kept.reason
  }, changes.length === 0 ? 'Saving…' : changes[0].hidden ? 'Hiding…' : 'Unhiding…')
  if (regroups) {
    groupChanges--
    // The groups of a read meanwhile were left out, so the next one is drawn in any case.
    state = { ...state, treeSignature: '' }
  }
  if (warning) flash(warning)
  void reload()
}

function writeSettings(patch: Partial<Settings>): void {
  const groupsBefore = state.hidden.filter(isUserGroupKey)
  setState(patch)
  for (const name of Object.keys(patch) as (keyof Settings)[]) {
    if (name === 'groups') continue
    const value = name === 'hidden' ? state.hidden.filter(isUserGroupKey) : state[name]
    if (name === 'hidden' && String(value) === String(groupsBefore)) continue
    // A set cannot be stored, and the lists are read-only here: both go as plain arrays.
    orca.storage.set(SETTING_KEYS[name], Symbol.iterator in value ? [...value] : value).catch(flash)
  }
}

/** `key` is a row's `foldKey`, or a section's own key. */
function toggle(key: string, expanded: boolean): void {
  saveSettings({ collapsed: setFolded(state.collapsed, [key], !expanded) })
}

/**
 * Selects Orca's focused workspace and opens the folders above it, as an editor reveals a file. The opening is not
 * saved by itself: it follows Orca's focus, not a choice to unfold, and it also runs before the settings are read.
 */
function reveal(workspaceId: string | null): void {
  pendingReveal = null
  if (!state.tree || !workspaceId) return setState({ currentWorkspaceId: workspaceId })
  const result = resolveReveal(
    state.tree.nodes,
    shownNodes(),
    state.favorites,
    state.hidden,
    state.collapsed,
    state.selectedKey,
    workspaceId,
    state.groups
  )
  // A workspace that is not in the tree yet (just created) is revealed after the next load.
  pendingReveal = result.pendingReveal
  // Revealing can only remove collapsed ancestors. Keep the existing rows if none opened.
  const expanded = result.collapsed.size !== state.collapsed.size
  // Opening a tab focuses its workspace too; the selection stays on the tab that was pressed.
  const selected = rowFor(state.selectedKey)?.node
  const selectedKey = selected?.kind === 'tab' && selected.workspaceId === workspaceId ? selected.key : result.selectedKey
  setState({ currentWorkspaceId: workspaceId, selectedKey,...(expanded ? { collapsed: result.collapsed } : {}) }, result.found)
}

/** What the agent events say per pane; Orca's workspace list cannot tell "works" from "waits for background work". */
const panes: PaneStates = new Map()
let knownWorkspaceIds = new Set<string>()
/** Counts full reloads; a timed or an early read asks no `agents.panes`, so it must not void the answer to one. */
let loadSeq = 0

const TITLES_MIN_MS = 3000
let titleSeq = 0
let titlesAt = 0
let titlesTimer: ReturnType<typeof setTimeout> | undefined
// What `TEXTS_KEY` holds now. A busy agent's text rarely changes between reads, so the same bytes are not written again.
let textsSignature = ''
/** Every agent of the last `agents.text` answer: the state, time and last reply of the tab rows. */
let tabAgents: readonly TabAgent[] = []
let tabAgentsSignature = '[]'

/**
 * Tooltips read the live titles map in every mode. Only title and message rows, and tab rows, need a redraw.
 * The read may fall back to starting the CLI, so a busy agent's stream of events gets at most one read per `TITLES_MIN_MS` (the last
 * request is not lost: it runs when the pause ends). `now` skips the pause, for a change of mode.
 */
function loadTitles(now = false): void {
  clearTimeout(titlesTimer)
  const wait = titlesAt + TITLES_MIN_MS - Date.now()
  if (!now && wait > 0) {
    titlesTimer = setTimeout(() => loadTitles(), wait)
    return
  }
  titlesAt = Date.now()
  const seq = ++titleSeq
  orca.plugin.request('agents.text').then(
    ({ texts, agents }) => {
      // A newer read has started; this answer may be older than what is on screen.
      if (seq !== titleSeq) return
      const agentsSignature = JSON.stringify(agents)
      const agentsChanged = agentsSignature !== tabAgentsSignature
      tabAgents = agents
      tabAgentsSignature = agentsSignature
      const signature = JSON.stringify(texts)
      const textsChanged = signature !== textsSignature
      if (textsChanged) {
        titles.clear()
        for (const [id, text] of Object.entries(texts)) titles.set(id, text)
      }
      if ((textsChanged && needsAgentText(state.display.detail)) || (agentsChanged && tabsShown())) render()
      if (!textsChanged) return
      textsSignature = signature
      orca.storage.set(TEXTS_KEY, texts).catch(() => {
        // Nothing (or the old value) is stored: write again at the next read.
        textsSignature = ''
        orca.storage.delete(TEXTS_KEY).catch(() => {})
      })
    },
    () => {
      // Keep the titles the events gave.
    }
  )
}

// The last applied `tree.load` answer before `applyMonitoring`, so a dropped failed mark can be redrawn without a new load.
let lastLoaded: { tree: ProjectTree; looksPending: boolean } | undefined
let panesSeq = 0
let panesAt = 0
let panesTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Only a failed mark can outlive its pane (see `dropGoneFailedPanes`), so the agent list is read only while one is shown,
 * at most once per `TITLES_MIN_MS` (a request inside the pause runs when it ends). The tree never waits for it.
 */
function loadLivePanes(): void {
  clearTimeout(panesTimer)
  const wait = panesAt + TITLES_MIN_MS - Date.now()
  if (wait > 0) {
    panesTimer = setTimeout(() => loadLivePanes(), wait)
    return
  }
  const asked = failedPaneKeys(panes)
  if (asked.size === 0) return
  panesAt = Date.now()
  const seq = ++panesSeq
  const load = loadSeq
  orca.plugin.request('agents.panes').then(
    (found) => {
      // A newer read or load has started; this answer may be older than what is on screen.
      if (seq !== panesSeq || load !== loadSeq || !found || !lastLoaded) return
      if (!dropGoneFailedPanes(panes, asked, new Set(found))) return
      // The workspace may keep its mark for another pane while this pane's tab loses its own.
      if (!remarkTree() && tabsShown()) render()
    },
    () => {
      // Keep the failed marks.
    }
  )
}

/** Marks the last loaded tree by what `panes` says now; false when nothing changed. */
function remarkTree(): boolean {
  if (!lastLoaded) return false
  const tree = { ...lastLoaded.tree, nodes: applyMonitoring(lastLoaded.tree.nodes, panes) }
  if (lastLoaded.looksPending) keepLooks(tree.nodes, state.tree?.nodes ?? [])
  const signature = signatureOf(tree)
  if (signature === state.treeSignature) return false
  // An empty one asks to draw the next read in any case; this draws only the marks, not its groups.
  setState({ tree, treeSignature: state.treeSignature === '' ? '' : signature })
  return true
}

/** No plugin event covers every opened, closed or renamed tab, so the list is read on a clock: about 4 of the 120 requests Orca allows per 10 s. */
const TABS_POLL_MS = 3000
/** Whether `state.tabs` is what Orca said last: when it is empty, that nothing is open. */
let tabsKnown = false
const { request: loadTabs, poll: pollTabs, open: showTabWhile } = tabReader({
  canRead: () => tabsShown() && document.visibilityState === 'visible',
  shown: tabsShown,
  read: () => orca.plugin.request('tabs.load'),
  current: () => state.tabs,
  record: (tabs) => {
    tabsKnown = true
    const before = JSON.stringify([...panes])
    recordChats(panes, tabs)
    // A tab row reads its pane's mark directly, so it may change while the workspace's does not.
    if (JSON.stringify([...panes]) !== before && !remarkTree()) render()
  },
  draw: (tabs) => setState({ tabs }),
  tell: (error) => {
    tabsKnown = false
    return flashRead(`Could not read tabs: ${errorText(error)}`)
  },
  clear: clearFooter
})

/**
 * Orca sends no event when an open workspace is marked read, so the marks are read on a clock too. This is what a
 * reload does without the agent and icon lists: 2 of the 120 requests Orca allows per 10 s, beside the 4 of the tabs.
 */
const STATUS_POLL_MS = 5000
const { request: loadTree, poll: pollTree } = treeReader({
  // Before the first tree there are no marks to keep fresh.
  canPoll: () => document.visibilityState === 'visible' && state.tree !== null,
  read: async (timed) => {
    const answer = await (timed ? orca.plugin.request('tree.status') : orca.plugin.request('tree.load'))
    await shrinkImages(answer.nodes)
    return answer
  },
  prepare: ({ looksPending, ...loaded }, withAgents) => {
    const ids = workspaceIds(loaded.nodes)
    prunePanes(panes, knownWorkspaceIds, ids)
    knownWorkspaceIds = ids
    // Saved settings and texts keep what is missing here: an absent project may come back (docs/decisions.md).
    const tree = { ...loaded, nodes: applyMonitoring(loaded.nodes, panes) }
    if (loadErrorOwner !== null) clearFooter(loadErrorOwner)
    // A worker just started has no icons yet; keep the ones on screen until `tree.changed`.
    if (looksPending) keepLooks(tree.nodes, state.tree?.nodes ?? [])
    lastLoaded = { tree: loaded, looksPending: looksPending === true }
    // Both may fall back to starting the CLI, which the timer must not. An early read would start their pause before Orca has settled.
    if (withAgents) {
      loadTitles()
      loadLivePanes()
    }
    return tree
  },
  current: () => state.treeSignature,
  draw: (tree, signature, timed) => {
    // Without groups in the answer the ones on screen stay.
    const groups = tree.groups && groupChanges === 0 ? userGroups(tree) : state.groups
    setState({ tree, treeSignature: signature, error: null, hidden: hiddenKeys(tree.nodes, state.hidden), groups })
    // The cache is optional: a tree past the 256 KiB storage limit is not kept, nor is an older one.
    // It has the groups on screen, or the next session would start without any.
    if (!lastLoaded?.looksPending) orca.storage.set(TREE_KEY, tree.groups ? tree : withGroups(tree, groups)).catch(() => orca.storage.delete(TREE_KEY).catch(() => {}))
    // A timed read never moves the selection.
    if (!timed && !pendingReveal && state.currentWorkspaceId && !state.selectedKey) reveal(state.currentWorkspaceId)
  },
  fail: (error) => {
    if (state.tree) loadErrorOwner = flashRead(error)
    else setState({ error: errorText(error) })
  }
})

async function reload(early = false): Promise<void> {
  void loadTabs()
  if (!early) loadSeq++
  await loadTree(early)
  // Also when the tree did not change: a timed read may have brought the new workspace first, and it reveals nothing.
  if (pendingReveal) reveal(pendingReveal)
}

const reloadSoon = reloadPace((early) => void reload(early), () => document.visibilityState === 'visible')

// ---------------------------------------------------------------- actions

function rowFor(key: string | null | undefined): Row | undefined {
  return key ? rows.find((row) => row.node.key === key) : undefined
}

/** Opens a workspace without touching the message under the tree; the caller tells a failure. */
async function openSilently(workspaceId: string): Promise<void> {
  pendingReveal = null
  setState({ currentWorkspaceId: workspaceId })
  await orca.plugin.request('workspace.open', { workspaceId })
}

const openWorkspace = (workspaceId: string): Promise<void> => run(() => openSilently(workspaceId))

/** Shows the tab's workspace, then the tab; when the tab cannot be shown, the workspace stays open and the reason goes under the tree. */
async function openTab({ workspaceId, tab }: TabNode): Promise<void> {
  pendingReveal = null
  setState({ currentWorkspaceId: workspaceId })
  await run(() => showTabWhile(workspaceId, tab.id, () => orca.plugin.request('tab.open', { workspaceId, tab })))
  void loadTabs()
}

/** Pressing a row: open its workspace or tab, or open/close a folder. */
function activate({ node, expanded }: Row): void {
  setState({ selectedKey: node.key })
  if (node.kind === 'tab') void openTab(node)
  else if (!isOpenable(node)) toggle(node.key, !expanded)
  else void openWorkspace(node.workspaceId)
}

function clearChosen(): void {
  if (state.chosen.size > 0) setState({ chosen: new Set() })
}

/** Cmd-click takes the row's workspace into the selection or out of it; Shift-click selects from the row last clicked without Shift, or this row alone when that one is gone. */
function choose(row: Row, byRange: boolean): void {
  const start = (byRange && rowFor(rangeStartKey)) || row
  rangeStartKey = start.node.key
  setState({ selectedKey: row.node.key, chosen: byRange ? chosenRange(rows, start, row) : toggleChosen(state.chosen, row.node) })
}

function toggleFavoriteKey(key: string): void {
  if (isHiddenCopy(key)) return
  const adding = !state.favorites.includes(canonicalKey(key))
  // Settled now: a second press before Orca has answered for a grouped project must not take the first one back.
  saveSettings(({ favorites, groups }) => (adding ? favoriteWithGroups(favorites, groups, key) : { favorites: removeFavorite(favorites, key) }))
}

const menus = rowMenus({
  treeEl,
  state: () => state,
  setState,
  saveSettings,
  projectsNodes,
  rowFor,
  cancelPress: () => drag.cancelPress(),
  toggleFavoriteKey,
  openWorkspace,
  openSilently,
  openTab,
  run,
  showFooter,
  clearFooter,
  showSleep,
  flash,
  showDeleteError: (error) => {
    deleteErrorOwner = flash(error)
  },
  reloadSoon,
  knownTabs: () => (tabsKnown ? state.tabs : null),
  loadTabs,
  loadTitles,
  forgetTabs: () => {
    tabsKnown = false
    // Without the list nothing would tell that a chat closed.
    recordChats(panes, {})
    setState({ tabs: {} })
    remarkTree()
  }
})

/** The menu for all selected workspaces on the row of one of several, else the row's own, which ends the selection. */
function openMenu(row: Row, x: number, y: number): void {
  const several = chosenNodes(rows, state.chosen)
  if (several.length > 1 && isChosen(row.node, state.chosen)) return menus.showSeveralMenu(row.node, several, x, y)
  clearChosen()
  menus.showMenu(row, x, y)
}

// ---------------------------------------------------------------- input

scrollEl.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null
  const rowEl = target?.closest<HTMLElement>('.row')
  const row = rowFor(rowEl?.dataset.key)
  const forSelection = event.metaKey || event.shiftKey
  // The menu button decides by itself, as a right click does.
  if (!forSelection && !target?.closest('.more')) clearChosen()
  if (!rowEl || !row) return
  if (target?.closest('.fav')) {
    toggleFavoriteKey(row.node.key)
    return
  }
  if (target?.closest('.more')) {
    const box = rowEl.querySelector('.more')?.getBoundingClientRect()
    if (box) openMenu(row, box.left, box.bottom + 2)
    return
  }
  const cross = target?.closest('.tab-close')
  if (cross && row.node.kind === 'tab') {
    const box = cross.getBoundingClientRect()
    menus.closeTabRow(row.node, box.left, box.bottom + 2)
    return
  }
  if (forSelection) {
    choose(row, event.shiftKey)
    return
  }
  rangeStartKey = row.node.key
  if (target?.closest('.twistie, .tabs-fold') && row.expandable) {
    setState({ selectedKey: row.node.key })
    toggle(foldKey(row.node), !row.expanded)
    return
  }
  activate(row)
})

/** The tab under a press of the middle button, if it can be closed. */
function middleTab(event: MouseEvent) {
  if (event.button !== 1 || !(event.target instanceof Element)) return undefined
  const node = rowFor(event.target.closest<HTMLElement>('.row')?.dataset.key)?.node
  return node?.kind === 'tab' && node.close !== 'never' ? node : undefined
}

// A middle click closes a tab, as in Orca's tab bar.
scrollEl.addEventListener('auxclick', (event) => {
  const node = middleTab(event)
  if (!node) return
  clearChosen()
  menus.closeTabRow(node, event.clientX, event.clientY)
})

// Otherwise a middle press starts autoscroll on Windows and Linux, and no auxclick follows.
scrollEl.addEventListener('mousedown', (event) => {
  if (middleTab(event)) event.preventDefault()
})

for (const type of ['pointerover', 'pointerleave']) scrollEl.addEventListener(type, () => lightGroups(scrollEl))

scrollEl.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  if (drag.active()) return
  const rowEl = event.target instanceof Element ? event.target.closest<HTMLElement>('.row') : null
  const row = rowFor(rowEl?.dataset.key)
  if (row) openMenu(row, event.clientX, event.clientY)
})

// Here, between the listeners above and below: listeners of one event run in the order they were added.
const drag = rowDrag({
  scrollEl,
  projectsSectionEl,
  favorites: favView,
  hidden: hiddenView,
  rows: () => rows,
  state: () => state,
  render,
  clearChosen,
  save: saveSettings,
  newGroup: menus.showNewGroupForm,
  tell: flash
})

const NAV_KEYS: Record<string, NavKey> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Home: 'home',
  End: 'end'
}

treeEl.addEventListener('keydown', (event) => {
  if (drag.active()) return
  const nav = NAV_KEYS[event.key]
  if (nav) {
    event.preventDefault()
    const result = navigate(rows, state.selectedKey, nav)
    setState({ selectedKey: result.selectedKey }, true)
    if (result.toggle) toggle(result.toggle.key, result.toggle.expanded)
    return
  }
  const row = rowFor(state.selectedKey)
  if (!row) return
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    clearChosen()
    activate(row)
  } else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
    event.preventDefault()
    const box = scrollEl.querySelector('.row.selected')?.getBoundingClientRect()
    openMenu(row, box ? box.left + 24 : 8, box ? box.bottom : 8)
  }
})

// On the window: a click on a row of Favorites or Hidden leaves the focus on nothing. An open menu keeps its Escape to itself.
window.addEventListener('keydown', (event) => {
  // During a composition Escape belongs to the input method.
  if (event.key === 'Escape' && !event.isComposing) clearChosen()
})

search.addEventListener('input', () => setFilter(search.value))
search.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    treeEl.focus()
    setState({ selectedKey: state.selectedKey ?? rows[0]?.node.key ?? null }, true)
  } else if (event.key === 'Escape') {
    setFilter('')
  }
})

// ---------------------------------------------------------------- start

let lastFocusedId: string | null = null
orca.on('workspace.changed', ({ context }) => {
  const id = context?.workspaceId ?? null
  if (id === lastFocusedId) return
  lastFocusedId = id
  reveal(id)
  // Focusing a workspace clears its unread mark, and a new one may not be in the tree yet.
  reloadSoon()
})
orca.on('workspace.created', reloadSoon)
orca.on('workspace.removed', reloadSoon)
orca.on('agent.status.changed', (event) => {
  const paneBefore = JSON.stringify(panes.get(event.paneKey))
  recordPane(panes, event)
  // A workspace row gets its mark from the reload below; a tab row reads its pane's directly.
  const paneChanged = tabsShown() && JSON.stringify(panes.get(event.paneKey)) !== paneBefore
  if ((recordTitle(titles, event) && state.display.detail === 'title') || paneChanged) render()
  reloadSoon()
})
orca.plugin.on('tree.changed', reloadSoon)
// Orca sends no event when a project is added, renamed or recoloured (see docs/dev-env.md), so a look at
// the panel is the trigger: the pointer entering it, the window regaining focus, or the panel being shown.
// All three share one throttle, since they often fire together.
let lastLookAt = 0
function reloadOnLook(): void {
  const now = Date.now()
  if (now - lastLookAt < LOOK_RELOAD_MIN_MS) return
  lastLookAt = now
  void loadSidebar()
  void loadAgents()
  void syncPluginFont()
  reloadSoon()
}
// Ages are drawn at render time, so a panel left open needs a tick, as Orca's sidebar has.
const AGE_TICK_MS = 30_000
setInterval(() => refreshAges(scrollEl), AGE_TICK_MS)
setInterval(() => tickCacheTimers(scrollEl), 1000)
setInterval(pollTabs, TABS_POLL_MS)
setInterval(pollTree, STATUS_POLL_MS)
// Orca forgets an event subscription it refused (`too many panel requests`) and tells only its log. Another `orca.on` asks
// again for a forgotten one and sends nothing for a live one; the handlers added above stay and get the events.
const HOST_EVENTS = ['workspace.changed', 'workspace.created', 'workspace.removed', 'agent.status.changed'] as const
setInterval(() => {
  for (const name of HOST_EVENTS) orca.on(name, () => {}).dispose()
}, STATUS_POLL_MS)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    refreshAges(scrollEl)
    void loadTabs()
    reloadOnLook()
  }
})
// A CSS animation starts when its element enters the DOM, so spinners and name waves on rows built at different times run out
// of phase. Pinning them all to the timeline origin makes them run together, also after a row is moved.
const PINNED_ANIMATIONS = new Set(['spin', 'wave', 'wave-text'])
const startedWaves = new Set<HTMLElement>()
let pinning = false
document.addEventListener('animationstart', (event) => {
  if (!PINNED_ANIMATIONS.has(event.animationName)) return
  const label = event.animationName === 'wave' ? (event.target as Element).closest<HTMLElement>('.label') : null
  if (label) startedWaves.add(label)
  if (pinning) return
  pinning = true
  // Still before this frame is painted. One pass for all: `getAnimations` per event walks every animation of the page each time (docs/timing.md).
  requestAnimationFrame(pinAnimations)
})

function pinAnimations(): void {
  pinning = false
  // The label may be cut, so its width, not the text's, is the way the glint is seen. All widths are read before the first write.
  const ticks = [...startedWaves].map((label) => [label, glintTicks(label.clientWidth)] as const)
  startedWaves.clear()
  for (const [label, count] of ticks) label.style.setProperty('--ticks', String(count))
  for (const animation of document.getAnimations()) {
    if (animation instanceof CSSAnimation && PINNED_ANIMATIONS.has(animation.animationName) && animation.startTime !== 0) animation.startTime = 0
  }
}
document.documentElement.addEventListener('pointerenter', reloadOnLook)
window.addEventListener('focus', reloadOnLook)
orca.on('theme', () => {
  closeTextlessPopover()
  // The base has changed: the cached looks cover both, so the colours switch at once; then they are read again.
  applySidebar()
  void loadSidebar()
  void syncPluginFont()
})

let sidebarLooks: SidebarLooks | null = null

/** Paints the panel in the left sidebar's colours for the theme base on screen; without them the stylesheet's estimate stays. */
function applySidebar(): void {
  const look = lookFor(sidebarLooks, document.documentElement.classList.contains('dark'))
  const style = document.documentElement.style
  if (look) {
    style.setProperty('--panel-bg', look.background)
    style.setProperty('--panel-accent', look.accent)
    for (const [name, value] of [['--panel-active', look.active], ['--panel-active-border', look.activeBorder]] as const) {
      if (value) style.setProperty(name, value)
      else style.removeProperty(name)
    }
  } else {
    for (const name of ['--panel-bg', '--panel-accent', '--panel-active', '--panel-active-border']) style.removeProperty(name)
  }
}

/** Orca sends no event when the app theme changes in settings, so the colours are read at start and on each look. */
async function loadSidebar(): Promise<void> {
  try {
    sidebarLooks = await orca.plugin.request('theme.get')
    applySidebar()
    orca.storage.set(SIDEBAR_KEY, sidebarLooks).catch(() => {})
  } catch {
    // Keep the colours on screen.
  }
}

async function loadAgents(): Promise<void> {
  try {
    const installed = await orca.plugin.request('agents.installed')
    if (installed && installed.length > 0) {
      // Only the next launch menu reads this list, not the rows.
      state = { ...state, agents: installed }
      orca.storage.set(INSTALLED_AGENTS_KEY, installed).catch(() => {})
    }
  } catch (error: unknown) {
    flashRead(error)
  }
}

/** The tree from the last session. Orca stops an idle worker after 5 minutes, and a cold `tree.load` takes about 2 s. */
function cachedTree(stored: unknown): Partial<State> {
  const { nodes, groups } = (stored ?? {}) as Partial<ProjectTree>
  if (!Array.isArray(nodes)) return {}
  const tree = { nodes, ...(Array.isArray(groups) ? { groups } : {}) }
  return { tree, treeSignature: signatureOf(tree), groups: userGroups(tree) }
}

/** Reads the saved settings; Orca may refuse reads for a while after a burst of reloads, so each one is retried. */
async function loadSettings(): Promise<void> {
  setState({ settings: 'loading' })
  const read = (key: string) => retry(() => orca.storage.get(key))
  try {
    const [stored, tree, sidebar, pluginFont, display, texts, manualOrder, storedFavorites, storedHidden, storedAgents] = await Promise.all([
      read(SETTING_KEYS.collapsed),
      read(TREE_KEY),
      read(SIDEBAR_KEY),
      retry(readPluginFontCache),
      read(SETTING_KEYS.display),
      read(TEXTS_KEY),
      read(SETTING_KEYS.manualOrder),
      read(SETTING_KEYS.favorites),
      read(SETTING_KEYS.hidden),
      read(INSTALLED_AGENTS_KEY)
    ])
    // Before the cached tree is drawn: a later change of font would reflow every row.
    restorePluginFont(pluginFont)
    for (const [id, text] of parseTexts(texts)) if (!titles.has(id)) titles.set(id, text)
    sidebarLooks = parseLooks(sidebar)
    applySidebar()
    const cachedAgents = parseStoredAgents(storedAgents)
    const loadedEarly = state.tree !== null
    // A load that finished during the retries is newer than the cache.
    const cached = loadedEarly ? {} : cachedTree(tree)
    setState({
      collapsed: parseCollapsed(stored),
      display: parseDisplay(display),
      manualOrder: parseManualOrder(manualOrder),
      favorites: parseFavorites(storedFavorites),
      hidden: hiddenKeys((state.tree ?? cached.tree)?.nodes ?? [], parseHidden(storedHidden)),
      ...(cachedAgents ? { agents: cachedAgents } : {}),
      ...cached,
      settings: 'ready'
    })
    // `reload` reveals only when the tree changes, and a fresh tree usually equals the cached one.
    // A reveal during the retries opened folders in the default collapsed set, which the stored one just replaced.
    if (state.currentWorkspaceId && (loadedEarly || !state.selectedKey)) reveal(state.currentWorkspaceId)
  } catch (error: unknown) {
    setState({ settings: { failed: errorText(error) } })
  }
}

async function start(): Promise<void> {
  render()
  // At once, beside the storage reads: the worker's answer is the slow part when the cache is empty.
  void syncPluginFont()
  await loadSettings()
  await Promise.all([loadAgents(), reload(), loadSidebar()])
}

void start()
