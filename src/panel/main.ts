// The panel: your projects as a folder tree, and a right-click menu to start a terminal or an
// agent in a workspace. Orca wraps this module in a page; there is no build step.
import type {} from 'orca/frame'
import '../protocol'
import { AGENT_REQUEST_TIMEOUT_MS, CHANGED_FILES_NOTE, isOpenable, type GroupNode, type InstalledAgent, type ModelCatalog, type ProjectTree, type SidebarLooks, type TabAgent, type TreeNode, type WorkspaceNode, type WorkspaceTabs } from '../types'
import { DEFAULT_DISPLAY, parseDisplay, needsAgentText, parseTexts, pruneTitles, recordTitle, settingsWritable, type DisplayOptions, type SettingsLoad, type WorkspaceTexts } from './display'
import { agentLabel, defaultAgents, parseStoredAgents } from './agents'
import { agentIcon, icon, projectIcon, type IconName } from './icons'
import { readPluginFontCache, restorePluginFont, syncPluginFont } from './fontload'
import { retry } from './retry'
import { buildLauncher, type LauncherChoice } from './launcher'
import { buildCloseConfirm, buildDeleteConfirm, buildEditForm, buildGroupMenu, buildMainMenu, buildMoveToGroupMenu, buildRowMenu, buildTabMenu, buildUnsavedConfirm, closePopover, openPopover, type Popover } from './menu'
import { buildOptionsMenu, buildProjectsMenu } from './options-menu'
import { buildProjectPicker } from './project-picker'
import { groupTree } from './grouping'
import { NEUTRAL_GROUP_COLOR } from './group-color'
import { dropBand, dropLineDepth, isProjectRow, projectsDragOptions, resolveDropAction, showsCreateGroupHint, type DragSection, type DragSource, type DropAction, type DropTargetInfo } from './drag-drop'
import { rowLayout } from './layout'
import { FAVORITES_SECTION_KEY, addFavorite, canonicalKey, isFavoriteCopy, isInFavoriteGroup, parseFavorites, pruneFavorites, removeFavorite, reorderFavorites, toggleFavorite } from './favorites'
import {
  GROUPS_STORAGE_KEY,
  createGroup,
  editGroup,
  groupIdFromKey,
  groupKey,
  groupOfProject,
  isUserGroupKey,
  moveProjectToGroup,
  parseGroups,
  projectGroupMenu,
  pruneGroups,
  removeProjectFromGroup,
  removeProjectFromGroupWithFavorites,
  replaceInManualOrder,
  syncGroupKeys,
  ungroup,
  unhideWithGroups,
  type UserGroup
} from './groups'
import { HIDDEN_SECTION_KEY, hasRowActions, hiddenHeaderAttention, hideProject, isHiddenCopy, parseCollapsed, parseHidden, pruneHidden, resolveReveal, splitSections } from './hidden'
import { EMPTY_MANUAL_ORDER, manualOrderBucket, parseManualOrder, pruneManualOrder, reorderProjects, type ManualOrder } from './manual-order'
import { allCollapsed, canRename, filterNodes, foldKey, keepLooks, navigate, projectOf, projectsOf, rowMarksOnly, setFolded, toggleAllCollapsed, visibleRows, type NavKey, type Row, type RowMarks } from './rows'
import { applyMonitoring, dropGoneFailedPanes, failedPaneKeys, prunePanes, recordChats, recordPane, workspaceIds, type PaneStates } from './monitoring'
import { lookFor, parseLooks } from './sidebar'
import { CSS } from './style'
import { closeQuestion, hiddenTabKinds, NO_TABS, tabReader, terminalCloseNote, type RowNode, type TabNode, type TabsView } from './tab-rows'
import { shrinkImages } from './thumbs'
import { installTooltips, setTip } from './tooltip'
import { signatureOf, treeReader } from './tree-reader'
import { createStatusMark, refreshAges, refreshRowMarks, renderMessage, renderRows } from './view'

const COLLAPSED_KEY = 'collapsed'
/** Bump the version when `ProjectTree` changes shape, so an old cache is not drawn. */
const TREE_KEY = 'tree:v2' // v1 had no primary child under a project with worktrees
const SIDEBAR_KEY = 'sidebar:v1'
/** The last titles and replies, so the title and message modes have text on the first frame. */
const TEXTS_KEY = 'texts:v1'
const INSTALLED_AGENTS_KEY = 'agents:v1'
const DISPLAY_KEY = 'display:v1'
const MANUAL_ORDER_KEY = 'manualOrder:v1'
const FAVORITES_KEY = 'favorites:v1'
const HIDDEN_KEY = 'hidden:v1'
const RELOAD_DEBOUNCE_MS = 300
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
  hidden: readonly string[]
  groups: readonly UserGroup[]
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
  setCollapsed(toggleAllCollapsed(projectsNodes(), state.collapsed, tabsView()))
})

/** The tree as drawn: the worker's folders, one list, or status sections, per the Group by and Sort by options. */
function activeDisplay(): DisplayOptions {
  return state.tree?.demoDisplay ? { ...state.display, ...state.tree.demoDisplay } : state.display
}

function shownNodes(): TreeNode[] {
  const display = activeDisplay()
  const bucket = manualOrderBucket(display.group)
  return groupTree(state.tree?.nodes ?? [], display.group, display.sort, display.sortDir, state.manualOrder[bucket], state.groups)
}

function projectsNodes(): TreeNode[] {
  const raw = state.tree?.nodes ?? []
  const grouped = shownNodes()
  const activeFavorites = state.tree?.demoFavorites ?? state.favorites
  return splitSections(raw, grouped, activeFavorites, state.hidden, state.groups).mainNodes
}

/** Whether the tree lists tabs; the saved choice counts only once it was read. */
function tabsShown(): boolean {
  return settingsWritable(state.settings) && activeDisplay().tabs === 'show'
}

function tabsView(): TabsView {
  return tabsShown() ? { byWorkspace: state.tabs, agents: tabAgents, panes, hidden: hiddenTabKinds(activeDisplay()) } : NO_TABS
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
settingsButton.addEventListener('click', () => showOptions(settingsButton))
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
  ['settings', 'Project settings', 'dialog', showProjectSettings],
  ['add', 'Create…', 'menu', showAddMenu]
] as const) {
  const button = document.createElement('button')
  button.className = name === 'settings' ? 'tool header-settings' : 'tool'
  button.type = 'button'
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-haspopup', popup)
  setTip(button, label)
  button.appendChild(icon(name))
  button.addEventListener('click', () => open(button))
  headerActions.appendChild(button)
}
header.append(headerTitle, foldButton, headerActions)

const favSectionEl = document.createElement('div')
favSectionEl.className = 'fav-section'
favSectionEl.hidden = true
const favHeader = document.createElement('div')
favHeader.className = 'header fav-header'
const favTitle = document.createElement('span')
favTitle.className = 'header-title'
favTitle.textContent = 'Favorites'
const favCount = document.createElement('span')
favCount.className = 'section-count'
const favChevron = document.createElement('span')
favChevron.className = 'worktrees-mark'
favHeader.append(favTitle, favCount, favChevron)
favHeader.addEventListener('click', () => toggle(FAVORITES_SECTION_KEY, state.collapsed.has(FAVORITES_SECTION_KEY)))
const favListEl = document.createElement('div')
favListEl.className = 'tree fav-tree'
favListEl.setAttribute('role', 'tree')
favListEl.setAttribute('aria-label', 'Favorites')
favSectionEl.append(favHeader, favListEl)

