#!/usr/bin/env node
// Drags rows of the real panel in headless Chromium and checks what is drawn and saved.
//   node scripts/drag-scenario.mjs     exits 1 on a difference or a page error, naming each failed case
import { answerHidden, demo, frames, holdHidden, rect, regrouped, rowKeys, rowRect, runCases, same, saved, WAIT } from './scenario.mjs'

/** Listed directly in `Projects`; `web-platform` is open, with its three worktree rows under it. */
const ORDER = ['web-platform', 'api-gateway', 'analytics-db', 'design-system', 'mobile-app', 'tiny-router', 'cli-tools', 'ai-copilot', 'docs-site', 'orca-project-explorer'].map(demo)
const WEB_ROWS = ['demo:web-platform', 'demo:web-platform:main', 'demo:web-platform:auth', 'demo:web-platform:billing']
const MANUAL = { 'display:v1': { group: 'none', sort: 'manual' }, 'manualOrder:v1': { folder: [], flat: ORDER }, collapsed: [] }
const FAVORITES = ['tiny-router', 'cli-tools', 'docs-site'].map(demo)
const TEAM = { id: 'team', name: 'Team', projects: ['demo:docs-site'] }
/** What `marks` reads when no drag is on. */
const CLEAN = { lines: [], into: [], hints: [], lit: [], revealed: [], faded: [], chips: [], grabbing: false }

const opened = (page) => page.evaluate(() => window.panelTest.calls.filter(([name]) => name === 'workspace.open').map(([, input]) => input.workspaceId))
/** Which projects the panel asked Orca to hide (true) or show. */
const hiddenInOrca = (page) => page.evaluate(() => window.panelTest.calls.filter(([name]) => name === 'project.setHidden').map(([, { workspaceId, hidden }]) => [workspaceId, hidden]))
const scrollTop = (page) => page.locator('.scroll').evaluate((list) => list.scrollTop)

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
  await page.waitForFunction((label) => JSON.stringify(window.panelTest.storage['tree:v3']).includes(`"${label}"`), label, WAIT)
}
const rowLabel = (page, key) => page.locator(`.row[data-key="${key}"] .label`).textContent()

async function dropOn(page, key, target, part) {
  await grab(page, key)
  await over(page, target, part)
  await dropHere(page)
}
/** The rows of a section as an outline of labels, the indent being the depth. */
const outline = (page, section = 'projects') =>
  page.locator(`.${section}-section .row`).evaluateAll((rows) => rows.map((el) => `${'  '.repeat(el.getAttribute('aria-level') - 1)}${el.querySelector('.label').textContent}`))
