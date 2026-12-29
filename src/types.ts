// Data shared by the worker, which builds the tree, and the panel, which draws it.

export const AGENT_REQUEST_TIMEOUT_MS = 90_000
/** The most Orca allows a panel request; also for the creation of a child worktree. */
export const DELETE_REQUEST_TIMEOUT_MS = 120_000

/** Marks a `workspace.delete` error the panel may answer with Force Delete; other errors are only shown. */
export const CHANGED_FILES_NOTE = 'It has changed files. Use Force Delete to delete it anyway.'

/** Why a child worktree was not created when nobody answered in time, in the worker or in the panel. */
export const CREATE_UNANSWERED = 'Orca did not answer in time. The worktree may still appear in the tree.'

/** How much a row needs the person; later entries win when a collapsed folder sums its rows. */
export const ATTENTION_LEVELS = ['none', 'monitoring', 'working', 'unread', 'failed', 'permission'] as const
export type Attention = (typeof ATTENTION_LEVELS)[number]

/** A folder on the way to a project. */
export type GroupNode = {
  kind: 'group'
  key: string
  label: string
  children: TreeNode[]
  /** A section of the "Group by Status" view, drawn as `title count chevron`. Set by the panel, never by the worker. */
  section?: true
  /** A project group of Orca, drawn with Folder icon, name, chevron and latest activity age. Set by the panel. */
  userGroup?: true
  /** A project group's colour (`ProjectGroup.color`); absent draws it uncoloured. Set by the panel. */
  color?: string
}

/** A project's own icon, as Orca shows it; an absent icon falls back to the default box. */
export type ProjectIcon =
  | { type: 'lucide'; name: string }
  | { type: 'emoji'; emoji: string }
  | { type: 'image'; src: string }
  | { type: 'letters'; text: string }

/** A workspace Orca can open: a project's main checkout, or a linked worktree under it. */
export type WorkspaceNode = {
  kind: 'workspace'
  /** When the prompt cache of its Claude agent that runs out first does; absent with Orca's `Cache timer` off. */
  cacheEndsAt?: number
  key: string
  workspaceId: string
  /** The workspace's folder; absent only in a tree cached by an older version. */
  path?: string
  /** The folder is on this Mac, so Finder can show it. */
  local?: true
  /** A git worktree or a main checkout, so Orca can create a worktree under it; not a folder workspace nor a workspace of a folder project. */
  git?: true
  label: string
  /** The workspace's own name, where the label is another: a main checkout is labelled with its project's name. */
  name?: string
  /** The branch, shown dimmed after the label. */
  detail?: string
  /** A linked worktree rather than the project's main checkout. */
  linked: boolean
  /** The project's main checkout listed as the first child of a project that has other worktrees. */
  primary?: true
  /** The project is hidden in Orca; set on the project's own row only. */
  hidden?: true
  /** The project's group in Orca (`ProjectGroup.id`); set on the project's own row only. */
  groupId?: string
  /** The project's icon and badge colour; set on a main checkout only. */
  icon?: ProjectIcon
  color?: string
  /** The badge colour Orca stores, when `color` is another one it only draws: the project's colour is automatic. */
  badgeColor?: string
  /** The folders above a project, for its tooltip when the tree is not grouped by folder. Set by the panel. */
  folder?: string
  /** The parent project's name, set on a favorited worktree so it stays identifiable outside its project. */
  projectLabel?: string
  attention: Attention
  /** True when Orca's unread flag is set; it makes the name bold, whatever `attention` shows. */
  unread?: true
  /** Orca's `lastActivityAt` (ms since the epoch); absent when Orca has none. */
  activeAt?: number
  /** Live terminals in this workspace (`status.terminalCount`). */
  terminals?: number
  /** Under a project its worktrees; under a worktree, or the `primary` row, the ones it is the parent of in Orca. */
  children: TreeNode[]
}

export type TreeNode = GroupNode | WorkspaceNode

/**
 * A project with worktrees besides its main checkout: it only folds and unfolds its children (the main checkout
 * first, as `primary`). It keeps the main checkout's id for the menus, but opens nothing and shows no status or text.
 */
export function isProjectFolder(node: TreeNode): boolean {
  return node.kind === 'workspace' && !node.linked && node.children.length > 0
}

