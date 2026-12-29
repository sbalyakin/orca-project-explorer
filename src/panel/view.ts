// Draws rows into the tree element. Text only ever goes in through textContent.
import { isOpenable, isProjectFolder, type AgentText, type Attention, type TabKind, type TreeNode, type WorkspaceNode } from '../types'
import { cacheClock, longAge, shortAge } from './age'
import { agentLabel } from './agents'
import { detailFor, type DetailMode, type FolderMark, type GuideMode, type ProjectColorMode } from './display'
import { classifyDraggable, dragContainer } from './drag-drop'
import { canonicalKey, isInFavoriteGroup } from './favorites'
import { groupPaint, projectPaint, type GroupPaint } from './group-color'
import { hasRowActions, isHiddenCopy } from './hidden'
import { agentIcon, browserIcon, icon, imageIcon, projectIcon, runningIcon, terminalIcon, type IconName } from './icons'
import { fileTypeIcon } from './file-type-icons'
import { rowLayout } from './layout'
import { isCurrentRow, isInChosen, isInCurrentCard, latestActiveAt, matchRowKeys, isUnreadRow, rowDescription, rowMarksChanged, rowRenderKey, sectionCount, type Row, type RowMarks } from './rows'
import { isChosen } from './selection'
import { runningText, type RowNode, type TabNode } from './tab-rows'
import { setRichTip, setTip } from './tooltip'

export type ViewState = RowMarks & {
  /** What follows a row's name, and what the agents say, which it may come from. */
  detailMode: DetailMode
  /** What marks a folder: its arrow, its icon, both or neither. A hidden mark leaves no cell, so the name moves left. */
  folderMark: FolderMark
  /** Vertical lines through the indent of each ancestor level. */
  guides: GuideMode
  /** What shows a project's colour besides its icon (`Display options`, `Project colour`). */
  projectColor: ProjectColorMode
  /** The age at the right of a workspace row (`Display options`, `Time`). */
  showTime: boolean
  /** The wave over a working row's name (`Display options`, `Activity animation`). */
  showWave: boolean
  /** The prompt cache timer (`Display options`, `Cache timer`). */
  showCacheTimer: boolean
  /** The icon before a tab's title (`Display options`, `Tab icons`); hidden, it leaves no cell. */
  showTabIcons: boolean
  /** True in `Sort by: Manual` when no filter is active: project rows can be dragged within their container. */
  draggable: boolean
  /** Canonical keys of favorited projects and worktrees. */
  favorites: ReadonlySet<string>
  /** True when no filter is active: items inside the Favorites section can be reordered by drag-and-drop. */
  favoritesDraggable: boolean
  /** True when no filter is active: projects can be dragged to/from the Hidden section. */
  hiddenDraggable: boolean
  /** True when Group by is None and no filter is active: projects can be dragged into/out of groups. */
  groupsDraggable?: boolean
  titles: ReadonlyMap<string, AgentText>
}

function glyphName(node: TreeNode, expanded: boolean): 'folder' | 'folderOpen' | 'group' | 'repo' | 'branch' | 'home' {
  if (node.kind === 'group') return node.userGroup ? 'group' : expanded ? 'folderOpen' : 'folder'
  if (node.primary) return 'home'
  return node.linked ? 'branch' : 'repo'
}

const TAB_ICONS: Record<Exclude<TabKind, 'terminal' | 'browser' | 'file'>, IconName> = { chat: 'chat', other: 'appWindow' }

/** The mark before a row's name. */
function glyphFor(node: RowNode, expanded: boolean): Element {
  if (node.kind === 'tab') {
    const { kind, agent, favicon } = node.tab
    if (kind === 'terminal') return terminalIcon()
    if (kind === 'browser') return browserIcon(favicon)
    if (node.tab.diff) return icon('diff')
    if (node.tab.fileIcon) return imageIcon(node.tab.fileIcon, icon(fileTypeIcon(node.tab.title)))
    if (kind === 'file') return icon(fileTypeIcon(node.tab.title))
    return kind === 'chat' && agent ? agentIcon(agent, agentLabel(agent)) : icon(TAB_ICONS[kind])
  }
  return node.kind === 'workspace' && (!node.linked || node.projectLabel !== undefined) ? projectIcon(node.icon, node.color) : icon(glyphName(node, expanded))
}

