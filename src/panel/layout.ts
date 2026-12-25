// Where a row puts its indent and tree guides. Pure, so the arithmetic is tested without a DOM.
export const INDENT = 20 // per level, for folders and projects alike
export const GUTTER = 8 // the row's own 4px margin makes up the rest, so the open workspace's card has room for its border
const GUIDE_CENTER = 8 // a guide sits under the middle of the 16px cell an ancestor's first mark would take

export type RowLayout = {
  /** The row's left padding. */
  pad: number
  /** `left` of the guide line for each ancestor level, outermost first. */
  guides: number[]
}

export function rowLayout(depth: number): RowLayout {
  return {
    pad: GUTTER + depth * INDENT,
    guides: Array.from({ length: depth }, (_, level) => GUTTER + level * INDENT + GUIDE_CENTER)
  }
}

const GLINT = 56 // width of the streak in `.wave`'s mask (style.ts)
const GLINT_PAUSE = 127 // the way it goes unseen before it returns: 1 s
const GLINT_STEP = 8.33 // per tick of 1.05 s / 16, so 127px a second; as in `--period` (style.ts)

/** Ticks of one turn of the glint over a name `width` px wide: a wider name takes longer, the pause stays the same. */
export function glintTicks(width: number): number {
  return Math.ceil((width + GLINT + GLINT_PAUSE) / GLINT_STEP)
}