const hiddenSectionEl = document.createElement('div')
hiddenSectionEl.className = 'hidden-section'
hiddenSectionEl.hidden = true
const hiddenHeader = document.createElement('div')
hiddenHeader.className = 'header hidden-header'
const hiddenTitle = document.createElement('span')
hiddenTitle.className = 'header-title'
hiddenTitle.textContent = 'Hidden'
const hiddenCount = document.createElement('span')
hiddenCount.className = 'section-count'
const hiddenChevron = document.createElement('span')
hiddenChevron.className = 'worktrees-mark'
const hiddenStatusEl = document.createElement('span')
hiddenStatusEl.className = 'hidden-status'
hiddenHeader.append(hiddenTitle, hiddenCount, hiddenChevron, hiddenStatusEl)
hiddenHeader.addEventListener('click', () => toggle(HIDDEN_SECTION_KEY, state.collapsed.has(HIDDEN_SECTION_KEY)))
const hiddenListEl = document.createElement('div')
hiddenListEl.className = 'tree hidden-tree'
hiddenListEl.setAttribute('role', 'tree')
hiddenListEl.setAttribute('aria-label', 'Hidden')
hiddenSectionEl.append(hiddenHeader, hiddenListEl)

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

function showFooter(text: string, isError: boolean): number {
  footerText.textContent = text
  footer.classList.toggle('error', isError)
  footer.hidden = text === ''
  loadErrorOwner = null
  return ++footerOwner
}

function clearFooter(owner = footerOwner): void {
  if (owner === footerOwner) showFooter('', false)
}