/** The full title, which the row may cut off, and the agent's last reply. */
function buildTabTooltip(node: TabNode): HTMLElement {
  const card = document.createElement('div')
  card.className = 'tip-card tip-tab'
  const head = document.createElement('div')
  head.className = 'tip-head'
  const glyph = document.createElement('span')
  glyph.className = 'glyph'
  glyph.appendChild(glyphFor(node, false))
  const name = document.createElement('span')
  name.className = 'tip-name'
  name.textContent = node.label
  head.append(glyph, name)
  card.appendChild(head)
  if (node.running) {
    const running = document.createElement('div')
    running.className = 'tip-message'
    running.textContent = runningText(node.running)
    card.appendChild(running)
  }
  if (node.message) appendReply(card, undefined, node.message, node.activeAt)
  return card
}

/** The bottom of a tooltip: what the agent said last, and when. */
function appendReply(card: HTMLElement, titleText: string | undefined, messageText: string, at: number | undefined): void {
  const sep = document.createElement('div')
  sep.className = 'tip-sep'
  card.appendChild(sep)
  if (titleText) {
    const title = document.createElement('div')
    title.className = 'tip-title'
    title.textContent = titleText
    card.appendChild(title)
  }
  const message = document.createElement('div')
  message.className = 'tip-message'
  message.textContent = messageText
  card.appendChild(message)
  if (at) {
    const time = document.createElement('div')
    time.className = 'tip-time'
    time.textContent = longAge(at, Date.now())
    card.appendChild(time)
  }
}

function buildRowTooltip(node: WorkspaceNode, titles: ViewState['titles']): HTMLElement {
  const card = document.createElement('div')
  card.className = 'tip-card'

  const head = document.createElement('div')
  head.className = 'tip-head'
  const glyph = document.createElement('span')
  glyph.className = 'glyph'
  glyph.appendChild(glyphFor(node, false))
  const name = document.createElement('span')
  name.className = 'tip-name'
  name.textContent = node.label
  head.append(glyph, name)
  card.appendChild(head)

  const text = titles.get(node.workspaceId)
  const tabCount = (node.terminals ?? 0) + (text?.chats ?? 0)
  if (node.detail || tabCount > 0) {
    const meta = document.createElement('div')
    meta.className = 'tip-meta'
    if (node.detail) {
      const branch = document.createElement('span')
      branch.className = 'tip-branch'
      branch.appendChild(icon('branch'))
      const branchText = document.createElement('span')
      branchText.className = 'tip-branch-name'
      branchText.textContent = node.detail
      branch.appendChild(branchText)
      meta.appendChild(branch)
    }
    if (node.detail && tabCount > 0) {
      const sep = document.createElement('span')
      sep.className = 'tip-dot'
      sep.textContent = '·'
      meta.appendChild(sep)
    }
    if (tabCount > 0) {
      const tabs = document.createElement('span')
      tabs.className = 'tip-tabs'
      tabs.textContent = tabCount === 1 ? '1 tab' : `${tabCount} tabs`
      meta.appendChild(tabs)
    }
    card.appendChild(meta)
  }

  if (node.projectLabel) {
    const project = document.createElement('div')
    project.className = 'tip-folder'
    project.textContent = node.projectLabel
    card.appendChild(project)
  }

  if (node.folder) {
    const folder = document.createElement('div')
    folder.className = 'tip-folder'
    folder.textContent = node.folder
    card.appendChild(folder)
  }

  if (text?.message) appendReply(card, text.title, text.message, text.messageAt)
  return card
}

const renderedKeys = new WeakMap<Element, string>()

function setRowMarks(el: Element, { node }: Row, state: RowMarks): void {
  // A selection or menu change can update the element without going through renderRows.
  renderedKeys.delete(el)
  const chosen = isChosen(node, state.chosen)
  // The row of the keys is told by `aria-activedescendant`.
  el.setAttribute('aria-selected', String(chosen))
  el.classList.toggle('chosen', chosen)
  el.classList.toggle('in-chosen', isInChosen(node, state.chosen))
  el.classList.toggle('selected', node.key === state.selectedKey)
  el.classList.toggle('menu-target', node.key === state.menuKey)
  el.classList.toggle(node.kind === 'tab' ? 'current-tab' : 'current', isCurrentRow(node, state.currentWorkspaceId))
  el.classList.toggle('in-current', isInCurrentCard(node, state.currentWorkspaceId))
}

