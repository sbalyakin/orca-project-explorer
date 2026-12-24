#!/usr/bin/env node
// Drags rows of the real panel in headless Chromium and checks what is drawn and saved. Not part of check.sh: it needs a browser.
//   node scripts/drag-scenario.mjs     exits 1 on the first difference or page error, naming the case
import { deepStrictEqual } from 'node:assert'
import { openPanel } from './panel.mjs'

const WAIT = { timeout: 5000 }
/** Listed directly in `Projects`; `web-platform` is open, with its three worktree rows under it. */
const ORDER = ['web-platform', 'api-gateway', 'analytics-db', 'design-system', 'mobile-app', 'tiny-router', 'cli-tools', 'ai-copilot', 'docs-site', 'orca-project-explorer'].map(demo)
const WEB_ROWS = ['demo:web-platform', 'demo:web-platform:main', 'demo:web-platform:auth', 'demo:web-platform:billing']
const MANUAL = { 'display:v1': { group: 'none', sort: 'manual' }, 'manualOrder:v1': { folder: [], flat: ORDER }, collapsed: [] }
const FAVORITES = ['tiny-router', 'cli-tools', 'docs-site'].map(demo)
const TEAM = { id: 'team', name: 'Team', projects: ['demo:docs-site'] }
/** What `marks` reads when no drag is on. */
const CLEAN = { lines: [], into: [], hints: [], lit: [], revealed: [], faded: [], chips: [], grabbing: false }

function demo(name) {
  return `demo:${name}`
}

function same(actual, expected, what) {
  try {
    deepStrictEqual(actual, expected)
  } catch (error) {
    throw new Error(`${what}\n${error.message}`)
  }
}

/** The panel after its first loads, with every write of a setting recorded. */
async function open(options) {
  const panel = await openPanel(options)
  try {
    await panel.page.waitForFunction(() => window.panelTest.storage['tree:v2'] && window.panelTest.storage['texts:v1'], null, WAIT)
    await panel.page.evaluate(() => {
      const settings = ['collapsed', 'display:v1', 'manualOrder:v1', 'favorites:v1', 'hidden:v1', 'groups:v1']
      const { set } = window.orca.storage
      window.panelTest.saved = []
      window.orca.storage.set = (key, value) => {
        if (settings.includes(key)) window.panelTest.saved.push([key, structuredClone(value)])
        return set(key, value)
      }
    })
    return panel
  } catch (error) {
    await panel.close()
    throw withPageErrors(error, panel.errors)
  }
}

function withPageErrors(error, errors) {
  return new Error([error.message, ...errors.map((text) => `page error: ${text}`)].join('\n'))
}

const saved = (page) => page.evaluate(() => window.panelTest.saved)
const opened = (page) => page.evaluate(() => window.panelTest.calls.filter(([name]) => name === 'workspace.open').map(([, input]) => input.workspaceId))
const rowKeys = (page, section) => page.locator(`.${section}-section .row`).evaluateAll((rows) => rows.map((row) => row.dataset.key))
const scrollTop = (page) => page.locator('.scroll').evaluate((list) => list.scrollTop)

async function rect(page, selector) {
  return page.locator(selector).evaluate((el) => {
    const { left, right, top, bottom, width, height } = el.getBoundingClientRect()
    return { left, right, top, bottom, width, height }
  })
}
const rowRect = (page, key) => rect(page, `.row[data-key="${key}"]`)

