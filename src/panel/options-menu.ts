// The "Display options" window under the gear: drawn like Orca's "Workspace options" popover.
import { DENSITY_LABELS, DENSITY_MODES, DETAIL_LABELS, DETAIL_MODES, FOLDER_MARKS, FOLDER_MARK_LABELS, GROUP_LABELS, GROUP_MODES, GUIDE_LABELS, GUIDE_MODES, PROJECT_COLOR_LABELS, PROJECT_COLOR_MODES, SETTING_TITLES, SORT_LABELS, SORT_MODES, defaultSortDirection, hasSortDirection, type DensityMode, type DetailMode, type DisplayOptions, type FolderMark, type GroupMode, type GuideMode, type ProjectColorMode, type SortDirection, type SortMode, type TabsMode, type TimeMode } from './display'
import { el } from './dom'
import { icon, type IconName } from './icons'
import { closePopover } from './menu'
import { setTip } from './tooltip'

export type ProjectsMenuOptions = {
  group: GroupMode
  onGroup: (mode: GroupMode) => void
  folders: FolderMark
  onFolders: (mark: FolderMark) => void
  guides: GuideMode
  onGuides: (mode: GuideMode) => void
  sort: SortMenuOptions
}

export type OptionsMenuOptions = {
  detail: DetailMode
  onDetail: (mode: DetailMode) => void
  density: DensityMode
  onDensity: (mode: DensityMode) => void
  projectColor: ProjectColorMode
  onProjectColor: (mode: ProjectColorMode) => void
  time: TimeMode
  onTime: (mode: TimeMode) => void
  wave: TimeMode
  onWave: (mode: TimeMode) => void
  cacheTimer: TimeMode
  onCacheTimer: (mode: TimeMode) => void
  tabs: TabsMode
  onTabs: (mode: TabsMode) => void
  tabParts: Pick<DisplayOptions, TabPart>
  onTabPart: (patch: Partial<Pick<DisplayOptions, TabPart>>) => void
}

/** What the tab rows show, switched one by one while `Tabs` is on. */
const TAB_PARTS = [
  ['tabIcons', 'Icons before tab titles', 'fileImage'],
  ['terminalTabs', 'Terminals, also those with an agent', 'squareTerminal'],
  ['browserTabs', 'Browser pages', 'browser'],
  ['fileTabs', 'Files and diffs', 'file']
] as const
type TabPart = (typeof TAB_PARTS)[number][0]

type Labels<T extends string> = Record<T, { short: string; full: string }>

/** One titled row of segments, as Orca's "Group by": one choice, arrows move it, a click applies it. */
function segmented<T extends string>(title: string, values: readonly T[], labels: Labels<T>, selected: T, onPick: (value: T) => void): HTMLElement[] {
  const section = el('div', 'options-section')
  section.textContent = title
  const group = el('div', 'options-group')
  group.setAttribute('role', 'radiogroup')
  group.setAttribute('aria-label', title)

  const items = values.map((value) => {
    const item = el('button', 'segment')
    item.type = 'button'
    item.setAttribute('role', 'radio')
    item.setAttribute('aria-label', labels[value].full)
    setTip(item, labels[value].full)
    item.textContent = labels[value].short
    item.addEventListener('click', () => {
      onPick(value)
      mark(value)
    })
    return { value, item }
  })
  const mark = (picked: T): void => {
    for (const { value, item } of items) {
      item.setAttribute('aria-checked', String(value === picked))
      item.tabIndex = value === picked ? 0 : -1
      item.classList.toggle('on', value === picked)
    }
  }
  mark(selected)
  const current = items.find(({ value }) => value === selected)
  if (current) current.item.dataset.autofocus = ''
  group.append(...items.map(({ item }) => item))

  group.addEventListener('keydown', (event) => {
    const at = items.findIndex(({ item }) => item === document.activeElement)
    const go = (target: (typeof items)[number] | undefined): void => {
      if (!target) return
      target.item.focus()
      target.item.click()
      event.preventDefault()
    }
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        return go(items[Math.min(items.length - 1, at + 1)])
      case 'ArrowLeft':
      case 'ArrowUp':
        return go(items[Math.max(0, at - 1)])
    }
  })
  return [section, group]
}

