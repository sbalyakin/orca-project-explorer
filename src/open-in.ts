// The applications of Orca's `Open in`: the list, and a folder opened in one of them. How Orca itself runs their commands and what is
// done otherwise here: docs/open-in.md. Where the list is stored: docs/workspace-calls.md.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { readStoredApplications, record } from './apptheme'
import { childEnv, findProgram } from './catalog/run'
import type { OrcaLink } from './orca-link'
import type { OpenInApplication } from './types'

type Application = OpenInApplication & { command: string }

/** How long a started command is watched: one that fails later is not told, one that keeps running does not hold the answer. */
const WATCH_MS = 1500

/** Orca's list in its order, without entries that lack a field; rejects when it cannot be read. */
export async function readApplications(link: OrcaLink): Promise<Application[]> {
  const answer = record(await link.runtime('settings.get', {}).catch(() => null))
  const given = record(answer?.settings)?.openInApplications
  const list = Array.isArray(given) ? given : await readStoredApplications()
  const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
  return (Array.isArray(list) ? list : []).flatMap((entry: unknown) => {
    const { id, label, command } = record(entry) ?? {}
    return isText(id) && isText(label) && isText(command) ? [{ id, label, command: command.trim() }] : []
  })
}

const inBundle = (app: string, ...programs: string[]): string[] => programs.map((program) => join(`${app}.app`, 'Contents/Resources/app/bin', program))

/** Where Orca looks for an editor that is not on PATH, in an `Applications` folder. */
const BUNDLED = new Map([
  ['code', inBundle('Visual Studio Code', 'code')],
  ['code-insiders', inBundle('Visual Studio Code - Insiders', 'code')],
  ['cursor', [...inBundle('Cursor', 'cursor', 'code'), ...inBundle('Grok Build', 'cursor', 'grok-build', 'code')]],
  ['grok-build', inBundle('Grok Build', 'grok-build', 'cursor', 'code')],
  ['zed', ['Zed.app', 'Zed Preview.app', 'Zed Nightly.app'].map((app) => join(app, 'Contents/MacOS/cli'))]
])

function findBundled(name: string): string | undefined {
  const folders = ['/Applications', join(homedir(), 'Applications')]
  return (BUNDLED.get(name) ?? []).flatMap((path) => folders.map((folder) => join(folder, path))).find((path) => existsSync(path))
}

/** The program and arguments that open the folder. The folder is always an argument by itself, never a part of a shell's text. */
function toRun(command: string, folder: string): [program: string, args: string[]] {
  const quoted = /^(["']).*\1$/.test(command) && command.indexOf(command[0]!, 1) === command.length - 1
  const path = quoted ? command.slice(1, -1) : command
  const isProgram = path.startsWith('/') && (quoted || !/\s/.test(path) || existsSync(path))
  if (!isProgram && /\s/.test(command)) return ['/bin/sh', ['-c', `${command} "$1"`, 'sh', folder]]
  const program = isProgram ? path : (findProgram(command) ?? findBundled(command) ?? command)
  const opensNewWindow = ['cursor', 'grok-build'].includes(basename(program).toLowerCase()) || /\/(Cursor|Grok Build)\.app\/Contents\/Resources\/app\/bin\/code$/i.test(program)
  return [program, opensNewWindow ? ['--new-window', folder] : [folder]]
}

/** What Orca sets for the plugin host alone. An editor would hand it on to its terminals, where git could then not ask for a login. */
const HOST_ONLY = [
  'GIT_TERMINAL_PROMPT', 'BUN_OPTIONS', 'BUN_BE_BUN', 'ELECTRON_RUN_AS_NODE', 'NODE_CHANNEL_FD', 'NODE_CHANNEL_SERIALIZATION_MODE',
  'ORCA_APP_RESOURCES_PATH', 'ORCA_PLUGIN_HOST_STRUCTURED_IPC', 'ORCA_USER_DATA_PATH'
]

/** Starts a program that outlives the worker; rejects with the reason when it does not start or fails at once. */
function start(program: string, args: string[]): Promise<void> {
  const env = Object.fromEntries(Object.entries(childEnv()).filter(([name]) => !HOST_ONLY.includes(name)))
  return new Promise((done, fail) => {
    const child = spawn(program, args, { detached: true, stdio: 'ignore', env })
    const timer = setTimeout(done, WATCH_MS)
    const failed = (code: string | number | null): void => {
      clearTimeout(timer)
      // A shell answers 127 and 126 for what a start by itself fails with.
      if (code === 'ENOENT' || code === 127) fail(new Error('was not found'))
      else if (code === 'EACCES' || code === 126) fail(new Error('cannot be run'))
      else fail(new Error(typeof code === 'number' ? `ended with exit code ${code}` : `failed${code ? ` with ${code}` : ''}`))
    }
    child.on('error', (error) => failed((error as { code?: string }).code ?? null))
    child.on('exit', (code) => {
      if (code !== 0) return failed(code)
      clearTimeout(timer)
      done()
    })
    child.unref()
  })
}

/** Opens a folder of this Mac in the application with this id. */
export async function openIn(link: OrcaLink, applicationId: string, folder: string): Promise<void> {
  const applications = await readApplications(link).catch(() => {
    throw new Error('Could not read the applications from the settings of Orca')
  })
  const application = applications.find(({ id }) => id === applicationId)
  if (!application) throw new Error('Orca no longer has this application in its settings')
  if (!existsSync(folder)) throw new Error('The folder was not found. It may have been moved or deleted.')
  const { label, command } = application
  await start(...toRun(command, folder)).catch((error: Error) => {
    throw new Error(`Could not open ${label}: its command “${command}” ${error.message}`)
  })
}
