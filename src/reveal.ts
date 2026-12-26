// Shows a file or a folder in Finder: the plugin host has no method for it.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import type { WorkspaceTab } from './types'

const TIMEOUT_MS = 10_000

type Run = (command: string, args: string[]) => Promise<void>

const runCommand: Run = (command, args) =>
  new Promise((done, fail) => {
    execFile(command, args, { timeout: TIMEOUT_MS }, (error) => (error ? fail(error) : done()))
  })

/** Selects the file (or a workspace's folder) in the folder that holds it, as Orca's `Reveal in Finder` does. */
export async function revealFile({ filePath, local }: Pick<WorkspaceTab, 'filePath' | 'local'>, run: Run = runCommand): Promise<void> {
  // An absolute path cannot be read as an option of `open`.
  if (!local || !filePath?.startsWith('/')) throw new Error('Finder can only show what is on this Mac')
  if (!existsSync(filePath)) throw new Error('Not found. It may have been moved or deleted.')
  await run('/usr/bin/open', ['-R', filePath])
}
