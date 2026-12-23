// The git mark of a file tab. Orca's tab list has none, so the worker asks git, read-only.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { childEnv } from './catalog/run'
import type { GitMark } from './types'

/** Nobody waits for git, so a cold cache in a huge repository may take its time. */
const TIMEOUT_MS = 10_000
/** How long a tab read waits, so a quick repository's marks come with the tabs; later ones come with the next read. */
const GRACE_MS = 100
/** The pause after a run, in its own durations: git is busy at most about 1/40 of the time, and a run under 75 ms fits every tab read. */
const PAUSE_FACTOR = 40
const MAX_PAUSE_MS = 5 * 60_000

/** As Orca picks one mark for a path with several states (`git-path-decoration` in its renderer). */
const PRIORITY: readonly GitMark[] = ['D', 'M', 'A', 'R', 'C']

/** Conflicts, which count as modified. `DD`, deleted by both sides, stays deleted. */
const UNMERGED = new Set(['AU', 'UA', 'AA', 'DU', 'UD', 'UU'])

function markOf(state: string): GitMark | undefined {
  if (state === '??') return 'U'
  if (UNMERGED.has(state)) return 'M'
  // A type change counts as modified, unless it has a stronger letter.
  return PRIORITY.find((letter) => state.includes(letter)) ?? (state.includes('T') ? 'M' : undefined)
}

/** `git status --porcelain=v1 -z` as path -> mark. */
export function parseStatus(stdout: string): Map<string, GitMark> {
  const marks = new Map<string, GitMark>()
  const entries = stdout.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const state = entries[i].slice(0, 2)
    const path = entries[i].slice(3)
    if (!path) continue
    // A rename or copy is followed by the old path.
    if (/[RC]/.test(state)) i++
    const mark = markOf(state)
    if (mark) marks.set(path, mark)
  }
  return marks
}

/** The marks known now of a workspace's open files, by path in its folder `root`. `worktree` tells apart workspaces that share a folder. */
export type GitStatus = (worktree: string, root: string, paths: readonly string[]) => Promise<ReadonlyMap<string, GitMark>>

type Run = (root: string, paths: readonly string[]) => Promise<string>

function runStatus(root: string, paths: readonly string[]): Promise<string> {
  // Git would answer for the repository around the folder, with paths from that repository's root.
  if (!existsSync(join(root, '.git'))) return Promise.resolve('')
  return new Promise((done, fail) => {
    const args = ['-C', root, '--no-optional-locks', '--literal-pathspecs', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', ...paths]
    execFile('git', args, { timeout: TIMEOUT_MS, env: childEnv() }, (error, stdout) => (error ? fail(error) : done(stdout)))
  })
}

type Known = {
  marks: Map<string, GitMark>
  /** The files of the last run. */
  asked: ReadonlySet<string>
  running: Promise<void> | null
  nextAt: number
  timedOut: boolean
}

async function refresh(known: Known, root: string, paths: readonly string[], run: Run): Promise<void> {
  const startedAt = Date.now()
  known.asked = new Set(paths)
  try {
    // macOS may list a name in NFD, while git reports NFC.
    const found = parseStatus(await run(root, [...new Set(paths.flatMap((path) => [path, path.normalize('NFC')]))]))
    known.marks = new Map(paths.flatMap((path) => {
      const mark = found.get(path) ?? found.get(path.normalize('NFC'))
      return mark ? [[path, mark] as const] : []
    }))
    known.timedOut = false
  } catch (reason) {
    // Any failure but the time limit, such as a broken repository, is no marks without a word.
    const timedOut = (reason as { killed?: boolean }).killed === true
    if (timedOut && !known.timedOut) console.warn(`No git marks for ${root}: git status took too long`)
    known.marks = new Map()
    known.timedOut = timedOut
  }
  known.nextAt = Date.now() + Math.min((Date.now() - startedAt) * PAUSE_FACTOR, MAX_PAUSE_MS)
}

/**
 * One reader for the worker's life: it answers with the marks it has and asks git behind, only about the open files.
 * shortcut: paths are matched from the repository's root, so a workspace that is not one (a folder of
 * repositories) gets no marks; ask git per file's folder if that is ever needed.
 */
export function createGitStatus(run: Run = runStatus): GitStatus {
  const workspaces = new Map<string, Known>()
  return async (worktree, root, listed) => {
    // Git refuses the whole question for one path outside the repository.
    const paths = listed.filter((path) => !path.startsWith('/') && !path.split('/').includes('..'))
    if (paths.length === 0) {
      workspaces.delete(worktree)
      return new Map()
    }
    const known = workspaces.get(worktree) ?? { marks: new Map(), asked: new Set(), running: null, nextAt: 0, timedOut: false }
    workspaces.set(worktree, known)
    // A file just opened does not wait for the pause, unless git could not answer at all.
    const opened = !known.timedOut && paths.some((path) => !known.asked.has(path))
    if (!known.running && (opened || Date.now() >= known.nextAt)) {
      known.running = refresh(known, root, paths, run).finally(() => (known.running = null))
    }
    if (known.running) {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([known.running, new Promise<void>((done) => (timer = setTimeout(done, GRACE_MS)))])
      clearTimeout(timer)
    }
    return known.marks
  }
}
