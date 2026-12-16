// Data shared by the worker, which builds the tree, and the panel, which draws it.

export const PAIRED_CREATE_TIMEOUT_MS = 120_000
export const AGENT_REQUEST_TIMEOUT_MS = 90_000

/** Marks a `workspace.delete` error the panel may answer with Force Delete; other errors are only shown. */
export const CHANGED_FILES_NOTE = 'It has changed files. Use Force Delete to delete it anyway.'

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
  /** A user-made project group, drawn with Folder icon, name, chevron and latest activity age. Set by the panel. */
  userGroup?: true
  /** A user group's colour (`UserGroup.color`); absent draws it uncoloured. Set by the panel. */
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
  key: string
  workspaceId: string
  label: string
  /** The branch, shown dimmed after the label. */
  detail?: string
  /** A linked worktree rather than the project's main checkout. */
  linked: boolean
  /** The project's main checkout listed as the first child of a project that has other worktrees. */
  primary?: true
  /** The host a project lives on (`ssh:…`, `runtime:…`); absent for this machine. Set on a main checkout only. */
  host?: string
  pairedGit?: true
  /** The project's icon and badge colour; set on a main checkout only. */
  icon?: ProjectIcon
  color?: string
  /** The folders above a project, for its tooltip when the tree is not grouped by folder. Set by the panel. */
  folder?: string
  /** The parent project's name, set on a favorited worktree so it stays identifiable outside its project. */
  projectLabel?: string
  attention: Attention
  /** True when Orca's unread dot is set (tracked separately so `permission` does not hide it). */
  unread?: true
  /** Orca's `lastActivityAt` (ms since the epoch); absent when Orca has none. */
  activeAt?: number
  /** Live terminals in this workspace (`status.terminalCount`). */
  terminals?: number
  children: TreeNode[]
}

export type TreeNode = GroupNode | WorkspaceNode

/** Synthetic ids from paired servers cannot be passed to this runtime's workspace commands. */
export function isPairedWorkspace(node: WorkspaceNode): boolean {
  return node.workspaceId.startsWith('paired:')
}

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

export type DemoDisplay = {
  group?: 'none' | 'folder' | 'status'
  detail?: 'none' | 'branch' | 'title' | 'message'
  folders?: 'none' | 'arrows' | 'icons' | 'both'
  guides?: 'none' | 'subtle' | 'visible'
  density?: 'compact' | 'comfort' | 'spacious'
  time?: 'show' | 'hide'
}

export type ProjectTree = {
  nodes: TreeNode[]
  /** The worker has not loaded project icons and colours yet; `tree.changed` follows when it has. */
  looksPending?: true
  /** A paired server may still supply missing rows. Don't prune saved keys against this snapshot. */
  remoteIncomplete?: true
  /** Host names by id, sent only when a project lives on another host. */
  hosts?: Record<string, string>
  /** Favorites shown in demo mode without touching the user's saved favorites. */
  demoFavorites?: string[]
  /** Display overrides applied in demo mode without touching saved Display options. */
  demoDisplay?: DemoDisplay
}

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

/** An agent CLI Orca knows on this host, from `orca agent installed --json`. */
export type InstalledAgent = { id: string; name: string }
