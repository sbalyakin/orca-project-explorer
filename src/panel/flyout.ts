// Where a flyout (the agent setup, the project list, the `Move to group` submenu) goes beside the menu.
// A plugin cannot draw outside its frame, so all of it stays inside the panel.

/** Gap kept between a popover and the panel edge. */
export const FLYOUT_EDGE = 8
/** Gap between the menu and a flyout beside it. */
const GAP = 4
/** The agent setup flyout's width, as Orca's. */
const AGENT_FLYOUT_WIDTH = 416

export type Span = { left: number; right: number }

/** The agent flyout's fixed width, narrowed to the panel. */
export function agentFlyoutWidth(viewport: number): number {
  return Math.min(AGENT_FLYOUT_WIDTH, viewport - 2 * FLYOUT_EDGE)
}

/** A content-sized flyout (the `Move to group` submenu): its content's width, narrowed to the panel. */
export function fitFlyoutWidth(content: number, viewport: number): number {
  return Math.min(content, viewport - 2 * FLYOUT_EDGE)
}

/** True when a flyout of `width` fits neither right nor left of the menu, so it is drawn over it. */
export function flyoutCovers(menu: Span, width: number, viewport: number): boolean {
  return menu.right + GAP + width > viewport - FLYOUT_EDGE && menu.left - width - GAP < FLYOUT_EDGE
}

/** Right of the menu when there is room, else left, else over it at the panel's right edge (as Orca's submenu in a narrow window). */
export function flyoutLeft(menu: Span, width: number, viewport: number): number {
  let left = menu.right + GAP
  if (left + width > viewport - FLYOUT_EDGE) left = menu.left - width - GAP
  if (left < FLYOUT_EDGE) left = Math.max(FLYOUT_EDGE, viewport - width - FLYOUT_EDGE)
  return left
}

/** Level with the anchor row (its top minus the flyout's padding), kept inside the panel. */
export function flyoutTop(anchorTop: number, height: number, viewportHeight: number): number {
  return Math.max(FLYOUT_EDGE, Math.min(anchorTop - 5, viewportHeight - height - FLYOUT_EDGE))
}
