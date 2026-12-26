// Runs the `orca` CLI from the worker: the one place that starts it. A GUI-launched Orca has a thin PATH, so the
// command is looked up in the usual install folders too.
import { execFile, type ExecError } from 'node:child_process'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const APP_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'
const EXTRA_DIRS = ['.local/bin', '.opencode/bin', '.bun/bin', '.npm-global/bin', '.cargo/bin']
const SYSTEM_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
const TIMEOUT_MS = 15_000
/** Enough for `orca agent list`, which carries the last reply of every agent. */
const MAX_BUFFER = 64 * 1024 * 1024

function searchDirs(): string[] {
  const home = homedir()
  const fromPath = (process.env.PATH ?? '').split(':').filter(Boolean)
  return [...new Set([...fromPath, ...EXTRA_DIRS.map((dir) => join(home, dir)), ...SYSTEM_DIRS])]
}

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** The first program with this name in PATH or a usual install folder. */
export function findProgram(name: string): string | undefined {
  return searchDirs().map((dir) => join(dir, name)).find(isProgram)
}

/** The app's own `orca`, else the first one in PATH or a usual install folder. */
function findOrca(): string | undefined {
  return existsSync(APP_CLI) ? APP_CLI : findProgram('orca')
}

/** The environment children run in: ours, with the search folders on PATH so shebangs resolve. */
export function childEnv(): Record<string, string | undefined> {
  return { ...process.env, PATH: searchDirs().join(':') }
}

/** Orca answered `ok: false`, whatever the exit code; any other failure gave no such answer. */
export class OrcaRefusal extends Error {
  /** Orca's `error.code`, as `capability_unsupported`. */
  code: unknown

  constructor(message: string, code: unknown) {
    super(message)
    this.code = code
  }
}

/**
 * Checks the output of an `orca ... --json` call. Returns `null` on success, or the error to reject with:
 * `orca` writes `{"ok":false,"error":{"message":...}}` to stdout even when stderr is empty.
 */
export function parseOrcaJsonError(stdout: string, stderr: string, error: Error | null, fallback: string): Error | null {
  let reply: { ok?: unknown; result?: unknown; error?: { code?: unknown; message?: unknown } } | null = null
  try {
    reply = JSON.parse(stdout) as { ok?: unknown; result?: unknown; error?: { code?: unknown; message?: unknown } }
  } catch {
    // Non-JSON output counts as success when the process exited cleanly.
  }
  const ok = !error && reply?.ok !== false
  if (ok) return null
  const message = typeof reply?.error?.message === 'string' ? reply.error.message.trim() : ''
  // The end of what the command printed, but the start of Node's own text: `endedError` knows it by that.
  const text = message || stderr.trim().slice(-300) || (error?.message.trim() || fallback).slice(0, 300)
  if (reply?.ok === false) return new OrcaRefusal(text, reply.error?.code)
  // `result`: `worktree rm` exits with 1 and still answers `ok: true` when it kept the workspace.
  return Object.assign(new Error(text, { cause: error }), { result: reply?.result })
}

/** Says how a command run with this time limit ended where Node's own text is only `Command failed: …`. */
export function endedError(error: Error, timeoutMs: number): Error {
  if (!(error.cause instanceof Error)) return error
  const { killed, signal, code } = error.cause as ExecError
  if (killed) return new Error(`timed out after ${timeoutMs / 1000} s`)
  if (error.message.startsWith('Command failed')) return new Error(`the orca command ended with ${signal ?? `exit code ${code}`}`)
  return error
}

/** Runs `orca <args>` and answers its output; rejects with Orca's message, or `fallback` when there is none. Tests pass their own `cli`. */
export function runOrca(args: string[], fallback: string, timeoutMs = TIMEOUT_MS, cli = findOrca()): Promise<string> {
  if (!cli) return Promise.reject(new Error('the orca command was not found'))
  return new Promise((resolve, reject) => {
    execFile(cli, args, { timeout: timeoutMs, maxBuffer: MAX_BUFFER, env: childEnv() }, (error, stdout, stderr) => {
      const failure = parseOrcaJsonError(stdout, stderr, error, fallback)
      if (failure === null) resolve(stdout)
      else reject(failure)
    })
  })
}
