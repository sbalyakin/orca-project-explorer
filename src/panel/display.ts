// What a row shows after its name. Pure: the choice, its stored form and the text it gives.
import { isProjectFolder, type AgentText, type TreeNode } from '../types'

export const DETAIL_MODES = ['none', 'branch', 'title', 'message'] as const
export type DetailMode = (typeof DETAIL_MODES)[number]

export const DEFAULT_DETAIL: DetailMode = 'branch'

/** The short words on the segments, and the full ones for screen readers and tooltips. */
export const DETAIL_LABELS: Record<DetailMode, { short: string; full: string }> = {
  none: { short: 'None', full: 'Nothing' },
  branch: { short: 'Branch', full: 'Git branch' },
  title: { short: 'Title', full: 'Latest agent title' },
  message: { short: 'Message', full: 'Last agent message' }
}

export const FOLDER_MARKS = ['none', 'arrows', 'icons', 'both'] as const
export type FolderMark = (typeof FOLDER_MARKS)[number]

export const DEFAULT_FOLDER_MARK: FolderMark = 'arrows'

export const FOLDER_MARK_LABELS: Record<FolderMark, { short: string; full: string }> = {
  none: { short: 'None', full: 'Neither arrows nor icons' },
  arrows: { short: 'Arrows', full: 'Arrows only' },
  icons: { short: 'Icons', full: 'Folder icons only' },
  both: { short: 'Both', full: 'Arrows and folder icons' }
}

export const GUIDE_MODES = ['none', 'subtle', 'visible'] as const
export type GuideMode = (typeof GUIDE_MODES)[number]

export const DEFAULT_GUIDES: GuideMode = 'none'

export const GUIDE_LABELS: Record<GuideMode, { short: string; full: string }> = {
  none: { short: 'None', full: 'No tree guides' },
  subtle: { short: 'Subtle', full: 'Barely visible tree guides' },
  visible: { short: 'Visible', full: 'Visible tree guides' }
}

export const DENSITY_MODES = ['compact', 'comfort', 'spacious'] as const
export type DensityMode = (typeof DENSITY_MODES)[number]

export const DEFAULT_DENSITY: DensityMode = 'comfort'

export const DENSITY_LABELS: Record<DensityMode, { short: string; full: string }> = {
  compact: { short: 'Compact', full: 'Compact rows' },
  comfort: { short: 'Normal', full: 'Normal rows' },
  spacious: { short: 'Spacious', full: 'Spacious rows' }
}

export const PROJECT_COLOR_MODES = ['icon', 'name', 'stripe', 'block'] as const
export type ProjectColorMode = (typeof PROJECT_COLOR_MODES)[number]

export const DEFAULT_PROJECT_COLOR: ProjectColorMode = 'icon'

export const PROJECT_COLOR_LABELS: Record<ProjectColorMode, { short: string; full: string }> = {
  icon: { short: 'Icon', full: 'Colour of the icon only' },
  name: { short: 'Name', full: 'Coloured project name' },
  stripe: { short: 'Stripe', full: 'Coloured stripe along the project' },
  block: { short: 'Block', full: 'Light tint behind the project' }
}

export const TIME_MODES = ['show', 'hide'] as const
export type TimeMode = (typeof TIME_MODES)[number]

export const DEFAULT_TIME: TimeMode = 'show'

export const TABS_MODES = ['hide', 'show'] as const
export type TabsMode = (typeof TABS_MODES)[number]

export const DEFAULT_TABS: TabsMode = 'show'

export const GROUP_MODES =['none', 'folder', 'status'] as const
export type GroupMode = (typeof GROUP_MODES)[number]

export const DEFAULT_GROUP: GroupMode = 'none'

export const GROUP_LABELS: Record<GroupMode, { short: string; full: string }> = {
  none: { short: 'None', full: 'No grouping' },
  folder: { short: 'Folder', full: 'Group by folder' },
  status: { short: 'Status', full: 'Group by agent status' }
}

export const SORT_MODES = ['name', 'recent', 'status', 'manual'] as const
export type SortMode = (typeof SORT_MODES)[number]

export const SORT_DIRECTIONS = ['asc', 'desc'] as const
export type SortDirection = (typeof SORT_DIRECTIONS)[number]

export const DEFAULT_SORT: SortMode = 'name'

export function defaultSortDirection(mode: SortMode): SortDirection {
  return mode === 'name' || mode === 'manual' ? 'asc' : 'desc'
}

export function hasSortDirection(mode: SortMode): boolean {
  return mode !== 'manual'
}

export const SORT_LABELS: Record<SortMode, string> = {
  name: 'Name',
  recent: 'Recent',
  status: 'Status',
  manual: 'Manual'
}

export type DisplayOptions = {
  group: GroupMode
  sort: SortMode
  sortDir: SortDirection
  detail: DetailMode
  folders: FolderMark
  guides: GuideMode
  density: DensityMode
  projectColor: ProjectColorMode
  time: TimeMode
  wave: TimeMode
  cacheTimer: TimeMode
  tabs: TabsMode
  tabIcons: TabsMode
  terminalTabs: TabsMode
  browserTabs: TabsMode
  fileTabs: TabsMode
}

