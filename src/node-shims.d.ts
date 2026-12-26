// The Node APIs the worker uses; the plugin ships no @types/node.
declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}
declare module 'node:fs' {
  export const constants: { X_OK: number }
  /** Throws when this access is not given. */
  export function accessSync(path: string, mode: number): void
  export function existsSync(path: string): boolean
  export function statSync(path: string): { isFile(): boolean }
  export function readFileSync(path: string, encoding: 'utf8'): string
}
declare module 'node:fs/promises' {
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function readFile(path: string): Promise<{ length: number; toString(encoding: 'base64'): string }>
  export function realpath(path: string): Promise<string>
  export function mkdir(path: string, options?: { recursive?: boolean }): Promise<void>
  export function mkdtemp(prefix: string): Promise<string>
  export function writeFile(path: string, data: string): Promise<void>
  export function symlink(target: string, path: string): Promise<void>
  export function rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>
}
declare module 'node:path' {
  export function basename(path: string): string
  export function dirname(path: string): string
  export function join(...parts: string[]): string
  export function resolve(...parts: string[]): string
  export const sep: string
}
declare module 'node:url' {
  export function fileURLToPath(url: string): string
  export function pathToFileURL(path: string): { href: string }
}
declare module 'node:child_process' {
  type Stream = { setEncoding(encoding: 'utf8'): void; on(event: 'data', listener: (chunk: string) => void): void }
  export type ChildProcess = {
    stdin: { write(text: string): void; end(): void; on(event: 'error', listener: () => void): void }
    stdout: Stream
    stderr: Stream
    kill(): void
    on(event: 'error', listener: (error: Error) => void): void
    on(event: 'close' | 'exit', listener: (code: number | null) => void): void
    /** Lets the worker end while the child runs. */
    unref(): void
  }
  export function spawn(
    command: string,
    args: readonly string[],
    options?: { cwd?: string; env?: Record<string, string | undefined>; stdio?: 'pipe' | 'ignore'; detached?: boolean }
  ): ChildProcess
  export function execFile(
    file: string,
    args: readonly string[],
    options: { timeout?: number; maxBuffer?: number; env?: Record<string, string | undefined>; cwd?: string },
    callback: (error: ExecError | null, stdout: string, stderr: string) => void
  ): ChildProcess
  /** `killed`: stopped by the time limit. `signal`: what ended the process, null when it exited with `code`. */
  export type ExecError = Error & { code?: number | string | null; killed?: boolean; signal?: string | null }
}
declare module 'node:module' {
  export function createRequire(path: string): (id: string) => unknown
}
declare const process: {
  env: Record<string, string | undefined>
  /** Electron's folder of the app's own files; absent in plain Node and in Orca's Bun runtime. */
  resourcesPath?: string
}
declare function fetch(
  url: string,
  init?: { signal?: unknown }
): Promise<{ ok: boolean; headers: { get(name: string): string | null }; arrayBuffer(): Promise<ArrayBuffer> }>
declare const Buffer: {
  from(data: ArrayBuffer): { length: number; toString(encoding: 'base64'): string }
}
