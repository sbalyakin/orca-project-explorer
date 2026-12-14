// Ports of Orca 1.4.304's project marks: the monogram it generates for a project without an icon and
// the palette colour it gives a default-coloured project. No I/O. Sources (compiled renderer assets):
// `repo-icon-Drchgzmi.js` (`F`, `N`, `P`), `repo-icon-Cuh4Xxwl.js` (`C`), `RepoMark-CC39uVOr.js`
// (`h`, `_`), `store-Dsraigr8.js` (`T_`, `C_`, `w_`).
import type { ProjectIcon } from './types'

/** Orca's `REPO_COLORS` (`C_`); the first is the default `w_`. */
export const PALETTE = ['#737373', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#8b5cf6', '#ec4899']
export const DEFAULT_BADGE_COLOR = PALETTE[0]
const HEX_COLOR = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** Orca's `T_`: a 6-digit lowercase hex, or `null` for anything that is not a hex colour. */
export function normalizeBadgeColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(HEX_COLOR)
  if (!match) return null
  const raw = match[1].toLowerCase()
  return `#${raw.length === 3 ? [...raw].map((part) => part + part).join('') : raw}`
}

const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'js', 'ts', 'jsx', 'tsx', 'py', 'rb', 'rs', 'io', 'com', 'org', 'net', 'dev', 'git'])

/** Orca's `N`: name words split at camelCase and letter/digit boundaries, stop words dropped unless that leaves none. */
function nameWords(name: string): string[] {
  const words = name
    .normalize('NFC')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{L})(\p{N})|(\p{N})(\p{L})/gu, '$1$3 $2$4')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
  const kept = words.filter((word) => !STOP_WORDS.has(word.toLowerCase()))
  return kept.length > 0 ? kept : words
}

/** Orca's `P`: an uppercase consonant letter. */
const isConsonant = (char: string): boolean => /\p{L}/u.test(char) && !/[AEIOUY]/.test(char)

/** Orca's `C`: the first two letters or digits of `text`, or `null` when it has none. */
export function sanitizeLetters(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const chars = Array.from(text.trim()).filter((char) => /[\p{L}\p{N}]/u.test(char))
  return chars.length > 0 ? chars.slice(0, 2).join('') : null
}

/** Orca's `F`: the first candidate monogram for `name` not in `taken` (case-insensitive), else the first one, else `?`. */
export function generateLetters(name: string, taken: Iterable<string> = []): string {
  return pickLetters(name, new Set(Array.from(taken, (text) => text.toUpperCase())))
}

function pickLetters(name: string, used: ReadonlySet<string>): string {
  const words = nameWords(name)
  if (words.length === 0) return '?'
  const [first, ...rest] = words.map((word) => Array.from(word.toUpperCase()))
  const head = first[0]
  const tail = first.slice(1)
  const candidates = [
    ...rest.map((word) => head + word[0]),
    head + (tail[0] ?? ''),
    ...tail.filter(isConsonant).map((char) => head + char),
    ...tail.map((char) => head + char),
    ...rest.map((word) => word[0] + (word[1] ?? '')),
    head
  ]
  let fallback: string | undefined
  for (const candidate of candidates) {
    const text = sanitizeLetters(candidate)
    if (!text) continue
    if (!used.has(text)) return text
    fallback ??= text
  }
  return fallback ?? '?'
}

export type MarkRow = { id: string; displayName: string; createdAt: number; icon?: ProjectIcon; badgeColor?: unknown }
export type Mark = { icon: ProjectIcon; color: string }

const LETTERS_GROUP = '\0letters'

/** Orca's `g`: the normalized colour, `null` when missing, invalid or the default. */
function chosenColor(value: unknown): string | null {
  const color = normalizeBadgeColor(value)
  return color && color !== DEFAULT_BADGE_COLOR ? color : null
}

/**
 * Orca's `RepoMark` `_` (with `h`), keyed by row id. Rows go in `createdAt` order (Orca sorts by
 * `addedAt`, which the CLI does not report), ties by id. User letters are reserved first; each
 * icon-less row gets generated letters not yet taken. Letters rows form one group, lucide rows one
 * group per name; a default-coloured member gets the next palette colour round-robin, skipping
 * colours other members chose. Emoji and image rows keep their own colour or the default.
 */
export function assignMarks(rows: readonly MarkRow[]): Map<string, Mark> {
  const sorted = [...rows].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
  const taken = new Set<string>()
  for (const row of sorted) if (row.icon?.type === 'letters') taken.add(row.icon.text.toUpperCase())
  const marks = new Map<string, Mark>()
  const groups = new Map<string, { row: MarkRow; icon: ProjectIcon }[]>()
  for (const row of sorted) {
    let icon = row.icon
    if (!icon) {
      const text = pickLetters(row.displayName, taken)
      taken.add(text)
      icon = { type: 'letters', text }
    }
    const group = icon.type === 'letters' ? LETTERS_GROUP : icon.type === 'lucide' ? icon.name : null
    if (group === null) marks.set(row.id, { icon, color: chosenColor(row.badgeColor) ?? DEFAULT_BADGE_COLOR })
    else {
      const members = groups.get(group)
      if (members) members.push({ row, icon })
      else groups.set(group, [{ row, icon }])
    }
  }
  for (const members of groups.values()) {
    const chosen = new Set(members.map(({ row }) => chosenColor(row.badgeColor)))
    const free = PALETTE.filter((color) => !chosen.has(color) && color !== DEFAULT_BADGE_COLOR)
    let next = 0
    for (const { row, icon } of members) {
      const color = chosenColor(row.badgeColor) ?? (free.length > 0 ? free[next++ % free.length] : DEFAULT_BADGE_COLOR)
      marks.set(row.id, { icon, color })
    }
  }
  return marks
}