export function refreshRowMarks(container: HTMLElement, rows: readonly Row[], before: RowMarks, after: RowMarks): void {
  // Both lists run through Favorites, Projects and Hidden in display order.
  const elements = container.getElementsByClassName('row')
  rows.forEach((row, index) => {
    if (rowMarksChanged(row.node, before, after)) setRowMarks(elements[index], row, after)
  })
}

/**
 * Lights the whole group, a workspace and its tabs, of the row under the pointer and of the menu's row.
 * Not in CSS: `:has(~ …:hover)` over sibling rows costs every pointer move time quadratic in their number (docs/timing.md).
 */
export function lightGroups(container: HTMLElement): void {
  const lit = new Set<Element>()
  for (const row of container.querySelectorAll('.row:is(:hover, .menu-target)')) {
    let head = row
    while (head.classList.contains('tab') && head.previousElementSibling) head = head.previousElementSibling
    lit.add(head)
    for (let tab = head.nextElementSibling; tab?.classList.contains('tab'); tab = tab.nextElementSibling) lit.add(tab)
  }
  for (const row of container.querySelectorAll('.row.lit')) if (!lit.has(row)) row.classList.remove('lit')
  for (const row of lit) row.classList.add('lit')
}

function renderRow(row: Row, state: ViewState, isFav: boolean): HTMLElement {
  const { node } = row
  const el = document.createElement('div')
  el.className = `row ${node.kind}`
  el.dataset.key = node.key
  el.dataset.container = row.parentKey ?? ''
  const isUserGroup = node.kind === 'group' && Boolean(node.userGroup)
  if (isUserGroup) {
    el.classList.add('user-group')
    el.dataset.userGroup = 'true'
  }
  const dragMeta = node.kind === 'tab' ? null : classifyDraggable(node, row.depth, {
    manualReorder: state.draggable,
    favoritesEnabled: state.favoritesDraggable,
    hiddenEnabled: state.hiddenDraggable,
    groupsEnabled: state.groupsDraggable
  })
  if (dragMeta) {
    el.dataset.draggable = 'true'
    el.dataset.dragSection = dragMeta.section
    el.dataset.dragProject = dragMeta.isProject ? 'true' : 'false'
    el.dataset.dragGroup = dragMeta.isGroup ? 'true' : 'false'
    el.dataset.canReorder = dragMeta.canReorder ? 'true' : 'false'
    el.dataset.canFavorite = dragMeta.canFavorite ? 'true' : 'false'
    el.dataset.container = dragContainer(dragMeta, row.depth, row.parentKey)
  }
  el.setAttribute('role', 'treeitem')
  el.setAttribute('aria-level', String(row.depth + 1))
  setRowMarks(el, row, state)
  if (row.expandable) el.setAttribute('aria-expanded', String(row.expanded))
  if (isUnreadRow(row)) el.classList.add('unread')
  // The block of tabs starts level with its workspace's own icon.
  const layout = rowLayout(node.kind === 'tab' ? row.depth - 1 : row.depth)
  el.style.paddingLeft = `${layout.pad}px`
  el.style.setProperty('--row-pad', `${layout.pad}px`)
  if (state.guides !== 'none') {
    // One line per ancestor level, centred under that ancestor's first mark; rows touch, so the lines join up.
    for (const left of layout.guides) {
      const guide = document.createElement('span')
      guide.className = `guide ${state.guides}`
      guide.style.left = `${left}px`
      el.appendChild(guide)
    }
  }
  const ofProject = state.projectColor === 'icon' ? null : projectPaint(row.projectColor)
  if (ofProject && state.projectColor !== 'name') {
    const mark = document.createElement('span')
    mark.className = `project-${state.projectColor}`
    mark.style.backgroundColor = ofProject.icon
    el.appendChild(mark)
  }
  const namePaint = state.projectColor === 'name' ? ofProject : null
  if (node.kind === 'tab') {
    if (node.tab.color) {
      const flag = document.createElement('span')
      flag.className = 'tab-flag'
      flag.style.backgroundColor = node.tab.color
      el.appendChild(flag)
    }
    // Last of the drawn layers: the style indents what follows it.
    const panel = document.createElement('span')
    panel.className = 'tab-panel'
    el.appendChild(panel)
  }
  const description = rowDescription(row)
  // A reused row must not keep a previous tree alive via the view state.
  const { titles } = state
  if (node.kind === 'tab') setRichTip(el, () => buildTabTooltip(node))
  else if (isOpenable(node)) setRichTip(el, () => buildRowTooltip(node, titles))
  else setTip(el, description)
  el.setAttribute('aria-label', description)

  const twistie = document.createElement('span')
  twistie.className = row.expandable ? `twistie${row.expanded ? ' open' : ''}` : 'twistie'
  const isFolder = node.kind === 'group' && !isUserGroup
  const showArrow = !isFolder || state.folderMark === 'arrows' || state.folderMark === 'both'
  const showGlyph = node.kind === 'tab' ? state.showTabIcons : !isFolder || state.folderMark === 'icons' || state.folderMark === 'both'
  if (row.expandable && showArrow) twistie.appendChild(icon('chevron'))
  const glyph = document.createElement('span')
  glyph.className = 'glyph'
  glyph.appendChild(glyphFor(node, row.expanded))
  const label = document.createElement('span')
  label.className = 'label'
  label.textContent = node.label
  // Inline on the glyph and label themselves, so the drag chip, which clones both, keeps the colour.
  const paint = isUserGroup && node.kind === 'group' ? groupPaint(node.color) : null
  if (paint) {
    glyph.style.color = paint.icon
    label.classList.add('group-colored')
    label.style.setProperty('--group-name-light', paint.nameLight)
    label.style.setProperty('--group-name-dark', paint.nameDark)
  }
  // Only the project's own row: a worktree's label is the name of a workspace.
  if (namePaint && node.kind === 'workspace' && !node.linked) paintProjectName(label, namePaint)
  if (node.kind === 'group' && node.section) {
    el.classList.add('section')
    // A status section reads `title count chevron`; it has no folder mark and no status of its own.
    const count = document.createElement('span')
    count.className = 'section-count'
    count.textContent = String(sectionCount(node))
    const chevron = document.createElement('span')
    chevron.className = 'worktrees-mark'
    chevron.appendChild(icon(row.expanded ? 'chevronDown' : 'chevron'))
    const rest = document.createElement('span')
    rest.className = 'spacer'
    el.append(label, count, chevron, rest)
    return el
  }
  if (state.showWave && row.attention === 'working') label.replaceChildren(waveText(node.label))
  // A folder drops the cells it does not show; a user group and a workspace never have an arrow cell.
  el.append(...(isFolder && showArrow ? [twistie] : []), ...(showGlyph ? [glyph] : []))
  if (node.kind !== 'tab' && isOpenable(node)) {
    // Baseline-align name and detail together while the row itself stays vertically centred on its icon.
    const text = document.createElement('span')
    text.className = 'row-text'
    text.appendChild(label)
    // The row opens its workspace, so its tabs fold by this mark alone.
    if (row.expandable) text.appendChild(foldMark('worktrees-mark tabs-fold', row.expanded ? 'tabsOpen' : 'tabsFolded'))
    const baseDetail = detailFor(node, state.detailMode, state.titles)
    const detailText = node.projectLabel ? (baseDetail ? `${node.projectLabel} · ${baseDetail}` : node.projectLabel) : baseDetail
    if (detailText) {
      const detail = document.createElement('span')
      detail.className = 'detail'
      detail.textContent = detailText
      if (namePaint && node.projectLabel) {
        const project = document.createElement('span')
        project.textContent = node.projectLabel
        paintProjectName(project, namePaint)
        detail.replaceChildren(project, detailText.slice(node.projectLabel.length))
      }
      text.appendChild(detail)
    } else {
      const spacer = document.createElement('span')
      spacer.className = 'spacer'
      text.appendChild(spacer)
    }
    el.appendChild(text)
  } else {
    if (node.kind === 'tab') {
      // As on Orca's own tab: after the agent's icon, before the title.
      for (const name of [node.tab.pinned && 'pin', node.tab.forked && 'fork'] as const) {
        if (!name) continue
        const mark = icon(name)
        mark.classList.add('tab-mark')
        el.appendChild(mark)
      }
    }
    el.appendChild(label)
    if (node.kind === 'tab' && node.tab.git) {
      // The letter and the colour of the name, as on Orca's tab.
      el.classList.add(`git-${node.tab.git}`)
      const mark = document.createElement('span')
      mark.className = 'git-mark'
      mark.textContent = node.tab.git
      el.appendChild(mark)
    }
    // A project with worktrees or a user group says so right after its name: a chevron down when open, right when folded.
    if (node.kind !== 'tab' && (isProjectFolder(node) || isUserGroup)) el.appendChild(foldMark('worktrees-mark', row.expanded ? 'chevronDown' : 'chevron'))
    const spacer = document.createElement('span')
    spacer.className = 'spacer'
    el.appendChild(spacer)
  }

  // A tab's cross, status mark and age share one cell at the right, so hover swaps them and moves nothing.
  const end = node.kind === 'tab' ? document.createElement('span') : el
  if (node.kind === 'tab' ? node.close !== 'never' : hasRowActions(node)) end.appendChild(actionSlot(row, isFav))
  const activeAt = node.kind === 'tab' ? node.activeAt : isUserGroup ? latestActiveAt(node) : isOpenable(node) ? node.activeAt : undefined
  const cacheEndsAt = node.kind === 'tab' ? node.tab.cacheEndsAt : row.cacheEndsAt
  if (state.showCacheTimer && cacheEndsAt) el.appendChild(cacheMark(cacheEndsAt))
  // The status (a row's own, or what a folded row sums up) takes the place of the age.
  if (row.attention !== 'none' || (node.kind === 'tab' && node.running)) {
    const status = document.createElement('span')
    status.className = node.kind === 'tab' ? 'tab-status' : 'status'
    status.appendChild(row.attention !== 'none' ? createStatusMark(row.attention) : runningIcon())
    end.appendChild(status)
  } else if (node.kind === 'tab' && node.tab.unsaved) {
    const dot = document.createElement('span')
    dot.className = 'unsaved-dot'
    end.appendChild(dot)
  } else if (state.showTime && activeAt) {
    const age = document.createElement('span')
    age.className = 'age'
    age.dataset.at = String(activeAt)
    age.textContent = shortAge(activeAt, Date.now())
    end.appendChild(age)
  }
  if (end !== el && end.hasChildNodes()) {
    end.className = 'tab-end'
    el.appendChild(end)
  }
  return el
}

