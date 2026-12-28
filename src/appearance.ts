// Project icons and badge colours. The plugin host API leaves them out of `project.list`, so they
// come from `orca project list --json`, whose rows carry `repoIcon` and `badgeColor`.
import { readList, type OrcaLink } from './orca-link'
import { assignMarks, DEFAULT_BADGE_COLOR, normalizeBadgeColor } from './repo-mark'
import type { ProjectLook } from './tree'
import type { ProjectIcon } from './types'

export type LooksLoader = () => Promise<Map<string, ProjectLook>>
export type LooksCache = ReturnType<typeof createLooksCache>

function iconOf(value: unknown): ProjectIcon | undefined {
  if (!value || typeof value !== 'object') return undefined
  const icon = value as Record<string, unknown>
  if (icon.type === 'lucide' && typeof icon.name === 'string') return { type: 'lucide', name: icon.name }
  if (icon.type === 'emoji' && typeof icon.emoji === 'string') return { type: 'emoji', emoji: icon.emoji }
  if (icon.type === 'image' && typeof icon.src === 'string') return { type: 'image', src: icon.src }
  if (icon.type === 'letters' && typeof icon.text === 'string') return { type: 'letters', text: icon.text }
  return undefined
}

/**
 * Looks keyed by repository uuid, the id the host API gives a project. One CLI row can cover several
 * repositories (`sourceRepoIds`), and they share its icon.
 */
export function parseLooks(stdout: string): Map<string, ProjectLook> {
  const looks = new Map<string, ProjectLook>()
  let rows: unknown
  try {
    rows = (JSON.parse(stdout) as { result?: { projects?: unknown } }).result?.projects
  } catch {
    return looks
  }
  if (!Array.isArray(rows)) return looks
  const list = (rows as Record<string, unknown>[]).filter((row) => row && typeof row === 'object')
  const keyOf = (row: Record<string, unknown>, index: number): string => (typeof row.id === 'string' ? row.id : `\0${index}`)
  const marks = assignMarks(
    list.map((row, index) => ({
      id: keyOf(row, index),
      displayName: typeof row.displayName === 'string' ? row.displayName : '',
      createdAt: typeof row.createdAt === 'number' ? row.createdAt : 0,
      icon: iconOf(row.repoIcon),
      badgeColor: row.badgeColor
    }))
  )
  for (const [index, row] of list.entries()) {
    const look: ProjectLook = { ...marks.get(keyOf(row, index)) }
    const stored = normalizeBadgeColor(row.badgeColor) ?? DEFAULT_BADGE_COLOR
    if (stored !== look.color) look.badgeColor = stored
    const ids = Array.isArray(row.sourceRepoIds) ? row.sourceRepoIds : []
    for (const id of [row.id, ...ids]) if (typeof id === 'string') looks.set(id.replace(/^repo:/, ''), look)
  }
  return looks
}

const remoteImages = new Map<string, Promise<string | null>>()
const MAX_IMAGE_BYTES = 256 * 1024
const IMAGE_TIMEOUT_MS = 15_000

/** Orca's own favicon and avatar URLs, fetched here because the panel has no network. Cached per URL. */
function inlineRemote(src: string): Promise<string | null> {
  let cached = remoteImages.get(src)
  if (!cached) {
    cached = fetchDataUri(src)
    remoteImages.set(src, cached)
    // A failure is retried on the next load.
    void cached.then((uri) => { if (!uri) remoteImages.delete(src) })
  }
  return cached
}

async function fetchDataUri(src: string): Promise<string | null> {
  try {
    const response = await fetch(src, { signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) })
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || !type.startsWith('image/')) return null
    const bytes = Buffer.from(await response.arrayBuffer())
    return bytes.length > MAX_IMAGE_BYTES ? null : `data:${type.split(';')[0]};base64,${bytes.toString('base64')}`
  } catch {
    return null
  }
}

/** Swaps https image icons for data URIs; one that cannot be fetched is dropped, so the default folder shows. */
export async function inlineRemoteIcons(looks: Map<string, ProjectLook>): Promise<void> {
  const remote = [...new Set([...looks.values()].map((look) => look.icon).filter((icon) => icon?.type === 'image' && icon.src.startsWith('https:')))]
  await Promise.all(
    remote.map(async (icon) => {
      if (icon?.type !== 'image') return
      const uri = await inlineRemote(icon.src)
      if (uri) icon.src = uri
    })
  )
}

const lookSignature = (looks: Map<string, ProjectLook>): string => JSON.stringify([...looks])

/**
 * Looks change almost never, but loading them reads a list of hundreds of KB, and favicons from the network.
 * Every call answers from memory at once, `null` until the first load is done, and refreshes in the
 * background; `onChange` fires when a refresh brings different looks. A failed refresh (empty result)
 * keeps the earlier looks. A refresh asked during a load, which may have read the list before a change,
 * starts one more load after it. `refresh: false` only answers from memory.
 */
export function createLooksCache(
  load: LooksLoader,
  onChange: () => void = () => {}
): (refresh?: boolean) => Map<string, ProjectLook> | null {
  let looks: Map<string, ProjectLook> | null = null
  let signature = ''
  let running: Promise<void> | null = null
  const settle = (fresh: Map<string, ProjectLook>): void => {
    if (fresh.size === 0 && looks) return
    const next = lookSignature(fresh)
    const changed = !looks || next !== signature
    looks = fresh
    signature = next
    if (changed) onChange()
  }
  let again = false
  const start = (): void => {
    again = false
    running = load()
      .catch(() => new Map<string, ProjectLook>())
      .then(settle)
      .finally(() => {
        running = null
        if (again) start()
      })
  }
  return (refresh = true) => {
    if (refresh && running) again = true
    else if (refresh) start()
    return looks
  }
}

/** Never rejects: without the list every project simply keeps Orca's default icon. */
export async function fetchLooks(link: OrcaLink): Promise<Map<string, ProjectLook>> {
  const looks = parseLooks(await readList(link, 'project', 'Could not list the projects').catch(() => ''))
  await inlineRemoteIcons(looks)
  return looks
}
