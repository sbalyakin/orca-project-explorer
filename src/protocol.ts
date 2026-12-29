// The panel <-> worker contract, declared once: both sides read it.
import type { AgentLaunch, AgentText, Failure, FontFace, InstalledAgent, ModelCatalog, ProjectTree, SidebarLooks, SleepAnswer, SleepTarget, TabAgent, TerminalActivity, WindowDestination, WorkspaceDetails, WorkspaceMenuState, WorkspaceTab, WorkspaceTabs } from './types'

declare module 'orca' {
  interface PluginRequests {
    /** Projects and workspaces as a folder tree. */
    'tree.load': { output: ProjectTree }
    /** The same tree for the panel's timer: icons and colours come from memory, so it starts no CLI. */
    'tree.status': { output: ProjectTree }
    /** Hides the project of this workspace in Orca, or shows it again. */
    'project.setHidden': { input: { workspaceId: string; hidden: boolean }; output: { ok: true } }
    /**
     * Moves the project of this workspace to a project group of Orca, or out of its group with null; a group this empties is deleted.
     * `warning` tells why that deletion failed, here and in `group.create`.
     */
    'project.setGroup': { input: { workspaceId: string; groupId: string | null }; output: { ok: true; warning?: string } }
    /** Creates a project group in Orca of the projects of these workspaces; `color` is one of `TAB_COLORS`. */
    'group.create': { input: { name: string; color: string | null; workspaceIds: string[] }; output: { groupId: string; warning?: string } }
    /** Renames a project group of Orca, or sets its colour to one of `TAB_COLORS`; null clears it. */
    'group.update': { input: { groupId: string; name?: string; color?: string | null }; output: { ok: true } }
    /** Deletes a project group of Orca and, as Orca does, the groups under it; the projects stay. `inside`: the ids of the groups under it that the person agreed to delete; refused when Orca has another one there. `hidden`: the group is hidden in the panel, so its projects that Orca does not have as hidden yet are hidden first. */
    'group.ungroup': { input: { groupId: string; inside: string[]; hidden: boolean }; output: { ok: true } }
    /** Shows a workspace, as clicking it in Orca's own sidebar does. */
    'workspace.open': { input: { workspaceId: string }; output: { opened: true } }
    /** Renames a workspace in Orca's sidebar; the answer is the name Orca kept. */
    'workspace.rename': { input: { workspaceId: string; name: string }; output: { name: string } }
    /** Changes the given details of a workspace via `orca worktree set`; an empty comment or a null link clears it. */
    'workspace.setDetails': { input: { workspaceId: string } & WorkspaceDetails; output: { ok: true } }
    /** Marks a workspace read or unread via `orca worktree set --read|--unread`. */
    'workspace.setUnread': { input: { workspaceId: string; unread: boolean }; output: { ok: true } }
    /** What the row menu needs to know of these workspaces, by id; read when the menu opens. */
    'workspace.menuState': { input: { workspaceIds: string[] }; output: Record<string, WorkspaceMenuState> }
    /** Pins or unpins a workspace in Orca (not the plugin's Favorites). */
    'workspace.setPinned': { input: { workspaceId: string; pinned: boolean }; output: { ok: true } }
    /** Mutes or unmutes Orca's notifications of a workspace. */
    'workspace.setMuted': { input: { workspaceId: string; muted: boolean }; output: { ok: true } }
    /**
     * Closes what is open in these workspaces, one after another; `withDescendants` adds the workspaces under them, read anew.
     * A request starts a sleep only while it can wait for its end, so with `left` in the answer it must be made again for those.
     */
    'workspace.sleep': { input: { targets: SleepTarget[]; withDescendants?: true }; output: SleepAnswer }
    /** Moves a workspace to a column of Orca's board via `orca worktree set --workspace-status`; rejects an id that is on no column. */
    'workspace.setStatus': { input: { workspaceId: string; status: string }; output: { ok: true } }
    /** Moves a workspace to a window of its own or to one of the destinations `workspace.menuState` gave; a refusal is in words. */
    'workspace.moveToWindow': { input: { workspaceId: string; to: 'new-window' | WindowDestination }; output: { ok: true } }
    /** Moves workspaces to one new window together, all or none; a refusal is in words. */
    'workspaces.openInNewWindow': { input: { workspaceIds: string[] }; output: { ok: true } }
    /** Moves workspaces back to the main window, one after another; answers those that did not get there. */
    'workspaces.moveToMainWindow': { input: { targets: SleepTarget[] }; output: { failed: Failure[] } }
    /** Brings a window of Orca to the front; rejects when it is no longer open. */
    'window.focus': { input: { windowKey: string }; output: { ok: true } }
    /** Hangs a git worktree or a main checkout under another workspace via `orca worktree set --parent-worktree`; null removes it from its parent. */
    'workspace.setParent': { input: { workspaceId: string; parentId: string | null }; output: { ok: true } }
    /** Creates a worktree under a git worktree or a main checkout, from its branch, via `orca worktree create`; answers the id of the new one, and `warning` when Orca created it but warns, as about a parent it did not record or a setup it skipped, or when the new one starts from another commit than its parent's. */
    'worktree.createChild': { input: { workspaceId: string; name: string }; output: { workspaceId: string; warning?: string } }
    /** Deletes a linked worktree or non-root folder workspace via `orca worktree rm`; `force` adds `--force`. */
    'workspace.delete': { input: { workspaceId: string; force?: boolean }; output: { ok: true } }
    /** Changes the name or the badge colour (one of `PALETTE`) of the project of a workspace in Orca. */
    'project.update': { input: { workspaceId: string; name?: string; color?: string }; output: { ok: true } }
    /** Makes Orca forget the project of a workspace; everything on disk stays. */
    'project.remove': { input: { workspaceId: string }; output: { ok: true } }
    /** Shows a workspace's folder in Finder; rejects when the folder is gone. */
    'workspace.reveal': { input: { path: string }; output: { ok: true } }
    /** Opens a workspace's folder in an application of `WorkspaceMenuState.openIn`; rejects when the application does not start. */
    'workspace.openIn': { input: { workspaceId: string; applicationId: string }; output: { ok: true } }
    /** Opens a terminal in a workspace and brings it to the front. */
    'terminal.launch': { input: { workspaceId: string }; output: { terminalId: string } }
    /** Starts an agent in a workspace, with a model, effort and prompt, as a chat or a terminal. */
    'agent.launch': { input: AgentLaunch; output: { launched: true } }
    /**
     * Opens Orca's own "Create worktree" window (by sending its shortcut). With a workspace, that one is shown
     * first so the window starts on its project.
     */
    'worktree.new': { input: { workspaceId?: string }; output: { opened: true } }
    /** An agent's models: the cached list at once, or a fresh one with `refresh`. */
    'models.get': { input: { agent: string; refresh?: boolean }; output: ModelCatalog }
    /** One face of a plugin's font named `Family (plugin.key)`, and how many there are; null when it cannot be found, `face: null` for a file that cannot be sent. */
    'font.face': { input: { alias: string; index: number }; output: { total: number; face: FontFace | null } | null }
    /**
     * `texts`: the title and last reply of each workspace's latest agent, by workspace id; a workspace with neither is left out.
     * `agents`: every agent of the same CLI answer, for the tab rows; empty without the CLI.
     */
    'agents.text': { output: { texts: Record<string, AgentText>; agents: TabAgent[] } }
    /** The open tabs of every workspace, in Orca's order. Starts no CLI. */
    'tabs.load': { output: WorkspaceTabs }
    /** Shows a workspace, then one of its tabs. */
    'tab.open': { input: { workspaceId: string; tab: WorkspaceTab }; output: { opened: true } }
    /** Renames a chat or a terminal. */
    'tab.rename': { input: { tab: WorkspaceTab; name: string }; output: { ok: true } }
    /** Marks the finished agents of a tab (its `endedPanes`) read or unread. */
    'tab.setUnread': { input: { tab: WorkspaceTab; unread: boolean }; output: { ok: true } }
    /** The agent's own session ID (what `claude --resume` takes), not Orca's; rejects when the agent has none yet. */
    'tab.sessionId': { input: { tab: WorkspaceTab }; output: { sessionId: string } }
    /** Shows a file tab's file in Finder; rejects when the file is gone. */
    'tab.reveal': { input: { tab: WorkspaceTab }; output: { ok: true } }
    /** Pins or unpins a tab in Orca. */
    'tab.setPinned': { input: { tab: WorkspaceTab; pinned: boolean }; output: { ok: true } }
    /** Sets the colour of a chat or a terminal in Orca, one of `TAB_COLORS`; null clears it. */
    'tab.setColor': { input: { tab: WorkspaceTab; color: string | null }; output: { ok: true } }
    /** What runs in a terminal tab now, asked before closing it. */
    'tab.activity': { input: { tab: WorkspaceTab }; output: TerminalActivity }
    /** Closes a chat, a terminal (all its panes), a browser or a file tab. A file with unsaved edits stays open and answers `unsaved`, unless `discard` drops them. */
    'tab.close': { input: { tab: WorkspaceTab; discard?: true }; output: { ok: true } | { unsaved: true } }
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
    /** Project icons or colours changed; the next `tree.load` has them. */
    'tree.changed': Record<string, never>
  }
}
