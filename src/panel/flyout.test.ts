import { assert, test } from 'orca/testing'
import { agentFlyoutWidth, fitFlyoutWidth, flyoutCovers, flyoutLeft, flyoutTop } from './flyout'

// The usual sidebar (about 630 px) with the 288 px menu opened near its left edge.
const VIEWPORT = 630
const MENU = { left: 20, right: 308 }

test('a content-sized submenu that fits beside the menu is placed right of it, not over it', () => {
  const width = fitFlyoutWidth(180, VIEWPORT)
  assert.equal(width, 180)
  assert.equal(flyoutCovers(MENU, width, VIEWPORT), false)
  assert.equal(flyoutLeft(MENU, width, VIEWPORT), 312)
})

test('the agent flyout keeps its fixed width and covers the menu in the same sidebar', () => {
  const width = agentFlyoutWidth(VIEWPORT)
  assert.equal(width, 416)
  assert.equal(flyoutCovers(MENU, width, VIEWPORT), true)
  assert.equal(flyoutLeft(MENU, width, VIEWPORT), VIEWPORT - 416 - 8)
})

test('a flyout with no room on the right goes left of the menu', () => {
  const menu = { left: 330, right: 618 }
  assert.equal(flyoutCovers(menu, 180, VIEWPORT), false)
  assert.equal(flyoutLeft(menu, 180, VIEWPORT), 330 - 180 - 4)
})

test('a content-sized flyout is never wider than the panel', () => {
  assert.equal(fitFlyoutWidth(900, 300), 284)
  assert.equal(agentFlyoutWidth(300), 284)
})

test('the flyout is level with its anchor and kept inside the panel', () => {
  assert.equal(flyoutTop(200, 100, 600), 195)
  assert.equal(flyoutTop(560, 100, 600), 492)
  assert.equal(flyoutTop(0, 100, 600), 8)
})