function paintProjectName(name: HTMLElement, paint: GroupPaint): void {
  name.classList.add('project-colored')
  name.style.setProperty('--project-name-light', paint.nameLight)
  name.style.setProperty('--project-name-dark', paint.nameDark)
}

/** The name of a working row, in the layers its wave needs (`.wave` in style.ts). */
function waveText(text: string): HTMLElement {
  const [clip, wave, still] = ['wave-clip', 'wave', 'wave-text'].map((className) => {
    const layer = document.createElement('span')
    layer.className = className
    return layer
  })
  still.textContent = text
  wave.appendChild(still)
  clip.appendChild(wave)
  return clip
}

function foldMark(className: string, name: IconName): HTMLElement {
  const mark = document.createElement('span')
  mark.className = className
  mark.appendChild(icon(name))
  return mark
}

function actionSlot({ node, parentKey }: Row, isFav: boolean): HTMLElement {
  const slot = document.createElement('span')
  slot.className = 'slot'
  if (node.kind !== 'tab' && !isHiddenCopy(node.key) && !isInFavoriteGroup(parentKey)) {
    const fav = document.createElement('button')
    fav.type = 'button'
    fav.className = isFav ? 'tool fav active' : 'tool fav'
    const favLabel = isFav ? 'Remove from Favorites' : 'Add to Favorites'
    setTip(fav, favLabel)
    fav.setAttribute('aria-label', favLabel)
    fav.tabIndex = -1
    fav.appendChild(icon('star'))
    slot.append(fav)
  }
  // A tab closes right from its row; its menu opens by right click.
  const [className, actionLabel, iconName] = node.kind === 'tab' ? (['tool tab-close', 'Close tab', 'close'] as const) : (['tool more', 'More actions', 'more'] as const)
  const action = document.createElement('button')
  action.type = 'button'
  action.className = className
  setTip(action, actionLabel)
  action.setAttribute('aria-label', actionLabel)
  action.tabIndex = -1
  action.appendChild(icon(iconName))
  slot.append(action)
  return slot
}

