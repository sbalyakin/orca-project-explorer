// The panel <-> worker contract, declared once: both sides read it.
import type { AgentLaunch, AgentText, FontFace, InstalledAgent, ModelCatalog, ProjectTree, SidebarLooks } from './types'

declare module 'orca' {
  interface PluginRequests {
    /** Projects and workspaces as a folder tree. */
    'tree.load': { output: ProjectTree }
    /** Shows a workspace, as clicking it in Orca's own sidebar does. */
    'workspace.open': { input: { workspaceId: string }; output: { opened: true } }
    /** Renames a workspace in Orca's sidebar; the answer is the name Orca kept. */
    'workspace.rename': { input: { workspaceId: string; name: string }; output: { name: string } }
    /** Marks a workspace read or unread via `orca worktree set --read|--unread`. */
    'workspace.setUnread': { input: { workspaceId: string; unread: boolean }; output: { ok: true } }
    /** Deletes a linked worktree or non-root folder workspace via `orca worktree rm`; `force` adds `--force`. */
    'workspace.delete': { input: { workspaceId: string; force?: boolean }; output: { ok: true } }
    /** Opens a terminal in a workspace and brings it to the front. */
    'terminal.launch': { input: { workspaceId: string }; output: { terminalId: string | null } }
    /** Starts an agent in a workspace, with a model, effort and prompt, as a chat or a terminal. */
    'agent.launch': { input: AgentLaunch; output: { launched: true } }
    /**
     * Opens Orca's own "Create worktree" window (by sending its shortcut). With a workspace, that one is shown
     * first so the window starts on its project.
     */
    'worktree.new': { input: { workspaceId?: string }; output: { opened: true } }
    'paired.create': { input: { workspaceId: string; name: string }; output: { created: true } }
    'paired.agents': { input: { workspaceId: string }; output: InstalledAgent[] | null }
    /** An agent's models: the cached list at once, or a fresh one with `refresh`. */
    'models.get': { input: { agent: string; refresh?: boolean; pairedWorkspaceId?: string }; output: ModelCatalog }
    /** One face of a plugin's font named `Family (plugin.key)`, and how many there are; null when it cannot be found, `face: null` for a file that cannot be sent. */
    'font.face': { input: { alias: string; index: number }; output: { total: number; face: FontFace | null } | null }
    /** The title and last reply of each workspace's latest agent, by workspace id; a workspace with neither is left out. */
    'agents.text': { output: Record<string, AgentText> }
    /** The pane keys of the agents Orca lists now, or null when the CLI is missing or fails. */
    'agents.panes': { output: string[] | null }
    /** Agents Orca detects on this host (enabled in Settings → Agents), or null when the CLI is missing or fails. */
    'agents.installed': { output: InstalledAgent[] | null }
    /** The left sidebar's colours under the chosen app theme, for both bases. */
    'theme.get': { output: SidebarLooks }
  }
  interface PluginPanelEvents {
    /** A background refresh finished for one agent. */
    'models.updated': ModelCatalog
    /** Project appearance or paired server data changed; read the new snapshot with `tree.load`. */
    'tree.changed': Record<string, never>
  }
}