/** A workspace a click can open: every workspace row except a project that only folds. Look workspaces up by id with this. */
export function isOpenable(node: TreeNode): node is WorkspaceNode {
  return node.kind === 'workspace' && !isProjectFolder(node)
}

/** A project group as Orca has it, also one without projects. `inside`: the ids of the groups Orca has under it, at any depth; it deletes them with the group. */
export type ProjectGroup = { id: string; name: string; color?: string; inside?: string[] }

export type ProjectTree = {
  nodes: TreeNode[]
  /** Absent when Orca's groups could not be read, and in no earlier read either. */
  groups?: ProjectGroup[]
  /** The worker has not loaded project icons and colours yet; `tree.changed` follows when it has. */
  looksPending?: true
}

/** A column of Orca's workspace board. */
export type BoardStatus = { id: string; label: string }

/** A window Orca lets a workspace move to, and how: `claim` gives it to that window, `release` takes it out of `releaseWindowKey`. */
export type WindowDestination = { label: string; windowKey: string; disabled?: true } & ({ action: 'claim' } | { action: 'release'; releaseWindowKey: string })

/** What `Edit Details…` changes of a workspace besides its name. */
export type WorkspaceDetails = {
  /** Empty without a comment. */
  comment?: string
  /** The number of the linked GitHub issue and pull request, null without one. */
  issue?: number | null
  pullRequest?: number | null
}

/** What a row menu shows of a workspace beyond the tree. A field Orca did not answer is absent, and so are its items; a folder workspace has no links. */
export type WorkspaceMenuState = WorkspaceDetails & {
  /** Orca's own pin, not the plugin's Favorites. */
  pinned?: boolean
  /** Orca's notifications of the workspace are muted. */
  muted?: boolean
  /** The columns of the person's Orca board in their order, and the one Orca shows the workspace under. Not what its agents are doing. */
  status?: { board: BoardStatus[]; current: string }
  /** Why Orca could not name the workspace by itself; absent also when there is no such error. */
  renameError?: string
  /** The ids of the workspaces under it in Orca, at any depth, on the same host; empty without any. */
  descendants?: string[]
  /** It is an entry with Git checkouts of its own, which Orca deletes from disk with it. */
  hasCheckouts?: boolean
  /** The window that holds the workspace (`main` for the main one), and where Orca lets it move. */
  windows?: { owner: string; canOpenNew: boolean; destinations: WindowDestination[] }
  /**
   * For a git worktree or a main checkout only: the workspaces that can be its parent, and `current`, the id of the one it has;
   * null when Orca keeps a link to a parent that is gone, absent without a link.
   */
  parents?: { current?: string | null; allowed: ParentChoice[] }
  /** The applications of Orca's `Open in`, in its order; absent without any. The same for every workspace. */
  openIn?: OpenInApplication[]
}

/** A workspace that can be a parent, with the name Orca has for it. */
export type ParentChoice = { workspaceId: string; name: string }

/** An application of Orca's settings as the panel knows it: what it runs stays in the worker. */
export type OpenInApplication = { id: string; label: string }

/** A workspace to put to sleep or to move, with the name it is told by. */
export type SleepTarget = { workspaceId: string; name: string }

/** A workspace an action on several failed on, and why. */
export type Failure = { name: string; reason: string }

/** `left` are the workspaces there was no time to try in this request; ask again with them. */
export type SleepAnswer = { failed: Failure[]; left: SleepTarget[] }

/** One model an agent offers, as its own CLI lists it. */
export type AgentModel = {
  /** What `orca agent launch --model` takes. */
  id: string
  label: string
  /** Reasoning levels the model accepts, weakest first; empty when it has no such control. */
  efforts: string[]
  defaultEffort?: string
  isDefault?: boolean
}

/** The models of one agent, cached between runs. */
export type ModelCatalog = {
  agent: string
  models: AgentModel[]
  /** Epoch ms of the last successful listing; 0 when there was none. */
  fetchedAt: number
  /** False for agents whose CLI has no way to list models. */
  supported: boolean
  /** Why the latest listing failed; any models shown are from an earlier one. */
  error?: string
}

export type LaunchSurface = 'chat' | 'terminal'

export type AgentLaunch = {
  workspaceId: string
  agent: string
  model?: string
  effort?: string
  prompt?: string
  /** Left out: Orca uses the person's Chat | CLI choice for the agent. */
  surface?: LaunchSurface
}