/** Re-reads the clock for every shown age without rebuilding rows, so a row under the pointer keeps its hover. */
export function refreshAges(container: HTMLElement, now = Date.now()): void {
  for (const age of container.querySelectorAll<HTMLElement>('.age')) {
    const text = shortAge(Number(age.dataset.at), now)
    if (age.textContent !== text) age.textContent = text
  }
}

/** The prompt cache timer of a row; `tickCacheTimers` keeps it up to date. */
function cacheMark(endsAt: number): HTMLElement {
  const mark = document.createElement('span')
  mark.dataset.ends = String(endsAt)
  mark.setAttribute('role', 'img')
  mark.append(icon('timer'), document.createElement('span'))
  paintCacheMark(mark, Date.now())
  return mark
}

function paintCacheMark(mark: HTMLElement, now: number): void {
  const { state, text } = cacheClock(Number(mark.dataset.ends), now)
  const className = `cache ${state}`
  if (mark.className === className && mark.lastElementChild!.textContent === text) return
  mark.className = className
  mark.lastElementChild!.textContent = text
  const words = state === 'expired' ? 'The next message will re-send the full context as uncached tokens' : `Prompt cache expires in ${text}`
  setTip(mark, words)
  mark.setAttribute('aria-label', words)
}

export function tickCacheTimers(container: HTMLElement, now = Date.now()): void {
  for (const mark of container.querySelectorAll<HTMLElement>('.cache')) paintCacheMark(mark, now)
}