/** One switch row, as Orca's Filters in "Workspace options": icon and label on the left, pill toggle on the right. */
function toggleRow(title: string, tip: string, glyph: IconName, checked: boolean, onToggle: (next: boolean) => void): HTMLElement {
  let on = checked
  const button = el('button', 'options-toggle')
  button.type = 'button'
  button.setAttribute('role', 'switch')
  setTip(button, tip)
  const main = el('span', 'options-toggle-main')
  const mark = el('span', 'options-toggle-icon')
  mark.appendChild(icon(glyph))
  const label = el('span', 'options-toggle-label')
  label.textContent = title
  main.append(mark, label)
  const track = el('span', 'switch')
  track.setAttribute('aria-hidden', 'true')
  track.appendChild(el('span', 'switch-thumb'))
  button.append(main, track)
  const sync = (): void => {
    button.setAttribute('aria-checked', String(on))
    button.classList.toggle('on', on)
  }
  sync()
  button.addEventListener('click', () => {
    on = !on
    sync()
    onToggle(on)
  })
  return button
}

function separator(): HTMLElement {
  const line = el('div', 'menu-separator')
  line.setAttribute('role', 'separator')
  return line
}

function popover(name: string, ...children: HTMLElement[]): HTMLElement {
  const root = el('div', 'menu options')
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', name)
  const title = el('div', 'options-title')
  title.textContent = name
  root.append(title, ...children)
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return
    // Tab walks the window's controls and closes it only when it would leave.
    const stops = [...root.querySelectorAll('button')].filter((button) => button.tabIndex >= 0 && !button.disabled && button.offsetParent)
    // Arrows can focus an item that is not a stop itself, so compare positions, not the end stops.
    const active = document.activeElement as Element
    const ahead = event.shiftKey ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING
    if (!stops.some((stop) => stop.compareDocumentPosition(active) & ahead)) closePopover()
  })
  return root
}

export function buildOptionsMenu(options: OptionsMenuOptions): HTMLElement {
  const tabParts = el('div', 'options-nested')
  tabParts.hidden = options.tabs !== 'show'
  tabParts.append(
    ...TAB_PARTS.map(([key, tip, glyph]) =>
      toggleRow(SETTING_TITLES[key], tip, glyph, options.tabParts[key] === 'show', (on) => options.onTabPart({ [key]: on ? 'show' : 'hide' }))
    )
  )
  return popover(
    'Display options',
    ...segmented(SETTING_TITLES.density, DENSITY_MODES, DENSITY_LABELS, options.density, options.onDensity),
    ...segmented(SETTING_TITLES.detail, DETAIL_MODES, DETAIL_LABELS, options.detail, options.onDetail),
    ...segmented(SETTING_TITLES.projectColor, PROJECT_COLOR_MODES, PROJECT_COLOR_LABELS, options.projectColor, options.onProjectColor),
    toggleRow(SETTING_TITLES.time, 'Time since last activity', 'clock', options.time === 'show', (on) => options.onTime(on ? 'show' : 'hide')),
    toggleRow(SETTING_TITLES.wave, 'Wave over the name while its agent works', 'sparkles', options.wave === 'show', (on) => options.onWave(on ? 'show' : 'hide')),
    toggleRow(SETTING_TITLES.cacheTimer, 'Claude prompt cache about to run out', 'timer', options.cacheTimer === 'show', (on) => options.onCacheTimer(on ? 'show' : 'hide')),
    separator(),
    toggleRow(SETTING_TITLES.tabs, 'Open tabs under each workspace', 'appWindow', options.tabs === 'show', (on) => {
      tabParts.hidden = !on
      options.onTabs(on ? 'show' : 'hide')
    }),
    tabParts
  )
}

