// How Orca 1.4.304 paints a letters mark: tinted background and same-hue text per theme (`mj`, defined
// as `Dye` in `store-Dsraigr8.js`) and the font size relative to the box (`H`, `z`, `I` in
// `repo-icon-Drchgzmi.js`). No DOM.
import { DEFAULT_BADGE_COLOR, normalizeBadgeColor } from '../repo-mark'
import { type ColorScheme, channelsLuminance, contrastRatio, hexChannels, ROW_SURFACE, shiftedColor } from './group-color'

const BACKGROUND_ALPHA = 0.2
const TEXT_START_SHIFT = 0.6
const TEXT_MIN_CONTRAST = 6

export type MarkColors = { background: string; foreground: string }

/** Orca's `mj`: a 20% tint of the colour and text moved toward black (light) or white (dark) until contrast >= 6. */
export function markColors(value: unknown, scheme: ColorScheme): MarkColors {
  const color = normalizeBadgeColor(value) ?? DEFAULT_BADGE_COLOR
  const channels = hexChannels(color)
  const luminance = channelsLuminance(channels)
  const tooFaint = (scheme === 'dark' && luminance < 0.06) || (scheme === 'light' && luminance > 0.85)
  const base = tooFaint ? hexChannels(shiftedColor(color, scheme, TEXT_START_SHIFT)) : channels
  const surface = base.map((value, index) => Math.round(value * BACKGROUND_ALPHA + ROW_SURFACE[scheme][index] * (1 - BACKGROUND_ALPHA)))
  let shift = TEXT_START_SHIFT
  while (shift < 1 && contrastRatio(hexChannels(shiftedColor(color, scheme, shift)), surface) < TEXT_MIN_CONTRAST) shift = Math.min(1, shift + 0.05)
  return { background: `rgba(${base.join(', ')}, ${BACKGROUND_ALPHA})`, foreground: shiftedColor(color, scheme, shift) }
}

/** Orca's `I`: glyph widths in em; digits and other characters use the fallbacks below. */
const GLYPH_WIDTHS: Record<string, number> = {
  I: 0.3, J: 0.52, L: 0.56, F: 0.58, E: 0.6, T: 0.62, Z: 0.62, S: 0.63, P: 0.64, Y: 0.64, B: 0.66, R: 0.66, X: 0.66,
  K: 0.67, V: 0.67, A: 0.68, C: 0.7, D: 0.72, U: 0.72, G: 0.73, H: 0.73, N: 0.74, O: 0.76, Q: 0.76, M: 0.86, W: 0.96
}
const DIGIT_WIDTH = 0.62
const OTHER_WIDTH = 1
const MAX_SCALE = { one: 0.72, two: 0.8 }
const MAX_TEXT_WIDTH = 0.8

/** Orca's `H` (with `z`): the font size as a fraction of the box height. */
export function lettersFontScale(text: string): number {
  const width = Array.from(text.toUpperCase()).reduce((sum, char) => sum + (GLYPH_WIDTHS[char] ?? (/\p{N}/u.test(char) ? DIGIT_WIDTH : OTHER_WIDTH)), 0)
  const cap = Array.from(text).length > 1 ? MAX_SCALE.two : MAX_SCALE.one
  return Math.min(cap, MAX_TEXT_WIDTH / Math.max(width, 0.01))
}
