// Runs agent CLIs from the worker. A GUI-launched Orca has a thin PATH, so commands are looked up in
// the usual install folders too.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const EXTRA_DIRS = ['.local/bin', '.opencode/bin', '.bun/bin', '.npm-global/bin', '.cargo/bin']
const SYSTEM_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']

function searchDirs(): string[] {
  const home = homedir()
  const fromPath = (process.env.PATH ?? '').split(':').filter(Boolean)
  return [...new Set([...fromPath, ...EXTRA_DIRS.map((dir) => join(home, dir)), ...SYSTEM_DIRS])]
}

/** The first of `names` found in PATH or a usual install folder, as an absolute path. */
export function findCommand(names: readonly string[], extraPaths: readonly string[] = []): string | null {
  for (const absolute of extraPaths) if (existsSync(absolute)) return absolute
  const dirs = searchDirs()
  for (const name of names) {
    for (const dir of dirs) {
      const path = join(dir, name)
      if (existsSync(path)) return path
    }
  }
  return null
}

/** The environment children run in: ours, with the search folders on PATH so shebangs resolve. */
export function childEnv(): Record<string, string | undefined> {
  return { ...process.env, PATH: searchDirs().join(':') }
}