/** The window under the `Projects` header's settings button: grouping and sorting. */
export function buildProjectsMenu(options: ProjectsMenuOptions): HTMLElement {
  // The folder marks and tree guides describe the folder tree, so they show only while it is drawn.
  const folderOptions = el('div', 'options-folder')
  folderOptions.hidden = options.group !== 'folder'
  folderOptions.append(
    ...segmented(SETTING_TITLES.folders, FOLDER_MARKS, FOLDER_MARK_LABELS, options.folders, options.onFolders),
    ...segmented(SETTING_TITLES.guides, GUIDE_MODES, GUIDE_LABELS, options.guides, options.onGuides)
  )
  // `Reset manual order` depends on the grouping, so the sort list is refreshed when that changes.
  const sort = sortSection(options.sort)
  return popover(
    'Project settings',
    ...segmented(SETTING_TITLES.group, GROUP_MODES, GROUP_LABELS, options.group, (mode) => {
      folderOptions.hidden = mode !== 'folder'
      options.onGroup(mode)
      sort.sync()
    }),
    folderOptions,
    separator(),
    sort.element
  )
}

export type SortMenuOptions = {
  sort: SortMode
  dir: SortDirection
  canReset: () => boolean
  onPick: (sort: SortMode, dir: SortDirection) => void
  onReset: () => void
}

/** The `Sort by` list: picking an inactive mode applies its default order; clicking the active one reverses it. */
function sortSection(options: SortMenuOptions): { element: HTMLElement; sync: () => void } {
  let currentSort = options.sort
  let currentDir = options.dir
  const root = el('div', 'options-sort')
  root.setAttribute('role', 'menu')
  root.setAttribute('aria-label', 'Sort by')
  const heading = el('div', 'options-section')
  heading.textContent = 'Sort by'
  root.appendChild(heading)

  const items = SORT_MODES.map((mode) => {
    const button = el('button', 'menu-item')
    button.type = 'button'
    button.setAttribute('role', 'menuitemradio')
    const radio = el('span', 'sort-radio')
    radio.setAttribute('aria-hidden', 'true')
    const label = el('span', 'launch-label')
    label.textContent = SORT_LABELS[mode]
    button.append(radio, label)
    button.addEventListener('click', () => {
      if (mode === currentSort) {
        if (!hasSortDirection(mode)) return
        currentDir = currentDir === 'asc' ? 'desc' : 'asc'
      } else {
        currentSort = mode
        currentDir = defaultSortDirection(mode)
      }
      sync()
      options.onPick(currentSort, currentDir)
    })
    root.appendChild(button)
    return { mode, button, radio, label }
  })

  const resetButton = el('button', 'menu-item')
  resetButton.type = 'button'
  resetButton.tabIndex = -1
  resetButton.setAttribute('role', 'menuitem')
  const resetIcon = el('span', 'sort-radio')
  resetIcon.setAttribute('aria-hidden', 'true')
  resetIcon.appendChild(icon('reset'))
  const resetLabel = el('span', 'launch-label')
  resetLabel.textContent = 'Reset manual order'
  resetButton.append(resetIcon, resetLabel)
  resetButton.addEventListener('click', () => {
    options.onReset()
    sync()
  })
  root.append(separator(), resetButton)

  const sync = (): void => {
    for (const { mode, button, radio, label } of items) {
      const active = mode === currentSort
      button.setAttribute('aria-checked', String(active))
      button.tabIndex = active ? 0 : -1
      radio.classList.toggle('on', active)
      button.replaceChildren(...(active && hasSortDirection(mode) ? [radio, label, icon(currentDir === 'asc' ? 'arrowUp' : 'arrowDown')] : [radio, label]))
    }
    resetButton.disabled = !options.canReset()
  }
  sync()
  root.addEventListener('keydown', (event) => {
    const focusable = [...items.map(({ button }) => button), ...(resetButton.disabled ? [] : [resetButton])]
    const at = focusable.findIndex((button) => button === document.activeElement)
    const go = (index: number): void => {
      focusable[(index + focusable.length) % focusable.length].focus()
      event.preventDefault()
    }
    if (event.key === 'ArrowDown') go(at + 1)
    else if (event.key === 'ArrowUp') go(at - 1)
  })
  return { element: root, sync }
}
