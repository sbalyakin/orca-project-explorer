// The git mark of a file tab. Orca's tab list has none, so the worker asks git, read-only.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { childEnv } from './catalog/run'
import type { GitMark } from './types'

/** A slower `git status` leaves the tabs without marks for `RETRY_MS`. */
const TIMEOUT_MS = 1000
const MAX_BUFFER = 4 * 1024 * 1024
const RETRY_MS = 60_000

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

/** The mark of a file by its workspace's folder and its path in it. */
export type GitStatus = (root: string, path: string) => Promise<GitMark | undefined>

function runStatus(root: string): Promise<string> {
  // Git would answer for the repository around the folder, with paths from that repository's root.
  if (!existsSync(join(root, '.git'))) return Promise.resolve('')
  return new Promise((done, fail) => {
    const args = ['-C', root, '--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all']
    execFile('git', args, { timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, env: childEnv() }, (error, stdout) => (error ? fail(error) : done(stdout)))
  })
}

/** Until when a repository too large to read is left alone, by root. An entry stays, so each root is logged once. */
const skipUntil = new Map<string, number>()

async function readMarks(root: string, run: (root: string) => Promise<string>): Promise<Map<string, GitMark>> {
  if (Date.now() < (skipUntil.get(root) ?? 0)) return new Map()
  try {
    return parseStatus(await run(root))
  } catch (reason) {
    const { killed, code } = reason as { killed?: boolean; code?: number | string }
    // Any other failure, such as a broken repository, is no marks without a word.
    if (killed || code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      if (!skipUntil.has(root)) console.warn(`No git marks for ${root}: git status ${killed ? 'took too long' : 'printed too much'}`)
      skipUntil.set(root, Date.now() + RETRY_MS)
    }
    return new Map()
  }
}

/**
 * One reader per tab read: each workspace with a file tab is asked once.
 * shortcut: paths are matched from the repository's root, so a workspace that is not one (a folder of
 * repositories) gets no marks; ask git per file's folder if that is ever needed.
 */
export function createGitStatus(run: (root: string) => Promise<string> = runStatus): GitStatus {
  const read = new Map<string, Promise<Map<string, GitMark>>>()
  return async (root, path) => {
    let marks = read.get(root)
    if (!marks) read.set(root, (marks = readMarks(root, run)))
    const known = await marks
    // macOS may list a name in NFD, while git reports NFC.
    return known.get(path) ?? known.get(path.normalize('NFC'))
  }
}