/** The title of each setting in the Display options window; `docs/display-options.md` or, for `Details`, `docs/details.md` must describe every one (see `docs.test.ts`). */
export const SETTING_TITLES: Record<Exclude<keyof DisplayOptions, 'sort' | 'sortDir'>, string> = {
  group: 'Group by',
  detail: 'Details',
  folders: 'Folders',
  guides: 'Tree guides',
  density: 'Density',
  projectColor: 'Project colour',
  time: 'Activity time',
  wave: 'Activity animation',
  cacheTimer: 'Cache timer',
  tabs: 'Tabs',
  tabIcons: 'Tab icons',
  terminalTabs: 'Terminal tabs',
  browserTabs: 'Browser tabs',
  fileTabs: 'File tabs'
}

export const DEFAULT_DISPLAY: DisplayOptions = {
  group: DEFAULT_GROUP,
  sort: DEFAULT_SORT,
  sortDir: defaultSortDirection(DEFAULT_SORT),
  detail: DEFAULT_DETAIL,
  folders: DEFAULT_FOLDER_MARK,
  guides: DEFAULT_GUIDES,
  density: DEFAULT_DENSITY,
  projectColor: DEFAULT_PROJECT_COLOR,
  time: DEFAULT_TIME,
  wave: DEFAULT_TIME,
  cacheTimer: DEFAULT_TIME,
  tabs: DEFAULT_TABS,
  tabIcons: DEFAULT_TABS,
  terminalTabs: DEFAULT_TABS,
  browserTabs: DEFAULT_TABS,
  fileTabs: DEFAULT_TABS
}

/** The saved choice; anything unreadable gives the default. */
export function parseDisplay(stored: unknown): DisplayOptions {
  const saved = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {}
  const sort = SORT_MODES.find((mode) => mode === saved.sort) ?? DEFAULT_SORT
  const shown = (value: unknown): TabsMode => TABS_MODES.find((mode) => mode === value) ?? DEFAULT_TABS
  return {
    group: GROUP_MODES.find((mode) => mode === saved.group) ?? DEFAULT_GROUP,
    sort,
    sortDir: SORT_DIRECTIONS.find((dir) => dir === saved.sortDir) ?? defaultSortDirection(sort),
    detail: DETAIL_MODES.find((mode) => mode === saved.detail) ?? DEFAULT_DETAIL,
    folders: FOLDER_MARKS.find((mark) => mark === saved.folders) ?? DEFAULT_FOLDER_MARK,
    guides: GUIDE_MODES.find((mode) => mode === saved.guides) ?? DEFAULT_GUIDES,
    density: DENSITY_MODES.find((mode) => mode === saved.density) ?? DEFAULT_DENSITY,
    projectColor: PROJECT_COLOR_MODES.find((mode) => mode === saved.projectColor) ?? DEFAULT_PROJECT_COLOR,
    time: TIME_MODES.find((mode) => mode === saved.time) ?? DEFAULT_TIME,
    wave: TIME_MODES.find((mode) => mode === saved.wave) ?? DEFAULT_TIME,
    cacheTimer: TIME_MODES.find((mode) => mode === saved.cacheTimer) ?? DEFAULT_TIME,
    tabs: shown(saved.tabs),
    tabIcons: shown(saved.tabIcons),
    terminalTabs: shown(saved.terminalTabs),
    browserTabs: shown(saved.browserTabs),
    fileTabs: shown(saved.fileTabs)
  }
}

/** Where reading the saved settings stands. */
export type SettingsLoad = 'loading' | 'ready' | { failed: string }

/** Only settings that were read may be saved: before that every value is a default and would overwrite the real one. */
export const settingsWritable = (settings: SettingsLoad): boolean => settings === 'ready'

/** Whether a mode reads the agents' words, which costs a runtime call, or a CLI call when that one fails. */
export const needsAgentText = (mode: DetailMode): boolean => mode === 'title' || mode === 'message'

/** What the latest agent of each workspace says. */
export type WorkspaceTexts = Map<string, AgentText>

/** The parts of an `agent.status.changed` payload this module reads. */
export type TitleEvent = { workspaceListId?: string; title?: string }

export function recordTitle(texts: WorkspaceTexts, event: TitleEvent): boolean {
  const id = event.workspaceListId
  const title = event.title?.trim()
  if (!id || !title || texts.get(id)?.title === title) return false
  texts.set(id, { ...texts.get(id), title })
  return true
}

/** The text after a row's name; only a workspace has one. */
export function detailFor(node: TreeNode, mode: DetailMode, texts: ReadonlyMap<string, AgentText>): string | undefined {
  if (node.kind !== 'workspace' || isProjectFolder(node)) return undefined
  switch (mode) {
    case 'none':
      return undefined
    case 'branch':
      return node.detail
    case 'title':
      return texts.get(node.workspaceId)?.title
    case 'message':
      return texts.get(node.workspaceId)?.message
    default: {
      const unreachable: never = mode
      return unreachable
    }
  }
}

/** The texts saved from the last session; entries that are not a title or a reply are dropped. */
export function parseTexts(stored: unknown): [string, AgentText][] {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return []
  const texts: [string, AgentText][] = []
  for (const [id, value] of Object.entries(stored)) {
    if (typeof value !== 'object' || value === null) continue
    const { title, message, messageAt, chats } = value as Record<string, unknown>
    const text: AgentText = {
      ...(typeof title === 'string' && title ? { title } : {}),
      ...(typeof message === 'string' && message ? { message } : {}),
      ...(typeof messageAt === 'number' && messageAt > 0 ? { messageAt } : {}),
      ...(typeof chats === 'number' && chats > 0 ? { chats } : {})
    }
    if (text.title !== undefined || text.message !== undefined || text.chats !== undefined) texts.push([id, text])
  }
  return texts
}