/** What the last change of each setting saved since `from`. */
const settings = async (page, from = 0) => Object.fromEntries((await saved(page)).slice(from))
const PAIR = { id: 'pair', name: 'Pair', projects: ['ai-copilot', 'docs-site'].map(demo) }
const SOLO = { id: 'solo', name: 'Solo', projects: [demo('cli-tools')] }
const GROUPED = { groups: [PAIR, SOLO], storage: { collapsed: [] } }
const GROUPED_MANUAL = { groups: [PAIR, SOLO], storage: { ...MANUAL, 'manualOrder:v1': { folder: [], flat: ['group:pair', 'group:solo', ...ORDER] } } }
const moved = (name, groupId) => ['project.setGroup', { workspaceId: demo(name), groupId }]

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
    same(await regrouped(page), [['group.create', { name: 'Pair', color: null, workspaceIds: ['demo:design-system', 'demo:api-gateway'] }]], 'what is asked of Orca')
    const order = [ORDER[0], ORDER[2], 'group:new-1', ...ORDER.slice(4)]
    same(await saved(page), [['manualOrder:v1', { folder: [], flat: order }]], 'the saved order')
    same((await outline(page)).slice(5, 8), ['Pair', '  api-gateway', '  design-system'], 'the group')
  }],

  ['the drop hint takes the place of the cache timer', { storage: MANUAL }, async (page) => {
    await page.evaluate((key) => {
      const { replies, emit } = window.panelTest
      const time = (nodes) => nodes.map((node) => ({ ...node, ...(node.key === key ? { cacheEndsAt: Date.now() - 1000 } : {}), children: time(node.children) }))
      replies['tree.load'] = replies['tree.status'] = { ...replies['tree.load'], nodes: time(replies['tree.load'].nodes) }
      emit('tree.changed', null)
    }, 'demo:design-system')
    const timer = page.locator('.row[data-key="demo:design-system"] .cache')
    await timer.waitFor(WAIT)
    await grab(page, 'demo:api-gateway')
    await over(page, 'demo:design-system', 0.5)
    same([(await marks(page)).hints, await timer.isVisible()], [['demo:design-system: New group'], false], 'the hint and the timer')
    await page.keyboard.press('Escape')
    same(await timer.isVisible(), true, 'the timer after the drag')
    await page.mouse.up()
  }],

  ['drop on a group row adds to the group', { groups: [TEAM], storage: { ...MANUAL, 'manualOrder:v1': { folder: [], flat: ['group:team', ...ORDER] } } }, async (page) => {
    await grab(page, 'demo:api-gateway')
    await over(page, 'group:team', 0.5)
    const { lines, into, hints } = await marks(page)
    same({ lines, into, hints }, { lines: [], into: ['group:team'], hints: ['group:team: Add to group'] }, 'the highlight on the group')
    await over(page, 'demo:docs-site', 0.9)
    // The next row's own line would start at 8px: this one is at the depth of the group's projects.
    same((await marks(page)).lines, [{ row: 'demo:web-platform', side: 'before', left: '28px' }], 'the line after the last project of the group')
    await over(page, 'group:team', 0.5)
    await dropHere(page)
    same([await regrouped(page), await saved(page)], [[moved('api-gateway', 'team')], []], 'what is asked of Orca and saved')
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
    await page.locator('.hidden-section .section-count', { hasText: '1' }).waitFor(WAIT)
    same([await hiddenInOrca(page), await saved(page)], [[['demo:mobile-app', true]], []], 'what is asked and saved')
    same((await rowKeys(page, 'projects')).includes('demo:mobile-app'), false, 'the project is still in Projects')
  }],

  ['a project goes to the place in a group where it is dropped, and out of it again', GROUPED_MANUAL, async (page) => {
    await dropOn(page, 'demo:tiny-router', 'demo:docs-site', 0.1)
    same((await outline(page)).slice(0, 6), ['Pair', '  ai-copilot', '  tiny-router', '  docs-site', 'Solo', '  cli-tools'], 'the groups after a drop before docs-site')
    await dropOn(page, 'demo:mobile-app', 'group:pair', 0.9)
    same((await outline(page)).slice(0, 5), ['Pair', '  mobile-app', '  ai-copilot', '  tiny-router', '  docs-site'], 'the group after a drop right under its own row')
    await grab(page, 'demo:docs-site')
    await over(page, 'demo:tiny-router', 0.9)
    same((await marks(page)).lines, [], 'the line where the row already stands in its group')
    await over(page, 'demo:mobile-app', 0.1)
    same((await marks(page)).lines, [{ row: 'demo:mobile-app', side: 'before', left: '28px' }], 'the line of a move inside the group')
    await dropHere(page)
    same((await outline(page)).slice(0, 5), ['Pair', '  docs-site', '  mobile-app', '  ai-copilot', '  tiny-router'], 'the group after a move inside it')
    await dropOn(page, 'demo:tiny-router', 'demo:cli-tools', 0.5)
    same((await outline(page)).slice(4, 7), ['Solo', '  cli-tools', '  tiny-router'], 'the other group after a drop on the lower half of its project')
    await grab(page, 'demo:cli-tools')
    await over(page, 'demo:analytics-db', 0.1)
    same((await marks(page)).lines, [{ row: 'demo:analytics-db', side: 'before', left: '8px' }], 'the line of a move out of the group')
    await dropHere(page)
    same((await outline(page)).slice(4, 12), ['Solo', '  tiny-router', 'web-platform', '  web-platform', '  feature/oauth-pkce', '  fix/invoice-tax', 'api-gateway', 'cli-tools'], 'a project dropped between the ungrouped ones')
    const before = await outline(page)
    await dropOn(page, 'demo:tiny-router', 'demo:analytics-db', 0.1)
    same(await outline(page), before.filter((name) => name !== 'Solo' && name !== '  tiny-router').toSpliced(10, 0, 'tiny-router'), 'the last project of a group takes the group with it')
  }],

  ['without Sort by: Manual a drop moves a project between groups and keeps the order', GROUPED, async (page) => {
    await grab(page, 'demo:api-gateway')
    await over(page, 'demo:mobile-app', 0.9)
    same((await marks(page)).lines, [], 'the line between two ungrouped projects')
    await dropHere(page)
    same(await regrouped(page), [], 'what a drop there asks of Orca')
    await dropOn(page, 'demo:api-gateway', 'demo:ai-copilot', 0.1)
    await dropOn(page, 'demo:ai-copilot', 'demo:design-system', 0.1)
    await dropOn(page, 'demo:docs-site', 'demo:cli-tools', 0.5)
    same(await regrouped(page), [moved('api-gateway', 'pair'), moved('ai-copilot', null), moved('docs-site', 'solo')], 'what a drop into a group, out of it and into another group asks')
    same((await outline(page)).filter((name) => /^(Pair|Solo|  (api|ai|docs|cli)-.*)$/.test(name)), ['Pair', '  api-gateway', 'Solo', '  cli-tools', '  docs-site'], 'the groups')
    same(await saved(page), [], 'what is saved')
  }],

  ['a user group moves whole: among the projects, to Favorites and to Hidden', { ...GROUPED_MANUAL, height: 900 }, async (page) => {
    await grab(page, 'group:pair')
    same((await marks(page)).faded, ['group:pair', 'demo:ai-copilot', 'demo:docs-site'], 'its rows fade')
    await over(page, 'demo:cli-tools', 0.9)
    same((await marks(page)).lines, [{ row: 'demo:web-platform', side: 'before', left: '8px' }], 'the line under the other group, not in it')
    await dropHere(page)
    same((await outline(page)).slice(0, 5), ['Solo', '  cli-tools', 'Pair', '  ai-copilot', '  docs-site'], 'the groups')
    await grab(page, 'group:pair')
    await overSection(page, 'fav')
    await dropHere(page)
    same([await outline(page, 'fav'), (await outline(page)).slice(0, 3)], [['Pair', '  ai-copilot', '  docs-site'], ['Solo', '  cli-tools', 'web-platform']], 'Favorites and Projects')
    await grab(page, 'group:solo')
    await overSection(page, 'hidden')
    await dropHere(page)
    await grab(page, 'fav:group:pair')
    await overSection(page, 'hidden')
    await dropHere(page)
    same([await outline(page, 'fav'), await outline(page, 'hidden'), (await outline(page))[0]], [[], ['Pair', '  ai-copilot', '  docs-site', 'Solo', '  cli-tools'], 'web-platform'], 'the three sections')
  }],

  ['drop out of Hidden', { hidden: ['demo:mobile-app'], groups: GROUPED.groups, storage: { collapsed: [], 'hidden:v1': ['group:solo'] } }, async (page) => {
    await grab(page, 'hidden:demo:mobile-app')
    await over(page, 'demo:design-system', 0.5)
    same([(await marks(page)).lit, (await marks(page)).hints], [['projects-section'], []], 'what is lit')
    await dropHere(page)
    await page.locator('.row[data-key="demo:mobile-app"]').waitFor(WAIT)
    same([await hiddenInOrca(page), await saved(page)], [[['demo:mobile-app', false]], []], 'what is asked and saved')
    await dropOn(page, 'hidden:group:solo', 'demo:design-system', 0.5)
    same(await saved(page), [['hidden:v1', []]], 'the saved hidden after the group')
    same((await outline(page)).includes('  cli-tools'), true, 'the project is back in its group')
  }],

  ['drop at a place in Favorites, and in a group there', { groups: GROUPED.groups, storage: { collapsed: [], 'favorites:v1': ['demo:mobile-app', 'group:pair', 'demo:web-platform:auth', 'demo:tiny-router'] }, height: 900 }, async (page) => {
    await dropOn(page, 'demo:api-gateway', 'fav:demo:web-platform:auth', 0.1)
    same(await outline(page, 'fav'), ['mobile-app', 'Pair', '  ai-copilot', '  docs-site', 'api-gateway', 'feature/oauth-pkce', 'tiny-router'], 'Favorites after a drop from Projects')
    await dropOn(page, 'demo:cli-tools', 'fav:demo:docs-site', 0.1)
    same(await outline(page, 'fav'), ['mobile-app', 'Pair', '  ai-copilot', '  cli-tools', '  docs-site', 'api-gateway', 'feature/oauth-pkce', 'tiny-router'], 'a project from another group')
    await dropOn(page, 'fav:demo:tiny-router', 'fav:group:pair', 0.9)
    same(await outline(page, 'fav'), ['mobile-app', 'Pair', '  tiny-router', '  ai-copilot', '  cli-tools', '  docs-site', 'api-gateway', 'feature/oauth-pkce'], 'a favorite dropped right under the row of the group')
    await dropOn(page, 'fav:demo:docs-site', 'fav:demo:tiny-router', 0.1)
    same((await outline(page, 'fav')).slice(1, 6), ['Pair', '  docs-site', '  tiny-router', '  ai-copilot', '  cli-tools'], 'a move inside the group')
    const before = await saved(page)
    await dropOn(page, 'fav:demo:docs-site', 'demo:orca-project-explorer', 0.5)
    same(await saved(page), before, 'what a drop of its project on Projects saves')
    await dropOn(page, 'demo:analytics-db', 'fav:group:pair', 0.5)
    same((await outline(page, 'fav')).slice(5, 7), ['  cli-tools', '  analytics-db'], 'a project dropped on the row of the group')
    await dropOn(page, 'demo:design-system', 'fav:group:pair', 0.9)
    same((await outline(page, 'fav')).slice(1, 4), ['Pair', '  design-system', '  docs-site'], 'a project dropped right under the row of the group')
    await grab(page, 'fav:demo:web-platform:auth')
    await over(page, 'fav:group:pair', 0.5)
    same((await marks(page)).into, [], 'a worktree over the group')
    await over(page, 'fav:demo:mobile-app', 0.1)
    await dropHere(page)
    same((await outline(page, 'fav')).slice(0, 2), ['feature/oauth-pkce', 'mobile-app'], 'a worktree moved among the favorites')
  }],

  ['a project dropped on a favorite makes a group in its place', { storage: { 'favorites:v1': ['demo:mobile-app', 'demo:tiny-router'], 'display:v1': { group: 'folder' }, collapsed: [] } }, async (page) => {
    await grab(page, 'demo:api-gateway')
    await over(page, 'demo:analytics-db', 0.5)
    same((await marks(page)).hints, [], 'the hint in Projects, where groups are not drawn')
    await over(page, 'fav:demo:mobile-app', 0.5)
    same((await marks(page)).hints, ['fav:demo:mobile-app: New group'], 'the hint in Favorites')
    await dropHere(page)
    await page.keyboard.type('Both')
    await page.keyboard.press('Enter')
    same(await outline(page, 'fav'), ['Both', '  mobile-app', '  api-gateway', 'tiny-router'], 'Favorites, with the project dropped on first')
    same(await settings(page), { 'favorites:v1': ['group:new-1', 'demo:tiny-router'], 'manualOrder:v1': { folder: [], flat: ['demo:mobile-app', 'demo:api-gateway'] } }, 'what is saved')
  }],

  ['a group made in Favorites takes the saved place of the project dropped on', { storage: { ...MANUAL, 'favorites:v1': ['demo:mobile-app'] } }, async (page) => {
    await dropOn(page, 'demo:api-gateway', 'fav:demo:mobile-app', 0.5)
    await page.keyboard.type('Both')
    await page.keyboard.press('Enter')
    same(await outline(page, 'fav'), ['Both', '  mobile-app', '  api-gateway'], 'Favorites')
    const flat = ORDER.filter((key) => key !== 'demo:api-gateway').map((key) => (key === 'demo:mobile-app' ? 'group:new-1' : key))
    same((await settings(page))['manualOrder:v1'], { folder: [], flat: [...flat, 'demo:mobile-app', 'demo:api-gateway'] }, 'the saved order')
  }],

  ['a project dropped on a group that Orca has deleted meanwhile changes nothing', { groups: [TEAM], storage: { ...MANUAL, 'favorites:v1': ['demo:tiny-router', 'group:team'] } }, async (page) => {
    await grab(page, 'fav:demo:tiny-router')
    await over(page, 'fav:group:team', 0.5)
    await page.evaluate(() => {
      const { panelTest } = window
      const ungrouped = (nodes) => nodes.map(({ groupId, ...node }) => ({ ...node, children: ungrouped(node.children) }))
      for (const name of ['tree.load', 'tree.status']) panelTest.replies[name] = { nodes: ungrouped(panelTest.replies[name].nodes), groups: [] }
      panelTest.emit('tree.changed')
    })
    await page.waitForFunction(() => window.panelTest.storage['tree:v3'].groups.length === 0, null, WAIT)
    same((await marks(page)).into, ['fav:group:team'], 'the group, still drawn during the drag')
    await dropHere(page)
    same([await page.locator('.footer-text').textContent(), await saved(page), await regrouped(page)], ['Orca no longer has this group', [], []], 'the message, what is saved and what is asked')
    same(await rowKeys(page, 'fav'), ['fav:demo:tiny-router'], 'Favorites without the group')
  }],

  ['a reorder keeps the place of a project that is absent from the tree', { storage: { ...MANUAL, 'manualOrder:v1': { folder: [], flat: [ORDER[0], 'demo:gone', ...ORDER.slice(1)] }, 'favorites:v1': [FAVORITES[0], 'demo:gone', FAVORITES[1]] } }, async (page) => {
    await dropOn(page, 'demo:design-system', 'demo:web-platform', 0.1)
    await dropOn(page, 'fav:demo:cli-tools', 'fav:demo:tiny-router', 0.1)
    same(await saved(page), [
      ['manualOrder:v1', { folder: [], flat: ['design-system', 'gone', 'web-platform', 'api-gateway', 'analytics-db', 'mobile-app', 'tiny-router', 'cli-tools', 'ai-copilot', 'docs-site', 'orca-project-explorer'].map(demo) }],
      ['favorites:v1', ['cli-tools', 'tiny-router', 'gone'].map(demo)]
    ], 'the saved order and favorites')
  }],

  ['reorder in a folder keeps its own order', { storage: { ...MANUAL, 'display:v1': { group: 'folder', sort: 'manual' } } }, async (page) => {
    await grab(page, 'demo:cli-tools')
    await over(page, 'demo:api-gateway', 0.1)
    same((await marks(page)).lines, [], 'the line in another folder')
    await over(page, 'demo:tiny-router', 0.9)
    await dropHere(page)
    same(await saved(page), [['manualOrder:v1', { folder: ['orca-project-explorer', 'tiny-router', 'cli-tools'].map(demo), flat: ORDER }]], 'the saved order')
  }],

  ['a project dropped on Hidden leaves its group and Favorites, with its worktrees', { hidden: ['demo:mobile-app'], groups: GROUPED.groups, storage: { collapsed: [], 'favorites:v1': ['demo:web-platform:auth', 'demo:tiny-router', 'demo:docs-site'] } }, async (page) => {
    await dropOn(page, 'demo:web-platform', 'hidden:demo:mobile-app', 0.5)
    await page.locator('.row[data-key="hidden:demo:web-platform"]').waitFor(WAIT)
    same(await hiddenInOrca(page), [['demo:web-platform', true]], 'what is asked')
    same(await settings(page), { 'favorites:v1': ['demo:tiny-router', 'demo:docs-site'] }, 'what is saved for a project with a favorite worktree')
    await dropOn(page, 'demo:cli-tools', 'hidden:demo:mobile-app', 0.5)
    await page.locator('.row[data-key="hidden:demo:cli-tools"]').waitFor(WAIT)
    same([await regrouped(page), await rowKeys(page, 'projects').then((keys) => keys.includes('group:solo'))], [[moved('cli-tools', null)], false], 'what is asked for a project of a group, and whether the emptied group is drawn')
    await dropOn(page, 'group:pair', 'hidden:demo:mobile-app', 0.5)
    same((await settings(page))['favorites:v1'], ['demo:tiny-router'], 'the saved favorites after a drop of a group')
  }],

  ['a group dropped on Hidden while a dropped project waits for Orca stays hidden', { hidden: ['demo:mobile-app'], ...GROUPED }, async (page) => {
    await holdHidden(page)
    await dropOn(page, 'demo:web-platform', 'hidden:demo:mobile-app', 0.5)
    await dropOn(page, 'group:pair', 'hidden:demo:mobile-app', 0.5)
    same([await hiddenInOrca(page), await saved(page)], [[['demo:web-platform', true]], [['hidden:v1', ['group:pair']]]], 'what is asked and saved before the answer')
    await answerHidden(page)
    await page.locator('.row[data-key="hidden:demo:web-platform"]').waitFor(WAIT)
    same(await saved(page), [['hidden:v1', ['group:pair']]], 'what is saved after it')
  }],

  ['a project dragged out of Hidden stays in its group when the group is hidden before Orca answers', { hidden: ['demo:mobile-app', 'demo:docs-site'], ...GROUPED }, async (page) => {
    await holdHidden(page)
    await dropOn(page, 'hidden:demo:docs-site', 'demo:design-system', 0.5)
    await dropOn(page, 'group:pair', 'hidden:demo:mobile-app', 0.5)
    same([await hiddenInOrca(page), await saved(page)], [[['demo:docs-site', false]], [['hidden:v1', ['group:pair']]]], 'what is asked and saved before the answer')
    await answerHidden(page)
    await page.waitForFunction(() => document.querySelector('.footer').hidden, null, WAIT)
    same(await saved(page), [['hidden:v1', ['group:pair']]], 'what is saved after it')
  }],

  ['only projects, groups and favorites can be dragged, and nothing while the list is filtered', { groups: GROUPED.groups, storage: { collapsed: [], 'hidden:v1': ['group:solo'], 'display:v1': { group: 'folder' } }, height: 900 }, async (page) => {
    const starts = async (key) => {
      const { x, y } = await press(page, key)
      await page.mouse.move(x, y + 8)
      const { chips } = await marks(page)
      await page.keyboard.press('Escape')
      await page.mouse.up()
      return chips.length === 1
    }
    same(await starts('demo:tiny-router'), true, 'a drag of a project starts')
    for (const key of ['demo:web-platform:auth', 'demo:web-platform:main', 'hidden:demo:cli-tools', 'g/~/labs']) same(await starts(key), false, `a drag of ${key} starts`)
    await page.locator('input').first().fill('tiny')
    same(await starts('demo:tiny-router'), false, 'a drag of a project starts under a filter')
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

  ['the start of a drag clears the selection, and only the pressed row moves', { storage: MANUAL }, async (page) => {
    const chosen = () => page.locator('.row[aria-selected="true"]').evaluateAll((rows) => rows.map((row) => row.dataset.key))
    for (const key of ['demo:api-gateway', 'demo:mobile-app']) await page.locator(`.row[data-key="${key}"]`).click({ modifiers: ['Meta'] })
    same(await chosen(), ['demo:api-gateway', 'demo:mobile-app'], 'the selected rows')
    await grab(page, 'demo:api-gateway')
    same([await chosen(), (await marks(page)).faded], [[], ['demo:api-gateway']], 'the selected and the dragged rows once the drag is on')
    await over(page, 'demo:docs-site', 0.9)
    await dropHere(page)
    const order = [ORDER[0], ...ORDER.slice(2, 9), ORDER[1], ORDER[9]]
    same(await saved(page), [['manualOrder:v1', { folder: [], flat: order }]], 'the saved order')
    same(await chosen(), [], 'the selected rows after the drop')
    same(await opened(page), [], 'the opened workspaces')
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

await runCases(CASES, 4)
