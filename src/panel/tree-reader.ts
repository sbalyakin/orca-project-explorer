// Decides when the tree is read on the panel's timer, and what an answer does to the screen. Pure: no DOM.
// Not `tabReader`: a full reload, unless early, must start at once and replace a read under way, where a tab read waits its turn.
import type { ProjectTree } from '../types'

export function signatureOf(tree: ProjectTree): string {
  return JSON.stringify([tree.nodes, tree.groups])
}

/** What the reads of the tree need from the panel. `timed` is true for a read the timer started. */
export type TreeReadPanel = {
  /** Whether the timer may read now. */
  canPoll: () => boolean
  read: (timed: boolean) => Promise<ProjectTree>
  /** Makes the tree to show out of the newest answer. `withAgents` is false for a timed or an early read: they read no agent lists. */
  prepare: (answer: ProjectTree, withAgents: boolean) => ProjectTree
  /** The signature of the tree on screen. */
  current: () => string
  /** Draws and stores a tree that differs from the one on screen. */
  draw: (tree: ProjectTree, signature: string, timed: boolean) => void
  /** A full reload failed; a failed timed read is silent, since the next tick asks again. */
  fail: (error: unknown) => void
}

export function treeReader(panel: TreeReadPanel): { request: (early?: boolean) => Promise<void>; poll: () => Promise<void> } {
  let latest = 0
  let running = 0

  async function load(timed: boolean, early = false): Promise<void> {
    const seq = ++latest
    running++
    try {
      const answer = await panel.read(timed)
      // A newer read has started; this answer may be older than what is on screen.
      if (seq !== latest) return
      const tree = panel.prepare(answer, !timed && !early)
      const signature = signatureOf(tree)
      if (signature !== panel.current()) panel.draw(tree, signature, timed)
    } catch (error: unknown) {
      if (!timed) panel.fail(error)
    } finally {
      running--
    }
  }
  return {
    request: async (early) => {
      // During a stream of events early reads would keep replacing a slow read, and nothing would be drawn.
      if (!early || running === 0) await load(false, early)
    },
    poll: async () => {
      if (running === 0 && panel.canPoll()) await load(true)
    }
  }
}