/**
 * Colours of Orca's left sidebar, as CSS values the panel can use: its fill, its hover fill, and the fill and
 * border of the open workspace's card. `null` for the last two means the theme sets none (Orca then derives them).
 */
export type SidebarLook = { background: string; accent: string; active: string | null; activeBorder: string | null }

/** The look for each theme base; `null` where it cannot be known and the panel estimates. */
export type SidebarLooks = { light: SidebarLook | null; dark: SidebarLook | null }

/** One upright face of a plugin's font, as base64 data for a panel `@font-face`. */
export type FontFace = { weight: string; mime: string; data: string }

/** What a workspace's latest agent says of itself: its title, and its last reply. */
export type AgentText = { title?: string; message?: string; messageAt?: number; chats?: number }

/** What an agent in a tab does; `waiting` means it needs the person. */
export type AgentState = 'working' | 'waiting' | 'done'

/** One agent of `orca agent list`, for its tab's row: a terminal joins it by `paneKey`, a chat by `sessionId`. */
export type TabAgent = { paneKey: string; sessionId?: string; state: AgentState; updatedAt?: number; message?: string }

/** `other` is a tab type this plugin does not know. */
export type TabKind = 'chat' | 'terminal' | 'browser' | 'file' | 'other'

/** A file's state in git, in Orca's letters. */
export type GitMark = 'M' | 'A' | 'D' | 'R' | 'U' | 'C'

/** One tab of a workspace, as Orca's tab bar shows it (a split terminal is one tab). */
export type WorkspaceTab = {
  kind: TabKind
  /** When the prompt cache of its Claude agent runs out; absent while the agent works and with Orca's `Cache timer` off. */
  cacheEndsAt?: number
  /** The tab id Orca's calls take; a terminal's parent tab id. */
  id: string
  /** Orca's own name for the tab's workspace; it differs from `WorkspaceNode.workspaceId`. */
  worktree: string
  title: string
  /** The tab Orca shows when this workspace is open. */
  active?: true
  pinned?: true
  /** The colour set in Orca, `#rrggbb`; read for a chat and a terminal only, as Orca shows none on other tabs. */
  color?: string
  /** A file tab that compares versions; its title says which, as on Orca's tab. */
  diff?: true
  /** A file tab's file has changes. */
  git?: GitMark
  /** A file tab with edits not yet saved to disk. */
  unsaved?: true
  /** A chat's agent and session. */
  agent?: string
  sessionId?: string
  /** A chat forked from another chat. */
  forked?: true
  /** A chat's own state and last activity; a terminal's come from its `TabAgent`. */
  state?: AgentState
  activeAt?: number
  /** A working chat whose own turn is over: only its background work still runs. */
  monitoring?: true
  /** An agent in the tab finished a turn the user has not looked at. */
  unread?: true
  /** The pane keys of the tab's agents whose turn is over, so it can be marked read or unread; absent when Orca does not say what was read. */
  endedPanes?: string[]
  /** Orca's key for the agent: of a chat, or of a terminal's shown pane. */
  paneKey?: string
  /** A terminal's shown pane, and its CLI handle (absent until Orca has started it). */
  leafId?: string
  terminal?: string
  /** Set when Orca saw something running in a pane: the programs it could name, maybe none. */
  running?: string[]
  /** A browser tab's page, as `orca` page commands take it. */
  pageId?: string
  /** A file tab's full path. */
  filePath?: string
  /** The same path from the workspace's folder; absent for a combined diff, which is no single file. */
  relativePath?: string
  /** A file tab's file is on this Mac, so Finder can show it. */
  local?: true
  /** A browser tab's site icon, as a `data:image/` URI. */
  favicon?: string
  /** A file tab's icon from the icon theme chosen in Orca, as a `data:image/` URI. */
  fileIcon?: string
}

/** What runs in a terminal tab's panes. `idle` only when Orca proved every pane empty; `running` only when it saw work in one, so a failed check is neither. */
export type TerminalActivity = { idle: boolean; running: boolean; programs: string[] }

/** Open tabs by workspace id; a workspace without tabs is left out. */
export type WorkspaceTabs = Record<string, WorkspaceTab[]>

/** An agent CLI Orca knows on this host, from `orca agent installed --json`. */
export type InstalledAgent = { id: string; name: string }