/** Everything a drag draws. A line counts only when its pseudo-element is really there; `left` is where it starts. */
const marks = (page) =>
  page.evaluate(() => {
    const keys = (selector) => [...document.querySelectorAll(selector)].map((row) => row.dataset.key)
    const sections = (name) => [...document.querySelectorAll(`.${name}`)].map((section) => section.classList[0])
    const lines = ['before', 'after'].flatMap((side) =>
      [...document.querySelectorAll(`.row.drop-${side}`)].map((row) => {
        const line = getComputedStyle(row, `::${side}`)
        return line.content === 'none' ? `${row.dataset.key} has no line` : { row: row.dataset.key, side, left: line.left }
      })
    )
    return {
      lines,
      into: keys('.row.drop-into'),
      hints: [...document.querySelectorAll('.drop-hint')].map((hint) => `${hint.parentElement.dataset.key}: ${hint.textContent}`),
      lit: [...sections('drop-target'), ...sections('drop-remove')],
      revealed: sections('drop-reveal'),
      faded: keys('.row.dragging'),
      chips: [...document.querySelectorAll('.drag-chip')].map((chip) => chip.textContent),
      grabbing: document.body.classList.contains('row-dragging')
    }
  })

async function press(page, key) {
  const { left, top, height } = await rowRect(page, key)
  const at = { x: left + 60, y: top + height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  return at
}

/** Presses a row and moves by exactly the threshold, so the drag is on. Read places after it: an empty section may appear above. */
async function grab(page, key) {
  const { x, y } = await press(page, key)
  await page.mouse.move(x, y + 4)
  same((await marks(page)).chips.length, 1, `a drag of ${key} starts`)
}

/** Moves to a part of a row: 0.1 is its top edge, 0.5 the middle, 0.9 the bottom edge. */
async function over(page, key, part) {
  const { left, top, height } = await rowRect(page, key)
  const at = { x: left + 80, y: top + height * part }
  await page.mouse.move(at.x, at.y)
  return at
}

async function overSection(page, section) {
  const { left, top, width, height } = await rect(page, `.${section}-section`)
  await page.mouse.move(left + width / 2, top + height / 2)
}

async function dropHere(page) {
  await page.mouse.up()
  same(await marks(page), CLEAN, 'nothing of the drag is left after the drop')
}

/** Lets the panel draw `count` frames. */
const frames = (page, count) =>
  page.evaluate(async (left) => {
    while (left-- > 0) await new Promise(requestAnimationFrame)
  }, count)

/** Gives a project a new name in the worker's answers and waits until the panel has taken the new tree: it stores it right after drawing. */
async function renameInTree(page, key, label) {
  await page.evaluate(
    ({ key, label }) => {
      const { replies, emit } = window.panelTest
      const rename = (nodes) => nodes.map((node) => ({ ...node, ...(node.key === key ? { label } : {}), children: rename(node.children) }))
      const tree = { ...replies['tree.load'], nodes: rename(replies['tree.load'].nodes) }
      replies['tree.load'] = replies['tree.status'] = tree
      emit('tree.changed', null)
    },
    { key, label }
  )
  await page.waitForFunction((label) => JSON.stringify(window.panelTest.storage['tree:v2']).includes(`"${label}"`), label, WAIT)
}
const rowLabel = (page, key) => page.locator(`.row[data-key="${key}"] .label`).textContent()

/** [name, options of `openPanel`, steps] */
const CASES = [
  ['reorder in Projects, Sort by: Manual', { storage: MANUAL }, async (page) => {
    same(await rowKeys(page, 'projects'), [...WEB_ROWS, ...ORDER.slice(1)], 'the rows before the drag')
    await grab(page, 'demo:api-gateway')
    const drag = { ...CLEAN, revealed: ['fav-section', 'hidden-section'], faded: ['demo:api-gateway'], chips: ['api-gateway'], grabbing: true }
    same(await marks(page), drag, 'over its own row')
    const at = await over(page, 'demo:mobile-app', 0.9)
    same(await marks(page), { ...drag, lines: [{ row: 'demo:tiny-router', side: 'before', left: '8px' }] }, 'the line at the bottom edge of mobile-app')
    const chip = await rect(page, '.drag-chip')
    same([chip.left, chip.top + chip.height / 2].map(Math.round), [at.x - 12, at.y].map(Math.round), 'the chip is at the pointer')
    await over(page, 'demo:tiny-router', 0.1)
    same(await marks(page), { ...drag, lines: [{ row: 'demo:tiny-router', side: 'before', left: '8px' }] }, 'the line at the top edge of tiny-router')
    await over(page, 'demo:orca-project-explorer', 0.9)
    same(await marks(page), { ...drag, lines: [{ row: 'demo:orca-project-explorer', side: 'after', left: '8px' }] }, 'the line under the last row')
    await over(page, 'demo:analytics-db', 0.1)
    same(await marks(page), drag, 'no line where the row already stands')
    await over(page, 'demo:mobile-app', 0.9)
    await dropHere(page)
    const order = ['web-platform', 'analytics-db', 'design-system', 'mobile-app', 'api-gateway', 'tiny-router', 'cli-tools', 'ai-copilot', 'docs-site', 'orca-project-explorer'].map(demo)
    same(await saved(page), [['manualOrder:v1', { folder: [], flat: order }]], 'the saved order')
    same(await rowKeys(page, 'projects'), [...WEB_ROWS, ...order.slice(1)], 'the rows after the drop')
  }],

  ['reorder an open project in Projects', { storage: MANUAL }, async (page) => {
    await grab(page, 'demo:web-platform')
    same((await marks(page)).faded, WEB_ROWS, 'the open rows fade with their project')
    await over(page, 'demo:analytics-db', 0.1)
    same((await marks(page)).lines, [{ row: 'demo:analytics-db', side: 'before', left: '8px' }], 'the line at the top edge of analytics-db')
    await dropHere(page)
    const order = [ORDER[1], ORDER[0], ...ORDER.slice(2)]
    same(await saved(page), [['manualOrder:v1', { folder: [], flat: order }]], 'the saved order')
  }],

  ['reorder in Favorites', { storage: { ...MANUAL, 'favorites:v1': FAVORITES } }, async (page) => {
    await grab(page, 'fav:demo:tiny-router')
    const drag = { ...CLEAN, revealed: ['hidden-section'], faded: ['fav:demo:tiny-router'], chips: ['tiny-router'], grabbing: true }
    await over(page, 'fav:demo:docs-site', 0.1)
    same(await marks(page), { ...drag, lines: [{ row: 'fav:demo:docs-site', side: 'before', left: '8px' }] }, 'the line at the top edge of docs-site')
    await over(page, 'fav:demo:docs-site', 0.9)
    same(await marks(page), { ...drag, lines: [{ row: 'fav:demo:docs-site', side: 'after', left: '8px' }] }, 'the line under the last favorite')
    await dropHere(page)
    const order = ['cli-tools', 'docs-site', 'tiny-router'].map(demo)
    same(await saved(page), [['favorites:v1', order]], 'the saved favorites')
    same(await rowKeys(page, 'fav'), order.map((key) => `fav:${key}`), 'the rows after the drop')
  }],

  ['drop out of Favorites', { storage: { ...MANUAL, 'favorites:v1': FAVORITES } }, async (page) => {
    await grab(page, 'fav:demo:cli-tools')
    await over(page, 'demo:mobile-app', 0.5)
    same((await marks(page)).lit, ['projects-section'], 'Projects is lit')
    await dropHere(page)
    same(await saved(page), [['favorites:v1', ['demo:tiny-router', 'demo:docs-site']]], 'the saved favorites')
  }],

  ['drop on the middle of a project opens New group', { storage: MANUAL }, async (page) => {
    await grab(page, 'demo:api-gateway')
    await over(page, 'demo:design-system', 0.5)
    const { lines, into, hints } = await marks(page)
    same({ lines, into, hints }, { lines: [], into: ['demo:design-system'], hints: ['demo:design-system: New group'] }, 'the highlight on design-system')
    await dropHere(page)
    same(await page.locator('.popover .options-title').allTextContents(), ['New group'], 'the form')
    same(await saved(page), [], 'nothing is saved before the name')
    await page.keyboard.type('Pair')
    await page.keyboard.press('Enter')
    const groups = (await saved(page)).filter(([key]) => key === 'groups:v1').map(([, value]) => value.map(({ name, projects }) => ({ name, projects })))
    same(groups, [[{ name: 'Pair', projects: ['demo:design-system', 'demo:api-gateway'] }]], 'the saved group')
  }],

  ['drop on a group row adds to the group', { storage: { ...MANUAL, 'manualOrder:v1': { folder: [], flat: ['group:team', ...ORDER] }, 'groups:v1': [TEAM] } }, async (page) => {
    await grab(page, 'demo:api-gateway')
    await over(page, 'group:team', 0.5)
    const { lines, into, hints } = await marks(page)
    same({ lines, into, hints }, { lines: [], into: ['group:team'], hints: ['group:team: Add to group'] }, 'the highlight on the group')
    await over(page, 'demo:docs-site', 0.9)
    // The next row's own line would start at 8px: this one is at the depth of the group's projects.
    same((await marks(page)).lines, [{ row: 'demo:web-platform', side: 'before', left: '28px' }], 'the line after the last project of the group')
    await over(page, 'group:team', 0.5)
    await dropHere(page)
    same(await saved(page), [['groups:v1', [{ ...TEAM, projects: ['demo:docs-site', 'demo:api-gateway'] }]]], 'the saved group')
    same((await rowKeys(page, 'projects')).slice(0, 3).sort(), ['demo:api-gateway', 'demo:docs-site', 'group:team'], 'the rows of the group')
  }],

  ['an empty Favorites appears and takes a project', { storage: MANUAL }, async (page) => {
    same(await page.locator('.fav-section').isVisible(), false, 'Favorites is shown before the drag')
    await grab(page, 'demo:mobile-app')
    same(await page.locator('.fav-section').isVisible(), true, 'Favorites is shown during the drag')
    same(await page.locator('.fav-section .section-count').textContent(), '0', 'its count')
    await overSection(page, 'fav')
    same((await marks(page)).lit, ['fav-section'], 'Favorites is lit')
    await dropHere(page)
    same(await saved(page), [['favorites:v1', ['demo:mobile-app']]], 'the saved favorites')
    same(await rowKeys(page, 'fav'), ['fav:demo:mobile-app'], 'the rows of Favorites after the drop')
  }],

  ['an empty Hidden appears and takes a project', { storage: MANUAL }, async (page) => {
    same(await page.locator('.hidden-section').isVisible(), false, 'Hidden is shown before the drag')
    await grab(page, 'demo:mobile-app')
    same(await page.locator('.hidden-section').isVisible(), true, 'Hidden is shown during the drag')
    same(await page.locator('.hidden-section .section-count').textContent(), '0', 'its count')
    await overSection(page, 'hidden')
    same((await marks(page)).lit, ['hidden-section'], 'Hidden is lit')
    await dropHere(page)
    same(await saved(page), [['hidden:v1', ['demo:mobile-app']]], 'the saved hidden projects')
    same((await rowKeys(page, 'projects')).includes('demo:mobile-app'), false, 'the project is still in Projects')
  }],

  ['Escape cancels a drag', { storage: MANUAL }, async (page) => {
    for (const [part, what] of [[0.9, 'lines'], [0.5, 'hints']]) {
      await grab(page, 'demo:api-gateway')
      await over(page, 'demo:mobile-app', part)
      const during = await marks(page)
      same([during[what].length, during.faded.length, during.chips.length], [1, 1, 1], `${what}, faded rows and chips before Escape`)
      await page.keyboard.press('Escape')
      same(await marks(page), CLEAN, 'nothing of the drag is left after Escape')
      same(await page.locator('.fav-section, .hidden-section').evaluateAll((all) => all.map((section) => section.hidden)), [true, true], 'the empty sections are gone')
      await over(page, 'demo:cli-tools', 0.9)
      same(await marks(page), CLEAN, 'a move after Escape draws nothing')
      await page.mouse.up()
      same(await saved(page), [], 'nothing is saved')
      same(await opened(page), [], 'no row is opened')
    }
  }],

  ['a press below the threshold is a click', { storage: MANUAL }, async (page) => {
    const { x, y } = await press(page, 'demo:tiny-router')
    await page.mouse.move(x, y + 3)
    same(await marks(page), CLEAN, 'no drag after 3 px')
    await page.mouse.up()
    same(await opened(page), ['demo:tiny-router'], 'the opened workspaces')
    same(await saved(page), [], 'nothing is saved')
  }],

  ['the click after a drag opens nothing', { storage: MANUAL }, async (page) => {
    // The release does click; the panel stops that click before it gets to the list.
    await page.evaluate(() => {
      window.panelTest.clicks = { page: 0, list: 0 }
      window.addEventListener('click', () => window.panelTest.clicks.page++, true)
      document.querySelector('.scroll').addEventListener('click', () => window.panelTest.clicks.list++)
    })
    await grab(page, 'demo:api-gateway')
    await over(page, 'demo:mobile-app', 0.9)
    await dropHere(page)
    same(await page.evaluate(() => window.panelTest.clicks), { page: 1, list: 0 }, 'the clicks after the drop')
    same(await opened(page), [], 'the opened workspaces')
    const { left, top, height } = await rowRect(page, 'demo:tiny-router')
    await page.mouse.click(left + 60, top + height / 2)
    same(await opened(page), ['demo:tiny-router'], 'the opened workspaces after the next click')
  }],

  ['a tree update waits for the end of the drag', { storage: MANUAL }, async (page) => {
    await grab(page, 'demo:api-gateway')
    await over(page, 'demo:mobile-app', 0.9)
    const during = await marks(page)
    await renameInTree(page, 'demo:cli-tools', 'renamed-once')
    same(await rowLabel(page, 'demo:cli-tools'), 'cli-tools', 'the name during the drag')
    same(await marks(page), during, 'the drag goes on')
    await page.keyboard.press('Escape')
    same(await rowLabel(page, 'demo:cli-tools'), 'renamed-once', 'the name after Escape')
    await page.mouse.up()

    await grab(page, 'demo:api-gateway')
    await over(page, 'demo:mobile-app', 0.9)
    await renameInTree(page, 'demo:cli-tools', 'renamed-twice')
    same(await rowLabel(page, 'demo:cli-tools'), 'renamed-once', 'the name during the second drag')
    await dropHere(page)
    same(await rowLabel(page, 'demo:cli-tools'), 'renamed-twice', 'the name after a drop')
    same((await saved(page)).map(([key]) => key), ['manualOrder:v1'], 'the drop is saved')

    // The drop opens a form and saves nothing, and the form only marks its row: that alone must draw the update.
    await grab(page, 'demo:api-gateway')
    await over(page, 'demo:design-system', 0.5)
    await renameInTree(page, 'demo:cli-tools', 'renamed-thrice')
    same(await rowLabel(page, 'demo:cli-tools'), 'renamed-twice', 'the name during the third drag')
    await dropHere(page)
    same(await rowLabel(page, 'demo:cli-tools'), 'renamed-thrice', 'the name after a drop that opens a form')
  }],

  ['a focused workspace is revealed after the drag', { storage: MANUAL, height: 260 }, async (page) => {
    const last = 'demo:orca-project-explorer'
    await grab(page, 'demo:web-platform')
    await over(page, 'demo:web-platform:auth', 0.5)
    await page.evaluate((workspaceId) => window.panelTest.emit('workspace.changed', { context: { workspaceId } }), last)
    same([await scrollTop(page), await page.locator('.row.selected').count()], [0, 0], 'scroll and selected rows during the drag')
    await page.keyboard.press('Escape')
    same(await page.locator('.row.selected').evaluateAll((rows) => rows.map((row) => row.dataset.key)), [last], 'the selected row after the drag')
    const [row, list] = [await rowRect(page, last), await rect(page, '.scroll')]
    same(row.top >= list.top && row.bottom <= list.bottom, true, 'the selected row is in view')
    await page.mouse.up()
  }],

  // Tall enough to keep api-gateway away from the edge, where the list scrolls by itself.
  ['the wheel scrolls during a drag', { storage: MANUAL, height: 340 }, async (page) => {
    await grab(page, 'demo:web-platform')
    await over(page, 'demo:api-gateway', 0.9)
    same((await marks(page)).lines, [{ row: 'demo:analytics-db', side: 'before', left: '8px' }], 'the line before the wheel')
    const distance = (await rowRect(page, 'demo:design-system')).top - (await rowRect(page, 'demo:api-gateway')).top
    await page.mouse.wheel(0, distance)
    await page.waitForFunction((top) => Math.abs(document.querySelector('.scroll').scrollTop - top) < 1, distance, WAIT)
    await frames(page, 2)
    same((await marks(page)).lines, [{ row: 'demo:mobile-app', side: 'before', left: '8px' }], 'the line after the wheel, with the pointer at rest')
    await dropHere(page)
    same((await saved(page)).map(([, value]) => value.flat.slice(0, 5)), [['api-gateway', 'analytics-db', 'design-system', 'web-platform', 'mobile-app'].map(demo)], 'the saved order')
  }],

  ['the list scrolls at its edges during a drag', { storage: MANUAL, height: 260 }, async (page) => {
    await grab(page, 'demo:web-platform')
    const list = await rect(page, '.scroll')
    const max = await page.locator('.scroll').evaluate((el) => el.scrollHeight - el.clientHeight)
    same(max > 24, true, 'the list is longer than the panel')
    await page.evaluate(() => {
      window.panelTest.scrolls = []
      const el = document.querySelector('.scroll')
      el.addEventListener('scroll', () => window.panelTest.scrolls.push(el.scrollTop))
    })
    const x = list.left + 80
    const reaches = (top) => page.waitForFunction((top) => Math.abs(document.querySelector('.scroll').scrollTop - top) < 1, top, WAIT)
    await page.mouse.move(x, list.bottom - 26)
    await frames(page, 10)
    same(await scrollTop(page), 0, 'scroll 26 px above the bottom edge')
    await page.mouse.move(x, list.bottom - 22)
    await reaches(max)
    same(await page.evaluate(() => window.panelTest.scrolls.slice(0, 3)), [8, 16, 24], 'the first scroll steps')
    await page.mouse.move(x, list.top + 26)
    await frames(page, 10)
    same(Math.abs((await scrollTop(page)) - max) < 1, true, 'the list stays 26 px below the top edge')
    await page.mouse.move(x, list.top + 22)
    await reaches(0)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    same(await saved(page), [], 'nothing is saved')
  }],

  ['a menu opened during a press cancels it', { storage: MANUAL }, async (page) => {
    await page.locator('.projects-section .tree').focus()
    await page.keyboard.press('End')
    const { x, y } = await press(page, 'demo:web-platform')
    await page.keyboard.press('Shift+F10')
    same(await page.locator('.popover').count(), 1, 'the menu is open')
    const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('.row')?.dataset.key, { x, y: y + 10 })
    same(under, 'demo:web-platform', 'the row that gets the move: the menu does not cover it')
    await page.mouse.move(x, y + 10)
    same(await marks(page), CLEAN, 'no drag starts')
    await page.mouse.up()
  }]
]

async function runCase(options, steps) {
  const { page, errors, close } = await open(options)
  try {
    await steps(page)
    await frames(page, 2)
  } catch (error) {
    throw withPageErrors(error, errors)
  } finally {
    await close()
  }
  if (errors.length) throw new Error(`page error: ${errors.join('\n')}`)
}

for (const [name, options, steps] of CASES) {
  try {
    await runCase(options, steps)
    console.log(`ok   ${name}`)
  } catch (error) {
    console.error(`FAIL ${name}\n${error.message}`)
    process.exit(1)
  }
}
