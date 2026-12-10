// Colours of user-made project groups: Orca's 8 project colours and the contrast-shifted name shade. No DOM.
// Palette copied from Orca's `src/shared/repository/appearance/repo-badge-color.ts` (`REPO_COLORS`).

/** Orca's `REPO_COLORS`, in the order its colour section shows them. */
export const GROUP_COLORS = [
  { value: '#737373', name: 'Neutral' },
  { value: '#ef4444', name: 'Red' },
  { value: '#f97316', name: 'Orange' },
  { value: '#eab308', name: 'Yellow' },
  { value: '#22c55e', name: 'Green' },
  { value: '#14b8a6', name: 'Teal' },
  { value: '#8b5cf6', name: 'Purple' },
  { value: '#ec4899', name: 'Pink' }
] as const

/** Orca's `DEFAULT_REPO_BADGE_COLOR`: a group with it (or with none) draws as an uncoloured group. */
export const NEUTRAL_GROUP_COLOR = '#737373'

const HEX_COLOR_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

export type GroupPaint = { icon: string; nameLight: string; nameDark: string }

/** How a group row is painted: the raw colour for the icon and a name shade per theme; `null` keeps the default look. */
export function groupPaint(value: unknown): GroupPaint | null {
  const color = rowGroupColor(value)
  if (!color) return null
  return { icon: color, nameLight: groupNameShade(color, 'light'), nameDark: groupNameShade(color, 'dark') }
}

/** The palette colour `value` names (case-insensitive, 3-digit hex expanded), else `null`. */
export function normalizeGroupColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(HEX_COLOR_PATTERN)
  if (!match) return null
  const raw = match[1].toLowerCase()
  const hex = `#${raw.length === 3 ? [...raw].map((part) => part + part).join('') : raw}`
  return GROUP_COLORS.some((color) => color.value === hex) ? hex : null
}

/** The colour a group row is painted with, or `null` for an uncoloured (absent, unknown or neutral) group. */
export function rowGroupColor(value: unknown): string | null {
  const color = normalizeGroupColor(value)
  return color === NEUTRAL_GROUP_COLOR ? null : color
}

const NAME_MIN_CONTRAST = 4.5 // WCAG AA for normal text
const NAME_SHIFT_STEPS = 20 // shift goes 0, 0.05, ..., 1
// Orca's worst-case sidebar card surfaces: --worktree-sidebar-accent (#353535 dark, #eaeaea light).
const ROW_SURFACE = { dark: [53, 53, 53], light: [234, 234, 234] }

export type ColorScheme = 'light' | 'dark'

export function hexChannels(hex: string): number[] {
  return [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16))
}

function toHex(channels: readonly number[]): string {
  return `#${channels.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
}

function channelsLuminance(channels: readonly number[]): number {
  const [r, g, b] = channels.map((value) => {
    const unit = value / 255
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: readonly number[], b: readonly number[]): number {
  const [light, dark] = [channelsLuminance(a), channelsLuminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** `color` (a 6-digit hex) moved by `shift` (0..1) toward black (light scheme) or white (dark scheme). */
export function shiftedColor(color: string, scheme: ColorScheme, shift: number): string {
  const target = scheme === 'dark' ? 255 : 0
  return toHex(hexChannels(color).map((value) => Math.round(value + (target - value) * shift)))
}

/** The smallest shift in 0.05 steps that gives `color` contrast >= 4.5 against the plain row surface. */
export function groupNameShift(color: string, scheme: ColorScheme): number {
  let step = 0
  while (step < NAME_SHIFT_STEPS) {
    const shade = hexChannels(shiftedColor(color, scheme, step / NAME_SHIFT_STEPS))
    if (contrastRatio(shade, ROW_SURFACE[scheme]) >= NAME_MIN_CONTRAST) break
    step += 1
  }
  return step / NAME_SHIFT_STEPS
}

/** The group name colour: the raw colour, darkened (light theme) or lightened (dark theme) just enough to be readable. */
export function groupNameShade(color: string, scheme: ColorScheme): string {
  return shiftedColor(color, scheme, groupNameShift(color, scheme))
}