/** Builds the attention indicator (icon or dot) used on project/workspace rows and collapsed section headers. */
export function createStatusMark(attention: Attention): Element {
  if (attention === 'permission') {
    const mark = icon('permission')
    mark.classList.add('permission-mark')
    return mark
  }
  if (attention === 'failed') {
    const mark = icon('failed')
    mark.classList.add('failed-mark')
    return mark
  }
  if (attention === 'monitoring') {
    const pulse = icon('monitoring')
    pulse.classList.add('monitoring-mark')
    return pulse
  }
  const dot = document.createElement('span')
  dot.className = `dot ${attention}`
  return dot
}

export function renderRows(container: HTMLElement, rows: readonly Row[], state: ViewState, idPrefix = 'row'): void {
  const previous = Array.from(container.children)
  const isFavorite = (row: Row) => state.favorites.has(canonicalKey(row.node.key))
  const keys = rows.map((row) => rowRenderKey(row, state, isFavorite(row)))
  const { reuse, remove } = matchRowKeys(previous.map((el) => renderedKeys.get(el)), keys)
  const hoveredKey = container.querySelector<HTMLElement>('.row:hover')?.dataset.key
  // Remove folded children first so the rows below them stay in place in the DOM.
  for (const index of remove) previous[index].remove()
  let cursor = container.firstElementChild
  for (const [index, row] of rows.entries()) {
    const oldIndex = reuse[index]
    const el = oldIndex === -1 ? renderRow(row, state, isFavorite(row)) : previous[oldIndex]
    if (oldIndex === -1) renderedKeys.set(el, keys[index])
    if (oldIndex === -1 && row.node.key === hoveredKey) {
      // Rebuilt under the pointer: its fold button was already shown, so it must not fade in again.
      el.classList.add('rebuilt')
      el.addEventListener('pointerleave', () => el.classList.remove('rebuilt'), { once: true })
    }
    if (oldIndex !== index) el.id = `${idPrefix}-${index}`
    if (el === cursor) cursor = cursor.nextElementSibling
    else container.insertBefore(el, cursor)
  }
}

export function renderMessage(container: HTMLElement, text: string, isError = false): void {
  const message = document.createElement('div')
  message.className = isError ? 'message error' : 'message'
  message.textContent = text
  container.replaceChildren(message)
}