/** Shows a failure under the tree until it is dismissed or the next action starts; the tree itself stays as it was. */
function flash(error: unknown): number {
  return showFooter(errorText(error), true)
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

type DragState = DragSource & { sourceEl: HTMLElement; revealedFavorites: boolean; revealedHidden: boolean }
type PendingDrop = { action: DropAction; rowEl: HTMLElement | null }
let dragState: DragState | null = null
let pendingDrop: PendingDrop | null = null
let renderDeferred = false
let deferredScrollToSelected = false

function render(scrollToSelected = false): void {
  if (dragState !== null) {
    renderDeferred = true
    if (scrollToSelected) deferredScrollToSelected = true
    return
  }
  renderDeferred = false
  deferredScrollToSelected = false
  const display = activeDisplay()
  treeEl.dataset.density = display.density
  favListEl.dataset.density = display.density
  hiddenListEl.dataset.density = display.density
  if (state.tree?.demoDisplay && search.value !== '') {
    search.value = ''
    clearButton.hidden = true
  }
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
  const activeFavorites = state.tree?.demoFavorites ?? state.favorites
  const favoritesSet = new Set(activeFavorites)
  const needle = state.tree?.demoDisplay ? '' : state.filter.trim().toLowerCase()
  const filtering = needle !== ''
  const favoritesDraggable = !filtering && !state.tree?.demoFavorites
  const hiddenDraggable = !filtering
  const { favSection, mainNodes, hiddenSection } = splitSections(state.tree.nodes, grouped, activeFavorites, state.hidden, state.groups)
  const tabs = tabsView()
  const favNodes = favSection ?(filtering ? filterNodes(favSection.children, needle) : favSection.children) : []
  let favRows: Row[] = []
  if (favNodes.length > 0) {
    favSectionEl.hidden = false
    const favExpanded = filtering || !state.collapsed.has(FAVORITES_SECTION_KEY)
    favCount.textContent = String(favNodes.length)
    favChevron.replaceChildren(icon(favExpanded ? 'chevronDown' : 'chevron'))
    favListEl.hidden = !favExpanded
    if (favExpanded) {
      favRows = visibleRows(favNodes, state.collapsed, needle, tabs)
      renderRows(
        favListEl,
        favRows,
        {
          ...state,
          detailMode: display.detail,
          folderMark: display.folders,
          guides: 'none',
          showTime: display.time === 'show',
          showTabIcons: display.tabIcons === 'show',
          draggable: false,
          favorites: favoritesSet,
          favoritesDraggable,
          hiddenDraggable,
          titles
        },
        'fav-row'
      )
    } else {
      favListEl.replaceChildren()
    }
  } else {
    favSectionEl.hidden = true
    favListEl.replaceChildren()
  }

  const hiddenNodes = hiddenSection ? (filtering ? filterNodes(hiddenSection.children, needle) : hiddenSection.children) : []
  let hiddenRows: Row[] = []
  if (hiddenNodes.length > 0) {
    hiddenSectionEl.hidden = false
    const hiddenExpanded = filtering || !state.collapsed.has(HIDDEN_SECTION_KEY)
    hiddenCount.textContent = String(hiddenNodes.length)
    hiddenChevron.replaceChildren(icon(hiddenExpanded ? 'chevronDown' : 'chevron'))
    const headerAttention = hiddenHeaderAttention(hiddenSection, !hiddenExpanded)
    if (headerAttention !== 'none') hiddenStatusEl.replaceChildren(createStatusMark(headerAttention))
    else hiddenStatusEl.replaceChildren()
    hiddenListEl.hidden = !hiddenExpanded
    if (hiddenExpanded) {
      hiddenRows = visibleRows(hiddenNodes, state.collapsed, needle, tabs)
      renderRows(
        hiddenListEl,
        hiddenRows,
        {
          ...state,
          detailMode: display.detail,
          folderMark: display.folders,
          guides: 'none',
          showTime: display.time === 'show',
          showTabIcons: display.tabIcons === 'show',
          draggable: false,
          favorites: favoritesSet,
          favoritesDraggable,
          hiddenDraggable,
          titles
        },
        'hidden-row'
      )
    } else {
      hiddenListEl.replaceChildren()
    }
  } else {
    hiddenSectionEl.hidden = true
    hiddenStatusEl.replaceChildren()
    hiddenListEl.replaceChildren()
  }

  syncFoldButton(mainNodes)
  const treeRows = visibleRows(mainNodes, state.collapsed, state.filter, tabs)
  rows = [...favRows, ...treeRows, ...hiddenRows]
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
    const dragOpts = projectsDragOptions(display.group, display.sort, filtering, Boolean(state.tree?.demoFavorites))
    renderRows(treeEl, treeRows, {
      ...state,
      detailMode: display.detail,
      folderMark: display.folders,
      guides: display.group === 'folder' ? display.guides : 'none',
      showTime: display.time === 'show',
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

function syncSelection(scrollToSelected: boolean): void {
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
  if (state.tree && !dragState && !renderDeferred && rowMarksOnly(next)) {
    refreshRowMarks(scrollEl, rows, before, state)
    syncSelection(scrollToSelected)
  } else {
    render(scrollToSelected)
  }
}

function setCollapsed(collapsed: ReadonlySet<string>): void {
  setState({ collapsed })
  orca.storage.set(COLLAPSED_KEY, [...collapsed]).catch(flash)
}

/** `key` is a row's `foldKey`, or a section's own key. */
function toggle(key: string, expanded: boolean): void {
  setCollapsed(setFolded(state.collapsed, [key], !expanded))
}

/** Selects Orca's focused workspace and opens the folders above it, as an editor reveals a file. */
function reveal(workspaceId: string | null): void {
  pendingReveal = null
  if (!state.tree || !workspaceId) return setState({ currentWorkspaceId: workspaceId })
  const result = resolveReveal(
    state.tree.nodes,
    shownNodes(),
    state.tree?.demoFavorites ?? state.favorites,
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
/** Counts full reloads; a timed read asks no `agents.panes`, so it must not void the answer to one. */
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
 * The read starts a CLI, so a busy agent's stream of events gets at most one read per `TITLES_MIN_MS` (the last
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
      if ((textsChanged && needsAgentText(activeDisplay().detail)) || (agentsChanged && tabsShown())) render()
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
 * Only a failed mark can outlive its pane (see `dropGoneFailedPanes`), so the CLI runs only while one is shown,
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
  setState({ tree, treeSignature: signature })
  return true
}

/** No plugin event covers every opened, closed or renamed tab, so the list is read on a clock: about 4 of the 120 requests Orca allows per 10 s. */
const TABS_POLL_MS = 3000
const { request: loadTabs, poll: pollTabs, open: showTabWhile } = tabReader({
  canRead: () => tabsShown() && document.visibilityState === 'visible',
  shown: tabsShown,
  read: () => orca.plugin.request('tabs.load'),
  current: () => state.tabs,
  record: (tabs) => {
    const before = JSON.stringify([...panes])
    recordChats(panes, tabs)
    // A tab row reads its pane's mark directly, so it may change while the workspace's does not.
    if (JSON.stringify([...panes]) !== before && !remarkTree()) render()
  },
  draw: (tabs) => setState({ tabs }),
  tell: (error) => flash(`Could not read tabs: ${errorText(error)}`),
  clear: clearFooter
})

/**
 * Orca sends no event when an open workspace is marked read, so the marks are read on a clock too. This is what a
 * reload does without its CLI-backed reads: 2 of the 120 requests Orca allows per 10 s, beside the 4 of the tabs.
 */
const STATUS_POLL_MS = 5000
const { request: loadTree, poll: pollTree } = treeReader({
  // Before the first tree there are no marks to keep fresh. The demo's times follow the clock, so each answer would look new.
  canPoll: () => document.visibilityState === 'visible' && state.tree !== null && !state.tree.demoFavorites,
  read: async (timed) => {
    const answer = await (timed ? orca.plugin.request('tree.status') : orca.plugin.request('tree.load'))
    await shrinkImages(answer.nodes)
    return answer
  },
  prepare: ({ looksPending, ...loaded }, timed) => {
    const ids = workspaceIds(loaded.nodes)
    prunePanes(panes, knownWorkspaceIds, ids)
    knownWorkspaceIds = ids
    pruneTitles(titles, ids)
    if (!loaded.demoFavorites && settingsWritable(state.settings)) {
      const presentProjectKeys = new Set(projectsOf(loaded.nodes).map((project) => project.key))
      const prunedGroups = pruneGroups(state.groups, presentProjectKeys)
      const activeGroups = prunedGroups ?? state.groups
      if (prunedGroups) saveGroups(prunedGroups)
      const validGroupKeys = new Set(activeGroups.map((group) => groupKey(group.id)))
      const prunedOrder = pruneManualOrder(state.manualOrder, new Set([...presentProjectKeys, ...validGroupKeys]))
      if (prunedOrder) setManualOrder(prunedOrder)
      const prunedFavorites = pruneFavorites(state.favorites, loaded.nodes, validGroupKeys)
      if (prunedFavorites) setFavorites(prunedFavorites)
      const prunedHidden = pruneHidden(state.hidden, loaded.nodes, validGroupKeys)
      if (prunedHidden) saveHidden(prunedHidden)
    }
    const tree = { ...loaded, nodes: applyMonitoring(loaded.nodes, panes) }
    if (loadErrorOwner !== null) clearFooter(loadErrorOwner)
    // A worker just started has no icons yet; keep the ones on screen until `tree.changed`.
    if (looksPending) keepLooks(tree.nodes, state.tree?.nodes ?? [])
    lastLoaded = { tree: loaded, looksPending: looksPending === true }
    // Both may start a CLI, which the timer must not.
    if (!timed) {
      loadTitles()
      loadLivePanes()
    }
    return tree
  },
  current: () => state.treeSignature,
  draw: (tree, signature, timed) => {
    setState({ tree, treeSignature: signature, error: null })
    // The cache is optional: a tree past the 256 KiB storage limit is not kept, nor is an older one.
    if (!lastLoaded?.looksPending) orca.storage.set(TREE_KEY, tree).catch(() => orca.storage.delete(TREE_KEY).catch(() => {}))
    // A timed read never moves the selection.
    if (!timed && !pendingReveal && state.currentWorkspaceId && !state.selectedKey) reveal(state.currentWorkspaceId)
  },
  fail: (error) => {
    if (state.tree) loadErrorOwner = flash(error)
    else setState({ error: errorText(error) })
  }
})

async function reload(): Promise<void> {
  void loadTabs()
  loadSeq++
  await loadTree()
  // Also when the tree did not change: a timed read may have brought the new workspace first, and it reveals nothing.
  if (pendingReveal) reveal(pendingReveal)
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined
function reloadSoon(): void {
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => void reload(), RELOAD_DEBOUNCE_MS)
}

// ---------------------------------------------------------------- actions

function rowFor(key: string | null | undefined): Row | undefined {
  return key ? rows.find((row) => row.node.key === key) : undefined
}

async function openWorkspace(workspaceId: string): Promise<void> {
  pendingReveal = null
  setState({ currentWorkspaceId: workspaceId })
  await run(() => orca.plugin.request('workspace.open', { workspaceId }))
}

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

/** How long the `Move to group` submenu stays open after the pointer enters another item of its menu. */
const SUBMENU_GRACE_MS = 250

/** Counts menus opened, so closing an older one (when a new one replaces it) does not unmark the new row. */
let menuCount = 0

/** The menu for a row, opened at a screen point: a project gets New tab / New workspace, a worktree New tab only, a user group its group menu, a tab Rename and Close. */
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
  showRowMenu(node, row.parentKey, x, y)
}

/** New tab opens the workspace menu in its place; New workspace (projects only) opens Orca's window. */
function showRowMenu(node: WorkspaceNode, parentKey: string | null, x: number, y: number): void {
  const canGroup = isProjectRow(node) && !isHiddenCopy(node.key)
  const groupMenu = canGroup
    ? projectGroupMenu(
        state.groups.filter((group) => !state.hidden.includes(groupKey(group.id))),
        node.key,
        activeDisplay().group
      )
    : { showNewGroup: false, showRemoveFromGroup: false, moveToGroups: [] }
  let submenuCloseTimer = 0
  const menu = buildRowMenu({
    onNewTab: () => {
      popover.close()
      showWorkspaceMenu(node, x, y)
    },
    ...(groupMenu.showNewGroup
      ? {
          onNewGroup: () => {
            popover.close()
            showNewGroupForm(node, x, y)
          }
        }
      : {}),
    ...(groupMenu.showRemoveFromGroup
      ? {
          onRemoveFromGroup: () => {
            popover.close()
            removeProjectFromGroupKey(node.key)
          }
        }
      : {}),
    ...(groupMenu.moveToGroups.length > 0
      ? {
          moveToGroup: {
            onOpen: (anchor, byHover) => {
              window.clearTimeout(submenuCloseTimer)
              const open = popover.flyoutElement()
              if (open) {
                // Already open: a click, Enter or Right moves the keyboard into it.
                if (!byHover) open.querySelector<HTMLElement>('[data-autofocus]')?.focus()
                return
              }
              const submenu = (showBack: boolean): HTMLElement =>
                buildMoveToGroupMenu({
                  groups: groupMenu.moveToGroups.map((group) => ({ id: group.id, name: group.name })),
                  onPick: (groupId) => {
                    popover.close()
                    moveProjectToGroupId(node.key, groupId)
                  },
                  onBack: () => popover.closeFlyout(true),
                  showBack
                })
              const plain = submenu(false)
              const covers = popover.flyoutCovers(popover.measureFlyout(plain))
              // Over the menu it would hide the item under the pointer, so only a click or a key opens it then.
              if (byHover && covers) return
              anchor.classList.add('open')
              anchor.setAttribute('aria-expanded', 'true')
              popover.flyout(
                anchor,
                covers ? submenu(true) : plain,
                () => {
                  anchor.classList.remove('open')
                  anchor.setAttribute('aria-expanded', 'false')
                },
                { fit: true, focus: !byHover }
              )
            },
            onHoverOther: () => {
              window.clearTimeout(submenuCloseTimer)
              // A short grace, so a diagonal path from the item to the submenu across the next item keeps it open.
              submenuCloseTimer = window.setTimeout(() => {
                if (!popover.flyoutElement()?.matches(':hover')) popover.closeFlyout()
              }, SUBMENU_GRACE_MS)
            }
          }
        }
      : {}),
    ...(!isHiddenCopy(node.key) && !isInFavoriteGroup(parentKey)
      ? {
          favorite: {
            active: state.favorites.includes(canonicalKey(node.key)),
            onToggle: () => {
              popover.close()
              toggleFavoriteKey(node.key)
            }
          }
        }
      : {}),
    ...(isProjectRow(node)
      ? {
          hidden: {
            active: isHiddenCopy(node.key),
            onToggle: () => {
              popover.close()
              if (isHiddenCopy(node.key)) unhideProjectKey(node.key)
              else hideProjectKey(node.key)
            }
          }
        }
      : {}),
    ...(isOpenable(node)
      ? {
          markRead: {
            unread: Boolean(node.unread),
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
    ...(canRename(node)
      ? {
          onEdit: () => {
            popover.close()
            showEditDetails(node, x, y)
          },
          onDelete: () => {
            popover.close()
            showDeleteConfirm(node, x, y)
          }
        }
      : {}),
    ...(node.linked
      ? {}
      : {
          onNewWorkspace: () => {
            popover.close()
            void run(() => orca.plugin.request('worktree.new', { workspaceId: node.workspaceId }))
          }
        })
  })
  const popover = openRowMenu(node, x, y, menu, () => window.clearTimeout(submenuCloseTimer))
}

function showTabMenu(node: TabNode, x: number, y: number): void {
  const menu = buildTabMenu({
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

/** Closes a tab, first asking when that stops a process or a turn, or drops unsaved edits. */
function closeTabRow(node: TabNode, x: number, y: number): void {
  const close = (): void => void run(async () => {
    if ('unsaved' in (await orca.plugin.request('tab.close', { tab: node.tab }))) confirmDiscard(node, x, y)
  }, 'Closing…').then(loadTabs)
  if (node.close === 'never') return
  const ask = (busyNote: string, idle?: boolean): void => {
    const question = closeQuestion(node, idle)
    if (question === 'none') close()
    else if (question === 'unsaved') confirmDiscard(node, x, y)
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

/** Menu for a user-made project group row: Edit, Ungroup all projects, Favorites, Hide/Unhide. */
function showGroupMenu(node: GroupNode, x: number, y: number): void {
  const groupId = groupIdFromKey(node.key)
  if (!groupId) return
  const hidden = isHiddenCopy(node.key)
  const menu = buildGroupMenu({
    onEdit: () => {
      popover.close()
      showEditGroupForm(node, groupId, x, y)
    },
    onUngroup: () => {
      popover.close()
      ungroupId(groupId)
    },
    ...(!hidden
      ? {
          favorite: {
            active: state.favorites.includes(canonicalKey(node.key)),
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
    color: NEUTRAL_GROUP_COLOR,
    onSave: (name, color) => {
      popover.close()
      createGroupForProject(node.key, name, color, secondProjectKey)
    }
  })
  const popover = openRowMenu(node, x, y, form)
}

/** `Edit…` on a group row: name and colour; keeps the group id so Favorites, Hidden, manual order and collapsed state stay intact. */
function showEditGroupForm(node: GroupNode, groupId: string, x: number, y: number): void {
  const form = buildEditForm({
    name: node.label,
    title: 'Edit group',
    color: state.groups.find((group) => group.id === groupId)?.color ?? NEUTRAL_GROUP_COLOR,
    onSave: (name, color) => {
      popover.close()
      editGroupId(groupId, name, color)
    }
  })
  const popover = openRowMenu(node, x, y, form)
}

/** `Edit Details…`: a name field in place of the row menu; saving renames the workspace and reloads the tree. */
function showEditDetails(node: WorkspaceNode, x: number, y: number): void {
  const form = buildEditForm({
    name: node.label,
    onSave: (name) => {
      popover.close()
      if (name === node.label) return
      void run(() => orca.plugin.request('workspace.rename', { workspaceId: node.workspaceId, name }), 'Renaming…').then(reloadSoon)
    }
  })
  const popover = openRowMenu(node, x, y, form)
}

/**
 * Confirmation popover before deleting a linked worktree or non-root folder workspace. When a plain delete is refused
 * over changed files it opens again with the file list and Force Delete, as Orca's own toast does; Orca offers force
 * only for refusals it recognises, so any other error (timeout, not found) is just shown under the tree.
 */
function showDeleteConfirm(node: WorkspaceNode, x: number, y: number, failure?: string): void {
  const dialog = buildDeleteConfirm({
    name: node.label,
    failure,
    onCancel: () => popover.close(),
    onConfirm: () => {
      popover.close()
      const force = failure !== undefined
      const owner = showFooter('Deleting…', false)
      orca.plugin.request('workspace.delete', { workspaceId: node.workspaceId, force }).then(
        () => {
          clearFooter(owner)
          reloadSoon()
        },
        (error: unknown) => {
          const text = errorText(error)
          if (force || !text.includes(CHANGED_FILES_NOTE)) {
            flash(error)
            // A failed --force may still have removed part of the workspace.
            if (force) reloadSoon()
            return
          }
          clearFooter(owner)
          // The host may prefix a worker error, so the dialog starts at the note.
          showDeleteConfirm(node, x, y, text.slice(text.indexOf(CHANGED_FILES_NOTE)))
        }
      )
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
  const display = { ...state.display, ...patch }
  setState({ display })
  orca.storage.set(DISPLAY_KEY, display).catch(flash)
}

/** Saves the manual project order for the current or updated buckets. */
function setManualOrder(manualOrder: ManualOrder): void {
  setState({ manualOrder })
  orca.storage.set(MANUAL_ORDER_KEY, manualOrder).catch(flash)
}

function saveGroups(groups: readonly UserGroup[]): void {
  setState({ groups })
  orca.storage.set(GROUPS_STORAGE_KEY, [...groups]).catch(flash)
}

function createGroupForProject(projectKey: string, name: string, color: string, secondProjectKey?: string): void {
  const keys = secondProjectKey ? [projectKey, secondProjectKey] : projectKey
  const created = createGroup(state.groups, name, keys, undefined, color)
  if (!created) return
  let nextFavorites = syncGroupKeys(state.favorites, created.groups, projectKey)
  if (secondProjectKey) nextFavorites = syncGroupKeys(nextFavorites, created.groups, secondProjectKey)
  const favoritesChanged = nextFavorites.length !== state.favorites.length
  if (state.display.sort === 'manual' && state.display.group === 'none') {
    const visibleTopKeys = projectsNodes().map((node) => node.key)
    const replaced = replaceInManualOrder(state.manualOrder.flat, visibleTopKeys, canonicalKey(projectKey), groupKey(created.group.id))
    const nextFlat = secondProjectKey ? replaced.filter((key) => key !== canonicalKey(secondProjectKey)) : replaced
    const nextManualOrder = { ...state.manualOrder, flat: nextFlat }
    setState({
      groups: created.groups,
      manualOrder: nextManualOrder,
      ...(favoritesChanged ? { favorites: nextFavorites } : {})
    })
    orca.storage.set(GROUPS_STORAGE_KEY, created.groups).catch(flash)
    orca.storage.set(MANUAL_ORDER_KEY, nextManualOrder).catch(flash)
    if (favoritesChanged) orca.storage.set(FAVORITES_KEY, nextFavorites).catch(flash)
    return
  }
  if (favoritesChanged) {
    setState({ groups: created.groups, favorites: nextFavorites })
    orca.storage.set(GROUPS_STORAGE_KEY, created.groups).catch(flash)
    orca.storage.set(FAVORITES_KEY, nextFavorites).catch(flash)
    return
  }
  saveGroups(created.groups)
}

function moveProjectToGroupId(projectKey: string, groupId: string): void {
  const nextGroups = moveProjectToGroup(state.groups, projectKey, groupId)
  const nextFavorites = syncGroupKeys(state.favorites, nextGroups, projectKey)
  if (nextFavorites.length !== state.favorites.length) {
    setState({ groups: nextGroups, favorites: nextFavorites })
    orca.storage.set(GROUPS_STORAGE_KEY, nextGroups).catch(flash)
    orca.storage.set(FAVORITES_KEY, nextFavorites).catch(flash)
    return
  }
  saveGroups(nextGroups)
}

function removeProjectFromGroupKey(projectKey: string): void {
  const next = removeProjectFromGroupWithFavorites(state.groups, state.favorites, projectKey)
  if (next.favoritesChanged) {
    setState({ groups: next.groups, favorites: next.favorites })
    orca.storage.set(GROUPS_STORAGE_KEY, next.groups).catch(flash)
    orca.storage.set(FAVORITES_KEY, next.favorites).catch(flash)
    return
  }
  saveGroups(next.groups)
}

function editGroupId(groupId: string, name: string, color: string): void {
  const next = editGroup(state.groups, groupId, name, color)
  if (next) saveGroups(next)
}

function ungroupId(groupId: string): void {
  const next = ungroup(
    { groups: state.groups, favorites: state.favorites, hidden: state.hidden, manualOrder: state.manualOrder },
    groupId
  )
  setState({ groups: next.groups, favorites: next.favorites, hidden: next.hidden, manualOrder: next.manualOrder })
  orca.storage.set(GROUPS_STORAGE_KEY, next.groups).catch(flash)
  orca.storage.set(FAVORITES_KEY, next.favorites).catch(flash)
  orca.storage.set(HIDDEN_KEY, next.hidden).catch(flash)
  orca.storage.set(MANUAL_ORDER_KEY, next.manualOrder).catch(flash)
}

function setFavorites(favorites: readonly string[]): void {
  setState({ favorites })
  orca.storage.set(FAVORITES_KEY, [...favorites]).catch(flash)
}

function toggleFavoriteKey(key: string): void {
  if (isHiddenCopy(key)) return
  const canonical = canonicalKey(key)
  const adding = !state.favorites.includes(canonical)
  const toggledFavorites = toggleFavorite(state.favorites, key)
  if (adding && !isUserGroupKey(canonical) && groupOfProject(state.groups, canonical)) {
    const nextGroups = removeProjectFromGroup(state.groups, canonical)
    const nextFavorites = syncGroupKeys(toggledFavorites, nextGroups)
    setState({ favorites: nextFavorites, groups: nextGroups })
    orca.storage.set(FAVORITES_KEY, nextFavorites).catch(flash)
    orca.storage.set(GROUPS_STORAGE_KEY, nextGroups).catch(flash)
    return
  }
  setFavorites(toggledFavorites)
}

function saveHidden(hidden: readonly string[]): void {
  setState({ hidden })
  orca.storage.set(HIDDEN_KEY, [...hidden]).catch(flash)
}

function hideProjectKey(key: string): void {
  const next = hideProject(state.hidden, state.favorites, state.tree?.nodes ?? [], key, state.groups)
  const canonical = canonicalKey(key)
  const leavingGroup = !isUserGroupKey(canonical) && Boolean(groupOfProject(state.groups, canonical))
  const nextGroups = leavingGroup ? removeProjectFromGroup(state.groups, canonical) : state.groups
  const nextFavorites = leavingGroup ? syncGroupKeys(next.favorites, nextGroups) : next.favorites
  if (nextFavorites.length !== state.favorites.length || leavingGroup) {
    setState({ hidden: next.hidden, favorites: nextFavorites, groups: nextGroups })
    orca.storage.set(HIDDEN_KEY, next.hidden).catch(flash)
    orca.storage.set(FAVORITES_KEY, nextFavorites).catch(flash)
    if (leavingGroup) orca.storage.set(GROUPS_STORAGE_KEY, [...nextGroups]).catch(flash)
  } else {
    saveHidden(next.hidden)
  }
}

function unhideProjectKey(key: string): void {
  const next = unhideWithGroups(state.hidden, state.groups, key)
  if (next.groupsChanged) {
    setState({ hidden: next.hidden, groups: next.groups })
    orca.storage.set(HIDDEN_KEY, next.hidden).catch(flash)
    orca.storage.set(GROUPS_STORAGE_KEY, next.groups).catch(flash)
    return
  }
  saveHidden(next.hidden)
}

function showProjectSettings(anchor: HTMLElement): void {
  const box = anchor.getBoundingClientRect()
  const bucket = (): 'folder' | 'flat' => manualOrderBucket(state.display.group)
  const menu = buildProjectsMenu({
    group: state.display.group,
    onGroup: (group) => setDisplay({ group }),
    folders: state.display.folders,
    onFolders: (folders) => setDisplay({ folders }),
    guides: state.display.guides,
    onGuides: (guides) => setDisplay({ guides }),
    sort: {
      sort: state.display.sort,
      dir: state.display.sortDir,
      canReset: () => state.manualOrder[bucket()].length > 0,
      onPick: (sort, sortDir) => setDisplay({ sort, sortDir }),
      onReset: () => setManualOrder({ ...state.manualOrder, [bucket()]: [] })
    }
  })
  openRowMenu(null, box.right, box.bottom + 2, menu)
}

/** The display options window, under the gear; a choice applies and is saved at once, and the window stays open as Orca's does. */
function showOptions(anchor: HTMLElement): void {
  const box = anchor.getBoundingClientRect()
  const menu = buildOptionsMenu({
    detail: state.display.detail,
    density: state.display.density,
    onDensity: (density) => setDisplay({ density }),
    time: state.display.time,
    onTime: (time) => setDisplay({ time }),
    tabs: state.display.tabs,
    onTabs: (tabs) => {
      setDisplay({ tabs })
      if (tabs === 'show') void loadTabs()
      else {
        // Without the list nothing would tell that a chat closed.
        recordChats(panes, {})
        setState({ tabs: {} })
        remarkTree()
      }
    },
    tabParts: state.display,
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
  const nodes = state.tree?.nodes ?? []
  const selected = rowFor(state.selectedKey)?.node
  return projectOf(nodes, state.currentWorkspaceId) ?? (selected && selected.kind !== 'group' ? projectOf(nodes, selected.workspaceId) : null)
}

/**
 * Opens a menu for a row: marks the row as the menu's target and clears the mark on close, unless a newer menu has
 * taken over (so New tab, which closes one menu and opens the next, keeps the row marked). A menu with no row
 * (the `+` one) marks nothing. The row is also selected, unless `select` is false. Returns the popover.
 */
function openRowMenu(node: RowNode | null, x: number, y: number, content: HTMLElement, onClose: () => void = () => {}, select = true): Popover {
  const menuSeq = ++menuCount
  // A menu opened while the left button is held (right click, ContextMenu key) must not turn into a drag.
  pressed = null
  if (node) setState({ ...(select ? { selectedKey: node.key } : {}), menuKey: node.key })
  const popover = openPopover(
    {
      x,
      y,
      onClose: () => {
        onClose()
        if (menuSeq === menuCount) setState({ menuKey: null })
        treeEl.focus({ preventScroll: true })
      }
    },
    content
  )
  content.querySelector<HTMLElement>('[data-autofocus]')?.focus()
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
    agents: state.agents.map((agent) => ({ id: agent.id, label: agent.name, glyph: () => agentIcon(agent.id, agent.name) })),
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
    const projects = projectsOf(state.tree?.nodes ?? [])
    const picker = buildProjectPicker({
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
  return state.agents.find((agent) => agent.id === id)?.name ?? agentLabel(id)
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

// ---------------------------------------------------------------- input

scrollEl.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null
  const rowEl = target?.closest<HTMLElement>('.row')
  const row = rowFor(rowEl?.dataset.key)
  if (!rowEl || !row) return
  if (target?.closest('.fav')) {
    toggleFavoriteKey(row.node.key)
    return
  }
  if (target?.closest('.more')) {
    const box = rowEl.querySelector('.more')?.getBoundingClientRect()
    if (box) showMenu(row, box.left, box.bottom + 2)
    return
  }
  const cross = target?.closest('.tab-close')
  if (cross && row.node.kind === 'tab') {
    const box = cross.getBoundingClientRect()
    closeTabRow(row.node, box.left, box.bottom + 2)
    return
  }
  if (target?.closest('.twistie, .tabs-fold') && row.expandable) {
    setState({ selectedKey: row.node.key })
    toggle(foldKey(row.node), !row.expanded)
    return
  }
  activate(row)
})

scrollEl.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  if (dragState) return
  const rowEl = event.target instanceof Element ? event.target.closest<HTMLElement>('.row') : null
  const row = rowFor(rowEl?.dataset.key)
  if (row) showMenu(row, event.clientX, event.clientY)
})

function clearDropIndicator(): void {
  pendingDrop?.rowEl?.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-create-group')
  pendingDrop?.rowEl?.querySelector('.drop-hint')?.remove()
  pendingDrop?.rowEl?.style.removeProperty('--drop-line-left')
  favSectionEl.classList.remove('drop-target')
  hiddenSectionEl.classList.remove('drop-target')
  projectsSectionEl.classList.remove('drop-remove')
  pendingDrop = null
}

function clearDrag(flush = true): void {
  clearDropIndicator()
  dragState?.sourceEl.classList.remove('dragging')
  dragChip?.remove()
  dragChip = null
  document.body.classList.remove('row-dragging')
  cancelAnimationFrame(autoscrollFrame)
  if (dragState?.revealedFavorites) {
    favSectionEl.classList.remove('drop-reveal')
    favSectionEl.hidden = true
  }
  if (dragState?.revealedHidden) {
    hiddenSectionEl.classList.remove('drop-reveal')
    hiddenSectionEl.hidden = true
  }
  dragState = null
  if (flush && renderDeferred) {
    const scroll = deferredScrollToSelected
    renderDeferred = false
    deferredScrollToSelected = false
    render(scroll)
  }
}

// Rows drag on pointer events, not HTML5 drag-and-drop: in Orca's <webview> guest the native drag image lags the cursor under load.
const DRAG_THRESHOLD = 4
const AUTOSCROLL_EDGE = 24
let pressed: { rowEl: HTMLElement; pointerId: number; x: number; y: number } | null = null
let dragChip: HTMLElement | null = null
let lastPointer = { x: 0, y: 0 }
let autoscrollFrame = 0

scrollEl.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.ctrlKey || dragState) return
  // A row's own buttons keep their click even if the pointer shakes.
  if (event.target instanceof Element && event.target.closest('button')) return
  const rowEl = event.target instanceof Element ? event.target.closest<HTMLElement>('.row[data-draggable="true"]') : null
  if (rowEl) pressed = { rowEl, pointerId: event.pointerId, x: event.clientX, y: event.clientY }
})

scrollEl.addEventListener('pointermove', (event) => {
  lastPointer = { x: event.clientX, y: event.clientY }
  // A release outside the panel sends no pointerup here; a move without the button ends the press or the drag.
  const buttonUp = (event.buttons & 1) === 0
  if (pressed && !dragState && event.pointerId === pressed.pointerId) {
    if (buttonUp) {
      pressed = null
      return
    }
    if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < DRAG_THRESHOLD) return
    const rowEl = pressed.rowEl
    pressed = null
    try {
      scrollEl.setPointerCapture(event.pointerId)
    } catch {
      return
    }
    if (!startDrag(rowEl)) {
      scrollEl.releasePointerCapture(event.pointerId)
      return
    }
    autoscrollFrame = requestAnimationFrame(autoscroll)
  }
  if (!dragState) return
  if (buttonUp) {
    clearDrag()
    return
  }
  if (dragChip) dragChip.style.transform = `translate(${event.clientX - 12}px, ${event.clientY - dragChip.offsetHeight / 2}px)`
  dragOver(event.clientX, event.clientY)
})

scrollEl.addEventListener('pointerup', (event) => {
  pressed = null
  if (!dragState) return
  swallowNextClick()
  drop(event.clientX, event.clientY)
})

scrollEl.addEventListener('pointercancel', () => {
  pressed = null
  clearDrag()
})

// pointerup runs before capture is lost, so a drop has already cleared dragState here.
scrollEl.addEventListener('lostpointercapture', () => {
  if (dragState) clearDrag()
})

for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, () => (pressed = null))
// Capture runs before the list's own pointerdown, so a stale press never outlives a new one.
window.addEventListener('pointerdown', () => (pressed = null), true)

// The wheel moves rows under a resting pointer; keep the drop target in step.
scrollEl.addEventListener('scroll', () => {
  if (dragState) dragOver(lastPointer.x, lastPointer.y)
})

window.addEventListener('blur', () => {
  pressed = null
  if (dragState) clearDrag()
})

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && dragState) clearDrag()
})

/** The click that follows a drop must not open the dragged row. */
function swallowNextClick(): void {
  const swallow = (event: Event): void => event.stopPropagation()
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
}

/** Native drag scrolled the list near its edges; keep that while the pointer rests there. */
function autoscroll(): void {
  if (!dragState) return
  const rect = scrollEl.getBoundingClientRect()
  const step =
    lastPointer.x < rect.left || lastPointer.x > rect.right
      ? 0
      : lastPointer.y < rect.top + AUTOSCROLL_EDGE
        ? -8
        : lastPointer.y > rect.bottom - AUTOSCROLL_EDGE
          ? 8
          : 0
  if (step !== 0) scrollEl.scrollTop += step
  autoscrollFrame = requestAnimationFrame(autoscroll)
}

function startDrag(rowEl: HTMLElement): boolean {
  // The tree may have re-rendered between the press and the move.
  if (!rowEl.isConnected) return false
  const key = rowEl?.dataset.key
  const section = rowEl?.dataset.dragSection as DragSection | undefined
  if (!key || (section !== 'favorites' && section !== 'projects' && section !== 'hidden')) return false
  const isProject = rowEl.dataset.dragProject === 'true'
  const isGroup = rowEl.dataset.dragGroup === 'true'
  const canFavorite = rowEl.dataset.canFavorite === 'true'
  const revealedFavorites = section === 'projects' && (isProject || isGroup) && canFavorite && Boolean(favSectionEl.hidden)
  if (revealedFavorites) {
    favSectionEl.hidden = false
    favSectionEl.classList.add('drop-reveal')
    favCount.textContent = '0'
    favChevron.replaceChildren(icon('chevron'))
    favListEl.hidden = true
  }
  const revealedHidden = section !== 'hidden' && (isProject || isGroup) && Boolean(hiddenSectionEl.hidden)
  if (revealedHidden) {
    hiddenSectionEl.hidden = false
    hiddenSectionEl.classList.add('drop-reveal')
    hiddenCount.textContent = '0'
    hiddenChevron.replaceChildren(icon('chevron'))
    hiddenStatusEl.replaceChildren()
    hiddenListEl.hidden = true
  }
  dragState = {
    key,
    container: rowEl.dataset.container ?? '',
    section,
    isProject,
    isGroup,
    canReorder: rowEl.dataset.canReorder === 'true',
    canFavorite,
    sourceEl: rowEl,
    revealedFavorites,
    revealedHidden
  }
  const chip = document.createElement('div')
  chip.className = 'drag-chip'
  const glyph = rowEl.querySelector('.glyph')?.cloneNode(true)
  const label = rowEl.querySelector('.label')?.cloneNode(true)
  if (glyph) chip.appendChild(glyph)
  if (label) chip.appendChild(label)
  document.body.appendChild(chip)
  dragChip = chip
  document.body.classList.add('row-dragging')
  rowEl.classList.add('dragging')
  return true
}

function dragOver(clientX: number, clientY: number): void {
  if (!dragState) return
  const target = document.elementFromPoint(clientX, clientY)
  if (!target || !scrollEl.contains(target)) {
    clearDropIndicator()
    return
  }
  const zone =
    favSectionEl.contains(target)
      ? 'favorites'
      : hiddenSectionEl.contains(target)
        ? 'hidden'
        : 'outside-favorites'
  const rowEl = target.closest<HTMLElement>('.row')
  const rowKey = rowEl?.dataset.key
  let targetRow: DropTargetInfo['row']
  if (rowEl && rowKey) {
    const rect = rowEl.getBoundingClientRect()
    const isGroup = rowEl.dataset.userGroup === 'true'
    const isProject = rowEl.dataset.dragProject === 'true'
    const expanded = rowEl.getAttribute('aria-expanded') === 'true'
    const band = dropBand(clientY - rect.top, rect.height)
    const inBottomQuarter = band === 'after'
    const inMiddleBand = band === 'middle'
    const intoGroup =
      dragState.isProject &&
      isGroup &&
      rowKey !== dragState.container &&
      // Favorites is always ordered by hand, so its edge bands insert around the group whatever Sort by says.
      ((zone === 'favorites' ? rowEl.dataset.canReorder === 'true' : dragState.canReorder)
        ? inMiddleBand
        : !(expanded && inBottomQuarter))
    targetRow = {
      key: rowKey,
      container: rowEl.dataset.container ?? '',
      canReorder: rowEl.dataset.canReorder === 'true',
      position: clientY < rect.top + rect.height / 2 ? 'before' : 'after',
      isProject,
      isGroup,
      expanded,
      intoGroup,
      inMiddleBand
    }
  }
  const action = resolveDropAction(dragState, { zone, row: targetRow })
  if (action.kind === 'none') {
    clearDropIndicator()
    return
  }
  if ((action.kind === 'add-to-group' && !action.position) || action.kind === 'create-group') {
    if (
      pendingDrop?.action.kind === action.kind &&
      (action.kind === 'create-group' || !('position' in pendingDrop.action && pendingDrop.action.position)) &&
      pendingDrop.rowEl === rowEl
    ) {
      return
    }
    clearDropIndicator()
    rowEl?.classList.add('drop-into')
    if (rowEl && showsCreateGroupHint(action)) {
      rowEl.classList.add('drop-create-group')
      const hint = document.createElement('span')
      hint.className = 'drop-hint'
      hint.append(icon('add'), 'New group')
      rowEl.appendChild(hint)
    }
    pendingDrop = { action, rowEl }
    return
  }
  if (
    action.kind === 'reorder-favorites' ||
    action.kind === 'reorder-projects' ||
    (action.kind === 'add-favorite' && action.position) ||
    (action.kind === 'add-to-group' && action.position) ||
    (action.kind === 'remove-from-group' && action.position)
  ) {
    if (
      pendingDrop?.action.kind === action.kind &&
      pendingDrop.rowEl === rowEl &&
      'position' in pendingDrop.action &&
      pendingDrop.action.position === action.position
    ) {
      return
    }
    const lineDepth = dropLineDepth(action, rows)
    clearDropIndicator()
    if (lineDepth !== null) {
      rowEl?.style.setProperty('--drop-line-left', `${rowLayout(lineDepth).pad}px`)
    }
    rowEl?.classList.add(action.position === 'before' ? 'drop-before' : 'drop-after')
    pendingDrop = { action, rowEl }
    return
  }
  if (action.kind === 'add-favorite') {
    if (pendingDrop?.action.kind === 'add-favorite' && !pendingDrop.action.position) return
    clearDropIndicator()
    favSectionEl.classList.add('drop-target')
    pendingDrop = { action, rowEl: null }
    return
  }
  if (action.kind === 'hide-project') {
    if (pendingDrop?.action.kind === 'hide-project') return
    clearDropIndicator()
    hiddenSectionEl.classList.add('drop-target')
    pendingDrop = { action, rowEl: null }
    return
  }
  if (pendingDrop?.action.kind === action.kind && pendingDrop.rowEl === null) return
  clearDropIndicator()
  projectsSectionEl.classList.add('drop-remove')
  pendingDrop = { action, rowEl: null }
}

function drop(clientX: number, clientY: number): void {
  if (!dragState) return
  const activeDrag = dragState
  const activeAction = pendingDrop?.action ?? null
  clearDrag(!activeAction || activeAction.kind === 'none')
  if (!activeAction || activeAction.kind === 'none') return
  if (activeAction.kind === 'add-favorite') {
    const nextFavorites = addFavorite(state.favorites, activeAction.key, activeAction.targetKey, activeAction.position)
    if (!isUserGroupKey(activeAction.key) && groupOfProject(state.groups, activeAction.key)) {
      const nextGroups = removeProjectFromGroup(state.groups, activeAction.key)
      setState({ favorites: nextFavorites, groups: nextGroups })
      orca.storage.set(FAVORITES_KEY, nextFavorites).catch(flash)
      orca.storage.set(GROUPS_STORAGE_KEY, nextGroups).catch(flash)
      return
    }
    setFavorites(nextFavorites)
    return
  }
  if (activeAction.kind === 'remove-favorite') {
    setFavorites(removeFavorite(state.favorites, activeAction.key))
    return
  }
  if (activeAction.kind === 'reorder-favorites') {
    setFavorites(reorderFavorites(state.favorites, activeAction.draggedKey, activeAction.targetKey, activeAction.position))
    return
  }
  if (activeAction.kind === 'hide-project') {
    hideProjectKey(activeAction.key)
    return
  }
  if (activeAction.kind === 'unhide-project') {
    unhideProjectKey(activeAction.key)
    return
  }
  if (activeAction.kind === 'create-group') {
    const targetRow = rowFor(activeAction.targetKey)
    if (targetRow && targetRow.node.kind === 'workspace') {
      showNewGroupForm(targetRow.node, clientX, clientY, activeAction.draggedKey)
    }
    return
  }
  if (activeAction.kind === 'add-to-group') {
    const groupId = groupIdFromKey(activeAction.groupKey)
    if (groupId) {
      // A group in Favorites shows group.projects in stored order, so keep the drop spot even when Sort by is not Manual.
      const placement =
        activeAction.position && (activeDrag.canReorder || state.favorites.includes(activeAction.groupKey))
          ? { position: activeAction.position, targetKey: activeAction.targetKey }
          : undefined
      const nextGroups = moveProjectToGroup(state.groups, activeAction.projectKey, groupId, placement)
      const nextFavorites = syncGroupKeys(state.favorites, nextGroups, activeAction.projectKey)
      let nextManualOrder = state.manualOrder
      if (activeDrag.canReorder && activeAction.position) {
        const groupChildren = rows
          .filter(
            (row) =>
              isProjectRow(row.node) &&
              !isFavoriteCopy(row.node.key) &&
              !isHiddenCopy(row.node.key) &&
              (row.parentKey ?? '') === activeAction.groupKey
          )
          .map((row) => row.node.key)
        const targetKey = activeAction.targetKey ?? groupChildren[0]
        const position = activeAction.targetKey ? activeAction.position : 'before'
        if (targetKey && groupChildren.includes(targetKey)) {
          const containerKeys = groupChildren.includes(activeAction.projectKey)
            ? groupChildren
            : [...groupChildren, activeAction.projectKey]
          nextManualOrder = {
            ...state.manualOrder,
            flat: reorderProjects(state.manualOrder.flat, containerKeys, activeAction.projectKey, targetKey, position)
          }
        }
      }
      const patch: Partial<State> = { groups: nextGroups }
      if (nextFavorites.length !== state.favorites.length) patch.favorites = nextFavorites
      if (nextManualOrder !== state.manualOrder) patch.manualOrder = nextManualOrder
      setState(patch)
      orca.storage.set(GROUPS_STORAGE_KEY, nextGroups).catch(flash)
      if (patch.favorites) orca.storage.set(FAVORITES_KEY, nextFavorites).catch(flash)
      if (patch.manualOrder) orca.storage.set(MANUAL_ORDER_KEY, nextManualOrder).catch(flash)
    }
    return
  }
  if (activeAction.kind === 'remove-from-group') {
    const nextGroups = removeProjectFromGroup(state.groups, activeAction.projectKey)
    const nextFavorites = syncGroupKeys(state.favorites, nextGroups)
    let nextManualOrder = state.manualOrder
    if (activeDrag.canReorder && activeAction.targetKey && activeAction.position) {
      const topKeys = rows
        .filter(
          (row) =>
            (isProjectRow(row.node) || (row.node.kind === 'group' && Boolean(row.node.userGroup))) &&
            !isFavoriteCopy(row.node.key) &&
            !isHiddenCopy(row.node.key) &&
            (row.parentKey ?? '') === ''
        )
        .map((row) => row.node.key)
      if (topKeys.includes(activeAction.targetKey)) {
        const containerKeys = topKeys.includes(activeAction.projectKey) ? topKeys : [...topKeys, activeAction.projectKey]
        nextManualOrder = {
          ...state.manualOrder,
          flat: reorderProjects(state.manualOrder.flat, containerKeys, activeAction.projectKey, activeAction.targetKey, activeAction.position)
        }
      }
    }
    const patch: Partial<State> = { groups: nextGroups }
    if (nextFavorites.length !== state.favorites.length) patch.favorites = nextFavorites
    if (nextManualOrder !== state.manualOrder) patch.manualOrder = nextManualOrder
    setState(patch)
    orca.storage.set(GROUPS_STORAGE_KEY, nextGroups).catch(flash)
    if (patch.favorites) orca.storage.set(FAVORITES_KEY, nextFavorites).catch(flash)
    if (patch.manualOrder) orca.storage.set(MANUAL_ORDER_KEY, nextManualOrder).catch(flash)
    return
  }
  const bucket = manualOrderBucket(state.display.group)
  const visibleContainerKeys = rows
    .filter(
      (row) =>
        ((row.node.kind === 'workspace' && !row.node.linked) || (row.node.kind === 'group' && Boolean(row.node.userGroup))) &&
        !isFavoriteCopy(row.node.key) &&
        !isHiddenCopy(row.node.key) &&
        (row.parentKey ?? '') === activeDrag.container
    )
    .map((row) => row.node.key)
  const nextBucket = reorderProjects(state.manualOrder[bucket], visibleContainerKeys, activeAction.draggedKey, activeAction.targetKey, activeAction.position)
  setManualOrder({ ...state.manualOrder, [bucket]: nextBucket })
}


const NAV_KEYS: Record<string, NavKey> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Home: 'home',
  End: 'end'
}

treeEl.addEventListener('keydown', (event) => {
  if (dragState) return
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
    activate(row)
  } else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
    event.preventDefault()
    const box = scrollEl.querySelector('.row.selected')?.getBoundingClientRect()
    showMenu(row, box ? box.left + 24 : 8, box ? box.bottom : 8)
  }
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
  if ((recordTitle(titles, event) && activeDisplay().detail === 'title') || paneChanged) render()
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
setInterval(pollTabs, TABS_POLL_MS)
setInterval(pollTree, STATUS_POLL_MS)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    refreshAges(scrollEl)
    void loadTabs()
    reloadOnLook()
  }
})
// A CSS animation starts when its element enters the DOM, so spinners on rows built at different times turn out of
// phase. Pinning every spinner to the timeline origin makes them all turn together, also after a row is moved.
document.addEventListener('animationstart', (event) => {
  if (event.animationName !== 'spin') return
  for (const animation of (event.target as Element).getAnimations()) {
    if (animation instanceof CSSAnimation && animation.animationName === 'spin') animation.startTime = 0
  }
})
document.documentElement.addEventListener('pointerenter', reloadOnLook)
window.addEventListener('focus', reloadOnLook)
orca.on('theme', () => {
  closePopover()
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
    flash(error)
  }
}

/** The tree from the last session. Orca stops an idle worker after 5 minutes, and a cold `tree.load` takes about 2 s. */
function cachedTree(stored: unknown): Partial<State> {
  const nodes = (stored as Partial<ProjectTree> | null)?.nodes
  return Array.isArray(nodes) ? { tree: { nodes }, treeSignature: signatureOf({ nodes }) } : {}
}

/** Reads the saved settings; Orca may refuse reads for a while after a burst of reloads, so each one is retried. */
async function loadSettings(): Promise<void> {
  setState({ settings: 'loading' })
  let loadedEarly = false
  const read = (key: string) => retry(() => orca.storage.get(key))
  try {
    const [stored, tree, sidebar, pluginFont, display, texts, manualOrder, storedFavorites, storedHidden, storedGroups, storedAgents] = await Promise.all([
      read(COLLAPSED_KEY),
      read(TREE_KEY),
      read(SIDEBAR_KEY),
      retry(readPluginFontCache),
      read(DISPLAY_KEY),
      read(TEXTS_KEY),
      read(MANUAL_ORDER_KEY),
      read(FAVORITES_KEY),
      read(HIDDEN_KEY),
      read(GROUPS_STORAGE_KEY),
      read(INSTALLED_AGENTS_KEY)
    ])
    // Before the cached tree is drawn: a later change of font would reflow every row.
    restorePluginFont(pluginFont)
    for (const [id, text] of parseTexts(texts)) if (!titles.has(id)) titles.set(id, text)
    sidebarLooks = parseLooks(sidebar)
    applySidebar()
    const cachedAgents = parseStoredAgents(storedAgents)
    loadedEarly = state.tree !== null
    setState({
      collapsed: parseCollapsed(stored),
      display: parseDisplay(display),
      manualOrder: parseManualOrder(manualOrder),
      favorites: parseFavorites(storedFavorites),
      hidden: parseHidden(storedHidden),
      groups: parseGroups(storedGroups),
      ...(cachedAgents ? { agents: cachedAgents } : {}),
      // A load that finished during the retries is newer than the cache.
      ...(state.tree ? {} : cachedTree(tree)),
      settings: 'ready'
    })
    // `reload` reveals only when the tree changes, and a fresh tree usually equals the cached one.
    // A reveal during the retries opened folders in the default collapsed set, which the stored one just replaced.
    if (state.currentWorkspaceId && (loadedEarly || !state.selectedKey)) reveal(state.currentWorkspaceId)
  } catch (error: unknown) {
    setState({ settings: { failed: errorText(error) } })
    return
  }
  // A load that finished while the settings were unknown skipped pruning; run it again.
  if (loadedEarly) reloadSoon()
}

async function start(): Promise<void> {
  render()
  // At once, beside the storage reads: the worker's answer is the slow part when the cache is empty.
  void syncPluginFont()
  await loadSettings()
  await Promise.all([loadAgents(), reload(), loadSidebar()])
}

void start()
