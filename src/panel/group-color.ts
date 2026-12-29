// Colours of user-made project groups: Orca's tab colours and the contrast-shifted name shade. No DOM.
import { chosenColor, normalizeBadgeColor } from '../repo-mark'
import { TAB_COLORS } from '../tab-colors'

/** Groups had Orca's project colours before its tab colours; only the purple differs. */
const OLD_PURPLE = '#8b5cf6'
const PURPLE = '#a855f7'

export type GroupPaint = { icon: string; nameLight: string; nameDark: string }

/** How a group row is painted: the raw colour for the icon and a name shade per theme; `null` keeps the default look. */
export function groupPaint(value: unknown): GroupPaint | null {
  return paintOf(normalizeGroupColor(value))
}

/** The same for a project, whose colour may be any hex; `null` when it is unknown or Orca's default grey, which only the icon shows. */
export function projectPaint(value: unknown): GroupPaint | null {
  return paintOf(chosenColor(value))
}

function paintOf(color: string | null): GroupPaint | null {
  return color ? { icon: color, nameLight: groupNameShade(color, 'light'), nameDark: groupNameShade(color, 'dark') } : null
}

/** The one of `TAB_COLORS` that `value` names (case-insensitive, 3-digit hex expanded), else `null`: an uncoloured group. */
export function normalizeGroupColor(value: unknown): string | null {
  const hex = normalizeBadgeColor(value)
  const color = hex === OLD_PURPLE ? PURPLE : hex
  return TAB_COLORS.some((entry) => entry.value === color) ? color : null
}

const NAME_MIN_CONTRAST = 4.5 // WCAG AA for normal text
const NAME_SHIFT_STEPS = 20 // shift goes 0, 0.05, ..., 1
// Orca's worst-case sidebar card surfaces: --worktree-sidebar-accent (#353535 dark, #eaeaea light).
export const ROW_SURFACE ={ dark: [53, 53, 53], light: [234, 234, 234] }

export type ColorScheme = 'light' | 'dark'

export function hexChannels(hex: string): number[] {
  return [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16))
}

function toHex(channels: readonly number[]): string {
  return `#${channels.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
}

export function channelsLuminance(channels: readonly number[]): number {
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
