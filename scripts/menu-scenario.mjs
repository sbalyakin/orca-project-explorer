#!/usr/bin/env node
// Opens the menus and forms of the real panel in headless Chromium and checks their items, what they save and what they ask Orca for.
// The stand-in host only records requests: nothing is launched, closed or deleted. Not part of check.sh: it needs a browser.
//   node scripts/menu-scenario.mjs     exits 1 on a difference or a page error, naming each failed case
import { bundle } from './panel.mjs'
import { demo, frames, rect, rowKeys, rowRect, runCases, same, saved, WAIT } from './scenario.mjs'

const [ROUTER, GATEWAY, MOBILE, DOCS, AUTH] = ['tiny-router', 'api-gateway', 'mobile-app', 'docs-site', 'web-platform:auth'].map(demo)
const DISPLAY = {
  group: 'none', sort: 'name', sortDir: 'asc', detail: 'branch', folders: 'arrows', guides: 'none', density: 'comfort', time: 'show',
  wave: 'show', tabs: 'show', tabIcons: 'show', terminalTabs: 'show', browserTabs: 'show', fileTabs: 'show'
}
const AGENTS = { 'agents:v1': [{ id: 'claude', name: 'Claude' }, { id: 'codex', name: 'Codex' }] }
const OPUS = { id: 'opus', label: 'Opus', efforts: ['low', 'high'], defaultEffort: 'low', isDefault: true }
const MODELS = { 'models.get': { agent: 'claude', models: [OPUS, { id: 'haiku', label: 'Haiku', efforts: [] }], fetchedAt: 1, supported: true } }
const TEAM = { id: 'team', name: 'Team', projects: [DOCS, ROUTER], color: '#ef4444' }
const OTHERS = { id: 'others', name: 'Others', projects: [MOBILE] }

const CHAT = { kind: 'chat', id: 'agent-session:s1', worktree: 'w', title: 'Fix the router', agent: 'claude', sessionId: 's1', state: 'done', paneKey: 'p1', endedPanes: ['p1'] }
const BUSY_CHAT = { kind: 'chat', id: 'agent-session:s2', worktree: 'w', title: 'Write tests', agent: 'claude', sessionId: 's2', state: 'working', paneKey: 'p2' }
const TERMINAL = { kind: 'terminal', id: 't1', worktree: 'w', title: 'server', terminal: 'term_1' }
const FILE = { kind: 'file', id: 'f1', worktree: 'w', title: 'notes.md', filePath: '/w/docs/notes.md', relativePath: 'docs/notes.md', local: true }
const REMOTE_FILE = { ...FILE, id: 'f2', title: 'remote.md', local: undefined }
const COMBINED = { ...FILE, id: 'f3', title: 'All Changes', diff: true, relativePath: undefined }
const PINNED = { kind: 'browser', id: 'b1', worktree: 'w', title: 'Docs', pinned: true }
const REMOTE_TREE = { nodes: [{ kind: 'workspace', key: 'demo:far', workspaceId: 'demo:far', path: '/srv/far', git: true, label: 'far', linked: false, attention: 'none', children: [] }] }
const workspace = (id, label, rest = {}) => ({ kind: 'workspace', key: id, workspaceId: id, path: `/w/${label}`, local: true, git: true, label, linked: true, attention: 'none', children: [], ...rest })
const MAIN = 'demo:notes:main'
const FOLDER = 'folder:f1'
const LINKED = 'demo:notes:tax'
/** A board with a column of the person's own. */
const BOARD = [{ id: 'todo', label: 'Todo' }, { id: 'blocked', label: 'Waiting for Bob' }, { id: 'completed', label: 'Done' }]
const STATUS = { board: BOARD, current: 'blocked' }
const UNSET = { pinned: false, muted: false, comment: '', issue: null, pullRequest: null, status: STATUS }
const FOLDER_TREE = { nodes: [workspace('demo:notes', 'notes', { linked: false, children: [workspace(MAIN, 'notes', { primary: true }), workspace(FOLDER, 'drafts', { git: undefined }), workspace(LINKED, 'fix/tax')] })] }
const NAMED_TREE = { nodes: [workspace('demo:app', 'app', { linked: false, children: [workspace('demo:main', 'app', { name: 'trunk', primary: true }), workspace('demo:linked', 'fix/tax')] })] }

/** What follows the read mark in the menu of a row that opens a workspace, when it is a project's own and when it is linked. */
const WORKSPACE_ITEMS = ['Mute Notifications', '-', 'Edit Details…', 'Pin', 'Move to Status', '-', 'Open in Finder', 'Copy Path', 'Copy Name', '-', 'Parent & Children']
const LINKED_ITEMS = ['New tab', '-', 'Add to Favorites', '-', 'Sleep', 'Mark Unread', ...WORKSPACE_ITEMS, '-', 'Delete']
/** The items that need no state. */
const STATELESS_ITEMS = LINKED_ITEMS.filter((item) => !['Mute Notifications', 'Pin', 'Move to Status'].includes(item))
/** Where Orca lets a workspace move: out of `win-1`, to an open window, and to one that is off now. */
const MAIN_WINDOW = { label: 'Main Window', windowKey: 'main', action: 'release', releaseWindowKey: 'win-1' }
const DOCS_WINDOW = { label: 'docs · drafts', windowKey: 'win-2', action: 'claim' }
const CLOSED_WINDOW = { label: 'mobile-app', windowKey: 'win-3', action: 'claim', disabled: true }
const ALONE = { owner: 'main', canOpenNew: true, destinations: [] }
const REMOTE_AND_LOCAL = { nodes: [...REMOTE_TREE.nodes, workspace('demo:near', 'near', { linked: false }), workspace('demo:shut', 'shut', { linked: false })] }
const FAR_TREE = { nodes: [...REMOTE_TREE.nodes, workspace('demo:away', 'away', { linked: false, local: undefined })] }
/** The answer to a sleep that went well, and how the panel names `AUTH` in its request. */
const SLEPT = { failed: [], left: [] }
const AUTH_TARGET = { workspaceId: AUTH, name: 'feature/oauth-pkce' }
/** `AUTH` with a folder workspace under it and a worktree under that; two more descendants are never deleted. */
const PLAN = {
  goes: [{ workspaceId: 'demo:spike', name: 'spike' }, { workspaceId: FOLDER, name: 'drafts' }, AUTH_TARGET],
  stays: [{ workspaceId: 'demo:web-platform', name: 'web-platform' }, { workspaceId: 'demo:far', name: 'far away' }]
}
const FAMILY = { replies: { 'workspace.menuState': { [AUTH]: { deletion: PLAN } } } }
/** The same with a comment to edit in another workspace. */
const FAMILY_AND_FORM = { replies: { 'workspace.menuState': { [AUTH]: { deletion: PLAN }, [GATEWAY]: { comment: '' } } } }
/** `AUTH` with nine descendants that go and nine that stay. */
const NINE = Array.from({ length: 9 }, (_, index) => ({ workspaceId: `demo:part-${index}`, name: `part ${index}` }))
const LONG_PLAN = { goes: [...NINE, AUTH_TARGET], stays: NINE }
/** The first request of the deletion of `PLAN`, and the answers to a step of it. */
const FIRST_STEP = ['workspace.deleteStep', { workspaceId: 'demo:spike', confirmed: PLAN }]
const DELETED = { state: 'deleted' }
const REFUSED = { state: 'refused', reason: 'The worktree is locked' }
/** `BILLING` with `AUTH` and a main checkout under it, and a folder workspace under `AUTH`. */
const BILLING = demo('web-platform:billing')
const BILLING_TARGET = { workspaceId: BILLING, name: 'fix/invoice-tax' }
const DRAFTS = { workspaceId: FOLDER, name: 'drafts' }
const KIN = {
  [AUTH]: { descendants: [FOLDER], deletion: { goes: [DRAFTS, AUTH_TARGET], stays: [] } },
  [BILLING]: { descendants: [AUTH, FOLDER, 'demo:web-platform'], deletion: { goes: [DRAFTS, AUTH_TARGET, BILLING_TARGET], stays: [{ workspaceId: 'demo:web-platform', name: 'web-platform' }] } },
  [GATEWAY]: { comment: '' }
}
const SELECTED_KIN = { replies: { 'workspace.menuState': KIN } }
/** The requests that delete both, the child first. */
const KIN_STEPS = [AUTH, BILLING].map((workspaceId) => ['workspace.deleteStep', { workspaceId }])
/** The applications of Orca's settings. */
const APPS = [{ id: 'zed', label: 'Zed' }, { id: 'a1', label: 'Nimble Commander' }, { id: 'cursor', label: 'Cursor' }]
/** Possible parents of `AUTH` as the worker names them, one of them not in the tree. */
const PARENTS = [{ workspaceId: demo('web-platform'), name: 'main' }, { workspaceId: BILLING, name: 'fix/invoice-tax' }, { workspaceId: DOCS, name: 'main' }, { workspaceId: FOLDER, name: 'drafts' }]
/** `tiny-router` open, with one tab of each sort under it. */
const TABS = { replies: { 'tabs.load': { [ROUTER]: [CHAT, BUSY_CHAT, TERMINAL, FILE, REMOTE_FILE, COMBINED, PINNED] }, 'tab.close': { ok: true } }, storage: { collapsed: [`tabs-open:${ROUTER}`] } }
/** The linked worktree with every detail set. */
const DETAILS = { replies: { 'workspace.menuState': { [AUTH]: { comment: 'half\ndone', issue: 12, pullRequest: 7 } } } }
/** Orca creates every child worktree asked for. */
const CHILD = { replies: { 'worktree.createChild': { workspaceId: 'demo:child' } } }
const tabKey = (tab) => `${ROUTER}/tab:${tab.id}`

const row = (page, key) => page.locator(`.row[data-key="${key}"]`)
const clickWith = (page, key, rowKey) => row(page, rowKey).click({ modifiers: [key] })
/** The rows told as selected to assistive technology. */
const chosen = (page) => page.locator('.row[aria-selected="true"]').evaluateAll((rows) => rows.map((el) => el.dataset.key))
const openMenu = (page, key) => row(page, key).click({ button: 'right' })
/** Selects these rows and opens their menu on the first. */
async function openSeveral(page, ...keys) {
  for (const key of keys) await clickWith(page, 'Meta', key)
  await openMenu(page, keys[0])
}
const pick = (page, name) => page.locator('.popover').getByRole('menuitem', { name, exact: true }).click()
const press = (page, name) => page.locator('.popover').getByRole('button', { name, exact: true }).click()
const popovers = (page) => page.locator('.popover').count()

/** The items of the open menu, `-` for a line between them. */
const items = (page, menu = '.popover .menu') =>
  page.locator(menu).evaluate((el) => [...el.children].map((child) => (child.getAttribute('role') === 'separator' ? '-' : child.textContent)))

/** The items of the open menu that are about windows. */
const windowItems = async (page) => (await items(page)).filter((item) => item.includes('Window'))

/** The items of the open submenu, null without one. */
const submenu = async (page) => ((await page.locator('.submenu').count()) ? items(page, '.submenu .menu') : null)

/** The names in the open list of projects or workspaces. */
const listed = (page) => page.locator('.picker .cmd-label').allTextContents()

/** The items of the menu whose submenu is open, as they tell it to assistive technology and on screen. */
const expanded = (page) => page.locator('.menu-item.open[aria-expanded="true"]').allTextContents()

/** Opens the menu of `submenu-fixture.mjs` over the panel, for what no menu of the panel has. */
async function openFixture(page) {
  await page.addScriptTag({ type: 'module', content: await bundle('scripts', 'submenu-fixture.mjs') })
  await page.locator('.popover').waitFor()
}

/** The middle of an item of a menu or a submenu. */
async function middle(page, name) {
  const { x, y, width, height } = await page.getByRole('menuitem', { name, exact: true }).boundingBox()
  return [x + width / 2, y + height / 2]
}

/** Moves the pointer to the middle of an item, and checks that it is over it. */
async function pointAt(page, name) {
  await page.mouse.move(...(await middle(page, name)))
  same(await page.locator('.menu-item:hover').allTextContents(), [name], 'the item under the pointer')
}

/** Presses Down until the focus is on an item of the menu. */
async function keyTo(page, name) {
  for (let left = 12; left > 0 && (await focused(page)) !== name; left--) await page.keyboard.press('ArrowDown')
  same(await focused(page), name, 'the item reached by Down')
}

/** From now on the time of the page goes on only by `page.clock.runFor`, until `page.clock.resume`. */
async function stopClock(page) {
  await page.clock.install()
  await page.clock.pauseAt(Date.now() + 1000)
}

/** The fields of the open form with what they hold. */
const fields = (page) => page.locator('.popover .edit-label').evaluateAll((labels) => labels.map((label) => [label.firstChild.textContent, label.querySelector('.edit-input').value]))

const field = (page, label) => page.locator('.popover').getByLabel(label, { exact: true })

/** Why the open form was not saved. */
const problem = (page) => page.locator('.popover [role="alert"]').textContent()

/** The label of the field with the focus, or the text of the button. */
const focusedField = (page) => page.evaluate(() => (document.activeElement.labels?.[0]?.firstChild ?? document.activeElement).textContent)

/** Opens `Edit Details…` of a row. */
async function openDetails(page, key) {
  await openMenu(page, key)
  await pick(page, 'Edit Details…')
  await page.locator('.popover .edit-input').first().waitFor()
}

/** Opens the form of `New Child Worktree…` of the linked worktree. */
async function openChildForm(page) {
  await openMenu(page, AUTH)
  await pick(page, 'Parent & Children')
  await pick(page, 'New Child Worktree…')
  await page.locator('.popover .edit-input').waitFor()
}

const childButton = (page) => page.locator('.popover .edit-save').textContent()

/** A settings window: its titles, and its choices with `*` before the ones that are on. */
const settings = (page) =>
  page.locator('.popover .options').evaluate((el) =>
    [...el.querySelectorAll('.options-title, .options-section, button')]
      .filter((part) => part.offsetParent)
      .map((part) => `${part.getAttribute('aria-checked') === 'true' ? '* ' : ''}${part.getAttribute('aria-label') ?? part.textContent}${part.disabled ? ' (off)' : ''}`)
  )

/** A question: its title, its text and its buttons. */
const question = (page) => page.locator('.popover [role="alertdialog"]').evaluate((el) => [...el.querySelectorAll('.options-title, .confirm-text, button')].map((part) => part.textContent))

/** The lists of workspaces in a question: the heading and the names of each. */
const lists = (page) => page.locator('.popover [role="alertdialog"] ul').evaluateAll((all) => all.map((list) => [list.getAttribute('aria-label'), [...list.children].map((item) => item.textContent)]))

/** The answers of the stand-in host to the steps of a deletion with descendants, in turn. */
const answerSteps = (page, answers) =>
  page.evaluate((answers) => {
    const { orca } = window
    const { request } = orca.plugin
    orca.plugin.request = async (name, input, options) => {
      const answer = await request(name, input, options)
      if (name !== 'workspace.deleteStep') return answer
      if (answers.length === 0) throw new Error('one step too many')
      return answers.shift()
    }
  }, answers)

const focused = (page) =>
  page.evaluate(() => {
    const el = document.activeElement
    return el === document.body ? 'nothing' : (el.getAttribute('aria-label') ?? el.textContent)
  })

/** The message under the tree; `error: ` before a failure. */
const footer = (page) => page.locator('.footer').evaluate((el) => (el.hidden ? '' : `${el.classList.contains('error') ? 'error: ' : ''}${el.firstElementChild.textContent}`))

/** Everything the panel asked Orca to do, without what it only reads by itself. */
const actions = (page) =>
  page.evaluate(() => {
    const reads = ['tree.load', 'tree.status', 'tabs.load', 'agents.text', 'agents.installed', 'agents.panes', 'theme.get', 'models.get', 'workspace.menuState']
    return window.panelTest.calls.filter(([name]) => !reads.includes(name))
  })

/** Checks all requests so far; one still on its way gets a moment. */
async function asked(page, expected, what) {
  for (let left = 120; left > 0 && (await actions(page)).length < expected.length; left--) await frames(page, 1)
  await frames(page, 2)
  same(await actions(page), expected, what)
}

/** From now on the stand-in host records the request and then refuses it, with Orca's error `code` if given, until `message` is null. */
const refuse = (page, name, message, code) =>
  page.evaluate(
    ({ name, message, code }) => {
      const { panelTest, orca } = window
      if (!panelTest.refused) {
        const { request } = orca.plugin
        panelTest.refused = {}
        orca.plugin.request = async (asked, input, options) => {
          const answer = await request(asked, input, options)
          if (panelTest.refused[asked]) throw panelTest.refused[asked]
          return answer
        }
      }
      panelTest.refused[name] = message === null ? null : Object.assign(new Error(message), { code })
    },
    { name, message, code }
  )

/** What the panel asked the state of workspaces for. */
const stateReads = (page) => page.evaluate(() => window.panelTest.calls.filter(([name]) => name === 'workspace.menuState').map(([, input]) => input))

/** Stops the panel's clock; from now on the stand-in host answers for the state of a workspace only on `answerState`. The case must end with `clock.resume()`, else its last frames never come. */
async function holdState(page) {
  await page.clock.install()
  await page.clock.pauseAt(Date.now() + 60_000)
  await page.evaluate(() => {
    const { panelTest, orca } = window
    const { request } = orca.plugin
    panelTest.held = []
    orca.plugin.request = async (name, input, options) => {
      const answer = await request(name, input, options)
      if (name === 'workspace.menuState') await new Promise((done) => panelTest.held.push(done))
      return answer
    }
  })
}

/** Answers the oldest held request for a state and lets the panel take it. */
const answerState = (page) =>
  page.evaluate(async () => {
    const answer = window.panelTest.held.shift()
    if (!answer) throw new Error('no request for a state is held')
    answer()
    for (let left = 20; left > 0; left--) await null
  })

/** From now on a request for a sleep, or for another `held` action, ends only on `endSleep`. */
const holdSleeps = (page, held = 'workspace.sleep') =>
  page.evaluate((held) => {
    const { panelTest, orca } = window
    const { request } = orca.plugin
    panelTest.sleeps = []
    orca.plugin.request = async (name, input, options) => {
      const answer = await request(name, input, options)
      return name === held ? new Promise((done) => panelTest.sleeps.push(done)) : answer
    }
  }, held)

/** Answers a held request for a sleep: the oldest, or the one `index` places after it. */
async function endSleep(page, answer, index = 0) {
  await page.waitForFunction((index) => window.panelTest.sleeps.length > index, index, WAIT)
  await page.evaluate(({ answer, index }) => window.panelTest.sleeps.splice(index, 1)[0](answer), { answer, index })
  await frames(page, 2)
}

/** From now on `panelTest.limit` is the time limit of the last request `name`. */
const watchLimit = (page, name) =>
  page.evaluate((name) => {
    const { panelTest, orca } = window
    const { request } = orca.plugin
    orca.plugin.request = (asked, input, options) => {
      if (asked === name) panelTest.limit = options?.timeoutMs
      return request(asked, input, options)
    }
  }, name)

const limit = (page) => page.evaluate(() => window.panelTest.limit)

/** From now on a request `name` waits, before the host records it, until `release`. */
const hold = (page, name) =>
  page.evaluate((name) => {
    const { panelTest, orca } = window
    const { request } = orca.plugin
    panelTest.waiting = []
    orca.plugin.request = async (asked, input, options) => {
      if (asked === name) await new Promise((done) => panelTest.waiting.push(done))
      return request(asked, input, options)
    }
  }, name)

const isHeld = (page) => page.waitForFunction(() => window.panelTest.waiting.length === 1, null, WAIT)

const release = (page) => page.evaluate(() => window.panelTest.waiting[0]())

/** While a request is held, types a comment into `Edit Details…` of another workspace, releases the request and checks that the form stays and `reason` is under the tree. */
async function answerBesideForm(page, reason) {
  await isHeld(page)
  await openDetails(page, GATEWAY)
  await field(page, 'Comment').fill('new\ntext')
  await release(page)
  await page.waitForFunction(() => document.querySelector('.footer').classList.contains('error') || document.querySelector('.popover [role="alertdialog"]'), null, WAIT)
  same([await popovers(page), await page.locator('.popover .edit-comment').count(), await footer(page)], [1, 1, `error: ${reason}`], 'the form and the message after the answer')
  same(await field(page, 'Comment').inputValue(), 'new\ntext', 'the comment after the answer')
}

/** Keeps the last copied text in `window.copied`. `window` hears the event after the panel's own listener on `document` has filled it. */
const recordCopies = (page) => page.evaluate(() => window.addEventListener('copy', (event) => (window.copied = event.clipboardData.getData('text/plain'))))

/** Does `cause` in the page and waits until the panel has asked for `name` once more and got the answer. */
async function reread(page, name, cause) {
  const before = await page.evaluate((name) => window.panelTest.calls.filter(([asked]) => asked === name).length, name)
  await page.evaluate(cause)
  await page.waitForFunction(({ name, before }) => window.panelTest.calls.filter(([asked]) => asked === name).length > before, { name, before }, WAIT)
  await frames(page, 2)
}

const rereadTree = (page) => reread(page, 'tree.load', () => window.panelTest.emit('tree.changed', {}))

/** The panel reads the agents when its window gets the focus, at most once per 5 s, so its clock goes forward first. */
const rereadAgents = (page) =>
  reread(page, 'agents.installed', () => {
    const { now } = Date
    Date.now = () => now() + 5000
    window.dispatchEvent(new Event('focus'))
  })

/** Lets the timers the panel has started without a delay run. */
const timers = (page) => page.evaluate(() => new Promise((done) => setTimeout(done)))

/** Lets the reload end that the pointer entering the panel has started: its last read starts after 300 ms, so before this timer. Then only an action asks for `tree.load`. */
const endReloads = (page) => page.evaluate(() => new Promise((done) => setTimeout(done, 400)))

/** How many times the panel has read the tree, not counting its timer. */
const treeReads = (page) => page.evaluate(() => window.panelTest.calls.filter(([name]) => name === 'tree.load').length)

/** Waits until the panel has read the tree again after `reads` times. */
const readAgain = (page, reads) => page.waitForFunction((reads) => window.panelTest.calls.filter(([name]) => name === 'tree.load').length > reads, reads, WAIT)

const footerIs = (page, text) => page.waitForFunction((text) => document.querySelector('.footer-text').textContent === text, text, WAIT)

/** [name, options of `openPanel`, steps] */
const CASES = [
  // ------------------------------------------------------------ items
  ['the menu of a project', { storage: { 'groups:v1': [TEAM] } }, async (page) => {
    await openMenu(page, GATEWAY)
    same(await items(page), ['New tab', 'New workspace', '-', 'New group from project', 'Move to group', 'Add to Favorites', 'Hide', '-', 'Sleep', 'Mark Read', ...WORKSPACE_ITEMS, '-', 'Remove Project from Orca'], 'a project with one checkout')
    same(await page.locator('.row.selected.menu-target').evaluateAll((rows) => rows.map((el) => el.dataset.key)), [GATEWAY], 'the row of the menu')
    same(await focused(page), 'New tab', 'the focus')
    await page.keyboard.press('Escape')
    await openMenu(page, 'demo:web-platform')
    same(await items(page), ['New tab', 'New workspace', '-', 'New group from project', 'Move to group', 'Add to Favorites', 'Hide', '-', 'Open in Finder', 'Copy Path', '-', 'Remove Project from Orca'], 'a project with worktrees, which only folds')
    await page.keyboard.press('Escape')
    await row(page, DOCS).hover()
    await row(page, DOCS).locator('.more').click()
    same(await items(page), ['New tab', 'New workspace', '-', 'Remove from group', 'Add to Favorites', 'Hide', '-', 'Sleep', 'Mark Unread', ...WORKSPACE_ITEMS, '-', 'Remove Project from Orca'], 'a project in the only group, by its button')
  }],

  ['the menu of a linked worktree', {}, async (page) => {
    await openMenu(page, AUTH)
    same(await items(page), LINKED_ITEMS, 'the items')
  }],

  ['the menu of a main checkout listed first and of a folder workspace', { replies: { 'tree.load': FOLDER_TREE, 'tree.status': FOLDER_TREE, 'workspace.menuState': { [MAIN]: UNSET, [FOLDER]: UNSET } } }, async (page) => {
    await openMenu(page, MAIN)
    same(await items(page), ['New tab', '-', 'Add to Favorites', '-', 'Sleep', 'Mark Unread', ...WORKSPACE_ITEMS], 'the items of the main checkout')
    await page.keyboard.press('Escape')
    await openMenu(page, FOLDER)
    same(await items(page), [...LINKED_ITEMS.slice(0, LINKED_ITEMS.indexOf('Parent & Children')), 'Delete'], 'the items of the folder workspace')
  }],

  ['a pinned and muted workspace with a naming error', { replies: { 'workspace.menuState': { [AUTH]: { pinned: true, muted: true, renameError: 'No model\nwas found' } } } }, async (page) => {
    await openMenu(page, AUTH)
    same(
      await items(page),
      ['New tab', '-', 'Add to Favorites', '-', 'Sleep', 'Mark Unread', 'Unmute Notifications', '-', 'Edit Details…', 'Unpin', '-', 'Open in Finder', 'Copy Path', 'Copy Name', 'Copy Auto-Name Error', '-', 'Parent & Children', '-', 'Delete'],
      'the items'
    )
    await recordCopies(page)
    await pick(page, 'Copy Auto-Name Error')
    same(await page.evaluate(() => window.copied), 'No model\nwas found', 'the copied text')
    await openMenu(page, AUTH)
    await pick(page, 'Unpin')
    await openMenu(page, AUTH)
    await pick(page, 'Unmute Notifications')
    await asked(page, [['workspace.setPinned', { workspaceId: AUTH, pinned: false }], ['workspace.setMuted', { workspaceId: AUTH, muted: false }]], 'the requests')
  }],

  ['the state of a workspace is read when its menu opens', { ...TABS, storage: { ...TABS.storage, 'groups:v1': [TEAM] } }, async (page) => {
    await rereadTree(page)
    same(await stateReads(page), [], 'the reads before a menu')
    for (const key of ['demo:web-platform', 'group:team', tabKey(CHAT)]) {
      await openMenu(page, key)
      await page.locator('.popover').waitFor()
      await page.keyboard.press('Escape')
    }
    same(await stateReads(page), [], 'the reads for rows that open no workspace')
    await openMenu(page, AUTH)
    await page.locator('.popover').waitFor()
    same(await stateReads(page), [{ workspaceIds: [AUTH] }], 'the reads for a workspace')
  }],

  ['a part missing from the state removes only its own items', { replies: { 'workspace.menuState': { [AUTH]: { pinned: false }, [GATEWAY]: { muted: true }, [MOBILE]: { status: STATUS } } } }, async (page) => {
    const stateItems = async () => (await items(page)).filter((item) => /pin|mute|status/i.test(item))
    await openMenu(page, MOBILE)
    same(await stateItems(), ['Move to Status'], 'the items with the status alone')
    await page.keyboard.press('Escape')
    await openMenu(page, AUTH)
    same(await items(page), LINKED_ITEMS.filter((item) => item !== 'Mute Notifications' && item !== 'Move to Status'), 'the items without the mute and the status')
    await pick(page, 'Pin')
    await openMenu(page, GATEWAY)
    same(await stateItems(), ['Unmute Notifications'], 'the items without the pin and the status')
    await pick(page, 'Unmute Notifications')
    await asked(page, [['workspace.setPinned', { workspaceId: AUTH, pinned: true }], ['workspace.setMuted', { workspaceId: GATEWAY, muted: false }]], 'the requests')
  }],

  ['a menu opens without its state after 150 ms, and a later answer inserts nothing', {}, async (page) => {
    await holdState(page)
    await openMenu(page, AUTH)
    await page.clock.runFor(149)
    same(await popovers(page), 0, 'open menus after 149 ms')
    await page.clock.runFor(1)
    same(await items(page), STATELESS_ITEMS, 'the items after 150 ms')
    await answerState(page)
    same(await items(page), STATELESS_ITEMS, 'the items after the answer')
    await page.clock.resume()
  }],

  ['a menu opens as soon as its state arrives', {}, async (page) => {
    await holdState(page)
    await openMenu(page, AUTH)
    await page.clock.runFor(100)
    same(await popovers(page), 0, 'open menus before the answer')
    await answerState(page)
    same(await items(page), LINKED_ITEMS, 'the items')
    await page.clock.runFor(1000)
    same([await popovers(page), await items(page)], [1, LINKED_ITEMS], 'the menu after the time limit')
    await page.clock.resume()
  }],

  ['a failed read of the state opens the menu without it', {}, async (page) => {
    await refuse(page, 'workspace.menuState', 'Orca is away')
    await openMenu(page, AUTH)
    same(await items(page), STATELESS_ITEMS, 'the items')
    same(await footer(page), '', 'the message')
  }],

  ['the state of one menu changes nothing in another', TABS, async (page) => {
    await row(page, tabKey(PINNED)).waitFor()
    await holdState(page)
    await openMenu(page, AUTH)
    await openMenu(page, tabKey(PINNED))
    const tabItems = ['Open', 'Unpin', '-', 'Copy Tab ID', '-', 'Close']
    same(await items(page), tabItems, 'the items of the second menu')
    await answerState(page)
    await page.clock.runFor(1000)
    same([await popovers(page), await items(page)], [1, tabItems], 'the second menu after the answer and the time limit')
    await page.keyboard.press('Escape')
    // Two workspaces: the answer for the first comes while the second still waits.
    await openMenu(page, AUTH)
    await openMenu(page, GATEWAY)
    await answerState(page)
    same(await popovers(page), 0, 'open menus after the answer for the first')
    await answerState(page)
    same(await page.locator('.menu-target').evaluateAll((rows) => rows.map((el) => el.dataset.key)), [GATEWAY], 'the row of the menu')
    await page.clock.resume()
  }],

  ['a press, a key or leaving the panel drops a menu that still waits', {}, async (page) => {
    await holdState(page)
    const leave = [
      () => page.locator('.projects-section .header-title').click(),
      () => page.keyboard.press('Escape'),
      () => page.evaluate(() => window.dispatchEvent(new Event('blur')))
    ]
    for (const [at, act] of leave.entries()) {
      await openMenu(page, AUTH)
      await act()
      await answerState(page)
      await page.clock.runFor(1000)
      same(await popovers(page), 0, `open menus after act ${at}`)
    }
    await page.clock.resume()
  }],

  ['a key that drops a waiting menu does nothing to the tree', TABS, async (page) => {
    await row(page, tabKey(PINNED)).waitFor()
    await page.locator('.projects-section .tree').focus()
    const selected = () => page.locator('.row.selected').evaluateAll((rows) => rows.map((el) => el.dataset.key))
    await page.keyboard.press('Home')
    await frames(page, 2)
    for (let left = 12; left > 0 && (await selected())[0] !== ROUTER; left--) {
      await page.keyboard.press('ArrowDown')
      await frames(page, 2)
    }
    same(await selected(), [ROUTER], 'the row reached by Down')
    const shown = await rowKeys(page, 'projects')
    await holdState(page)
    // Each of these keys would do something on an unfolded row in the middle of the tree.
    for (const key of ['Enter', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
      await page.keyboard.press('Shift+F10')
      await page.keyboard.press(key)
      await answerState(page)
      await page.clock.runFor(1000)
      same([await popovers(page), await actions(page), await selected(), await rowKeys(page, 'projects')], [0, [], [ROUTER], shown], `menus, requests, selection and rows after ${key}`)
    }
    await page.clock.resume()
  }],

  ['the name of a workspace', { replies: { 'tree.load': NAMED_TREE, 'tree.status': NAMED_TREE } }, async (page) => {
    await recordCopies(page)
    // A main checkout is labelled with its project's name.
    for (const [key, name] of [['demo:main', 'trunk'], ['demo:linked', 'fix/tax']]) {
      await openMenu(page, key)
      await pick(page, 'Copy Name')
      same(await page.evaluate(() => window.copied), name, `the copied name of ${key}`)
    }
  }],

  ['the path of a workspace', {}, async (page) => {
    await recordCopies(page)
    await openMenu(page, AUTH)
    await pick(page, 'Copy Path')
    same(await page.evaluate(() => window.copied), '/demo/web-platform/auth', 'the copied text')
    await openMenu(page, AUTH)
    await pick(page, 'Open in Finder')
    await asked(page, [['workspace.reveal', { path: '/demo/web-platform/auth' }]], 'the request')
  }],

  ['the menu of a workspace on another host', { replies: { 'tree.load': REMOTE_TREE, 'tree.status': REMOTE_TREE, 'workspace.menuState': { 'demo:far': { openIn: APPS, parents: { allowed: PARENTS } } } } }, async (page) => {
    await openMenu(page, 'demo:far')
    same(await items(page), ['New tab', 'New workspace', '-', 'New group from project', 'Add to Favorites', 'Hide', '-', 'Mark Unread', '-', 'Copy Path', 'Copy Name'], 'the items')
  }],

  ['the menu of a tab with an agent', TABS, async (page) => {
    await openMenu(page, tabKey(CHAT))
    same(await items(page), ['Open', 'Mark Unread', 'Pin', '-', 'Copy Tab ID', 'Copy Session ID', '-', 'Close', '-', 'Rename', 'Tab Color', ''], 'the items')
    const colors = await page.locator('.color-row button').evaluateAll((all) => all.map((color) => color.getAttribute('aria-label')))
    same(colors, ['None', 'Blue', 'Purple', 'Pink', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Gray'], 'the colors')
  }],

  ['the menu of a tab without an agent', TABS, async (page) => {
    await openMenu(page, tabKey(TERMINAL))
    same(await items(page), ['Open', 'Pin', '-', 'Copy Tab ID', '-', 'Close', '-', 'Rename', 'Tab Color', ''], 'the items of a terminal')
    await page.keyboard.press('Escape')
    await openMenu(page, tabKey(PINNED))
    same(await items(page), ['Open', 'Unpin', '-', 'Copy Tab ID', '-', 'Close'], 'the items of a pinned page')
    await page.keyboard.press('Escape')
    await openMenu(page, tabKey(FILE))
    same(await items(page), ['Open', 'Pin', '-', 'Copy Tab ID', '-', 'Close', '-', 'Copy Path', 'Copy Relative Path', '-', 'Reveal in Finder'], 'the items of a file')
    await page.keyboard.press('Escape')
    await openMenu(page, tabKey(REMOTE_FILE))
    same(await items(page), ['Open', 'Pin', '-', 'Copy Tab ID', '-', 'Close', '-', 'Copy Path', 'Copy Relative Path'], 'the items of a file on another host')
    await page.keyboard.press('Escape')
    await openMenu(page, tabKey(COMBINED))
    same(await items(page), ['Open', 'Pin', '-', 'Copy Tab ID', '-', 'Close'], 'the items of a combined diff')
    await page.keyboard.press('Escape')
    await openMenu(page, tabKey(FILE))
    await recordCopies(page)
    await pick(page, 'Copy Tab ID')
    same(await page.evaluate(() => window.copied), 'orcaTabId: f1\ntabKind: editor\nfilePath: /w/docs/notes.md', 'the copied text')
    for (const [name, copied] of [['Copy Path', '/w/docs/notes.md'], ['Copy Relative Path', 'docs/notes.md']]) {
      await openMenu(page, tabKey(FILE))
      await pick(page, name)
      same(await page.evaluate(() => window.copied), copied, name)
    }
    await openMenu(page, tabKey(FILE))
    await pick(page, 'Reveal in Finder')
    await asked(page, [['tab.reveal', { tab: FILE }]], 'the request')
  }],

  ['the menu of a user group', { storage: { 'groups:v1': [TEAM] } }, async (page) => {
    await openMenu(page, 'group:team')
    same(await items(page), ['Add to Favorites', 'Hide', '-', 'Ungroup all projects', '-', 'Rename', 'Group Color', ''], 'the items')
  }],

  ['the + menu', {}, async (page) => {
    await page.getByRole('button', { name: 'Create…' }).click()
    same(await items(page), ['Create new tab', 'Create new workspace'], 'the items')
    await pick(page, 'Create new workspace')
    await asked(page, [['worktree.new', {}]], 'the request')
    same(await popovers(page), 0, 'open menus')
  }],

  ['Create new tab of the + menu asks for a project', { storage: AGENTS }, async (page) => {
    await page.getByRole('button', { name: 'Create…' }).click()
    await pick(page, 'Create new tab')
    const terminal = page.locator('.popover .icon-button[aria-label="Terminal"]')
    same([await page.locator('.project-field').textContent(), await terminal.isDisabled()], ['Select project…', true], 'the field and the terminal button without a project')
    await page.locator('.project-field button').click()
    const projects = ['web-platform', 'api-gateway', 'analytics-db', 'design-system', 'mobile-app', 'orca-project-explorer', 'tiny-router', 'cli-tools', 'ai-copilot', 'docs-site']
    same(await page.locator('.picker .cmd-label').allTextContents(), projects, 'the projects')
    await page.locator('.picker .cmd-item', { hasText: 'cli-tools' }).click()
    same([await page.locator('.project-field').textContent(), await terminal.isDisabled()], ['cli-tools', false], 'the field and the terminal button with a project')
    await terminal.click()
    await asked(page, [['terminal.launch', { workspaceId: 'demo:cli-tools' }]], 'the request')
  }],

  ['the Project settings window', {}, async (page) => {
    await page.locator('.header', { hasText: 'Projects' }).hover()
    await page.getByRole('button', { name: 'Project settings' }).click()
    const sort = ['Sort by', '* Name', 'Recent', 'Status', 'Manual', 'Reset manual order (off)']
    same(await settings(page), ['Project settings', 'Group by', '* No grouping', 'Group by folder', 'Group by agent status', ...sort], 'the window')
    await page.getByRole('radio', { name: 'Group by folder' }).click()
    same(await saved(page), [['display:v1', { ...DISPLAY, group: 'folder' }]], 'the saved grouping')
    const folders = ['Folders', 'Neither arrows nor icons', '* Arrows only', 'Folder icons only', 'Arrows and folder icons', 'Tree guides', '* No tree guides', 'Barely visible tree guides', 'Visible tree guides']
    same(await settings(page), ['Project settings', 'Group by', 'No grouping', '* Group by folder', 'Group by agent status', ...folders, ...sort], 'the window while the tree has folders')
  }],

  ['the Display options window', {}, async (page) => {
    await page.getByRole('button', { name: 'Display options' }).click()
    same(
      await settings(page),
      [
        'Display options', 'Density', 'Compact rows', '* Normal rows', 'Spacious rows', 'Details', 'Nothing', '* Git branch', 'Latest agent title', 'Last agent message',
        '* Activity time', '* Activity animation', '* Tabs', '* Tab icons', '* Terminal tabs', '* Browser tabs', '* File tabs'
      ],
      'the window'
    )
  }],

  // ------------------------------------------------------------ requests
  ['rename a workspace', {}, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Edit Details…')
    same(await page.locator('.popover .options-title').textContent(), 'Edit details', 'the form')
    await page.keyboard.press('Enter')
    same(await popovers(page), 0, 'open forms after the old name')
    await asked(page, [], 'the requests after the old name')
    await openMenu(page, AUTH)
    await pick(page, 'Edit Details…')
    await page.keyboard.type('login')
    await page.keyboard.press('Enter')
    await asked(page, [['workspace.rename', { workspaceId: AUTH, name: 'login' }]], 'the request')
  }],

  [
    'the fields of Edit Details… of each kind of workspace',
    {
      replies: {
        'tree.load': FOLDER_TREE,
        'tree.status': FOLDER_TREE,
        'workspace.menuState': { [MAIN]: { comment: '', issue: null, pullRequest: 7 }, [FOLDER]: { comment: 'ideas' }, [LINKED]: { comment: 'half\ndone', issue: 12, pullRequest: null } }
      }
    },
    async (page) => {
      await openDetails(page, LINKED)
      same(await fields(page), [['Name', 'fix/tax'], ['Comment', 'half\ndone'], ['GitHub issue', '12'], ['GitHub pull request', '']], 'the form of a linked worktree')
      same([await page.locator('.popover .options-title').textContent(), await focusedField(page)], ['Edit details', 'Name'], 'its title and focus')
      await page.keyboard.press('Escape')
      await openDetails(page, MAIN)
      same(await fields(page), [['Comment', ''], ['GitHub issue', ''], ['GitHub pull request', '7']], 'the form of a main checkout')
      same(await focusedField(page), 'Comment', 'its focus')
      await page.keyboard.press('Escape')
      await openDetails(page, FOLDER)
      same(await fields(page), [['Name', 'drafts'], ['Comment', 'ideas']], 'the form of a folder workspace')
    }
  ],

  ['Edit Details… offers no field whose present value is not known', { replies: { 'workspace.menuState': { [AUTH]: { issue: 3 }, [GATEWAY]: { pinned: false, pullRequest: null } } } }, async (page) => {
    await openDetails(page, AUTH)
    same(await fields(page), [['Name', 'feature/oauth-pkce'], ['GitHub issue', '3']], 'the form with only an issue known')
    await page.keyboard.press('Escape')
    await openDetails(page, GATEWAY)
    same(await fields(page), [['GitHub pull request', '']], 'the form with only a pull request known')
    await page.keyboard.press('Escape')
    await refuse(page, 'workspace.menuState', 'Orca is away')
    await openDetails(page, AUTH)
    same(await fields(page), [['Name', 'feature/oauth-pkce']], 'the form with nothing known')
    await page.keyboard.press('Escape')
    await openMenu(page, GATEWAY)
    same((await items(page)).includes('Edit Details…'), false, 'the item without a field to edit')
  }],

  ['Edit Details… sends only what changed, and an emptied field as cleared', DETAILS, async (page) => {
    await openDetails(page, AUTH)
    await press(page, 'Save')
    same(await popovers(page), 0, 'open forms after no change')
    await asked(page, [], 'the requests after no change')
    const text = '--force "a" $HOME\n\n  second line \n'
    const expected = []
    const save = async (label, value, ...requests) => {
      await openDetails(page, AUTH)
      await field(page, label).fill(value)
      await press(page, 'Save')
      expected.push(...requests)
      await asked(page, expected, `the requests after ${label} ${JSON.stringify(value)}`)
      same([await popovers(page), await footer(page)], [0, ''], 'open forms and the message')
    }
    const details = (changes) => ['workspace.setDetails', { workspaceId: AUTH, ...changes }]
    await save('Comment', text, details({ comment: text }))
    await save('GitHub issue', ' 34 ', details({ issue: 34 }))
    await save('GitHub pull request', '8', details({ pullRequest: 8 }))
    await save('Comment', '', details({ comment: '' }))
    await save('GitHub issue', '', details({ issue: null }))
    await save('GitHub pull request', '', details({ pullRequest: null }))
    await openDetails(page, AUTH)
    await field(page, 'Name').fill('login')
    await field(page, 'Comment').fill('new')
    await field(page, 'GitHub issue').fill('5')
    await press(page, 'Save')
    expected.push(['workspace.rename', { workspaceId: AUTH, name: 'login' }], details({ comment: 'new', issue: 5 }))
    await asked(page, expected, 'the requests after several changes')
  }],

  ['a link that is no positive whole number is refused in the form', DETAILS, async (page) => {
    await openDetails(page, AUTH)
    await field(page, 'Comment').fill('new')
    for (const label of ['GitHub issue', 'GitHub pull request']) {
      const before = await field(page, label).inputValue()
      for (const value of ['0', '-3', '1.5', '#12', '1e3', 'abc']) {
        await field(page, label).fill(value)
        await press(page, 'Save')
        same([await problem(page), await focusedField(page)], [`${label} must be a positive whole number.`, label], `the reason and the focus after ${value}`)
      }
      await field(page, label).fill(before)
    }
    await asked(page, [], 'the requests')
    await field(page, 'Name').fill('  ')
    await field(page, 'Name').press('Enter')
    same([await popovers(page), await page.locator('.popover .edit-save').isDisabled()], [1, true], 'the form with an empty name')
    await asked(page, [], 'the requests after an empty name')
  }],

  ['Edit Details… by keys', DETAILS, async (page) => {
    await page.locator('.projects-section .tree').focus()
    await page.keyboard.press('Home')
    for (let left = 12; left > 0 && (await page.locator('.row.selected').getAttribute('data-key')) !== AUTH; left--) {
      await page.keyboard.press('ArrowDown')
      await frames(page, 2)
    }
    const open = async () => {
      await page.keyboard.press('Shift+F10')
      await page.locator('.popover .menu').waitFor()
      await keyTo(page, 'Edit Details…')
      await page.keyboard.press('Enter')
      await page.locator('.popover .edit-input').first().waitFor()
    }
    const tab = async (keys, expected) => {
      await page.keyboard.press(keys)
      same(await focusedField(page), expected, `the focus after ${keys}`)
    }
    await open()
    await page.keyboard.type('login')
    await page.keyboard.press('Escape')
    same(await popovers(page), 0, 'open forms after Escape')
    await asked(page, [], 'the requests after Escape')
    await open()
    await tab('Tab', 'Comment')
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('one')
    await page.keyboard.press('Enter')
    await page.keyboard.type('two')
    same([await popovers(page), await field(page, 'Comment').inputValue()], [1, 'one\ntwo'], 'the form and the comment after Enter in it')
    await tab('Tab', 'GitHub issue')
    await page.keyboard.type('34')
    await tab('Tab', 'GitHub pull request')
    await tab('Tab', 'Save')
    await tab('Tab', 'Name')
    await tab('Shift+Tab', 'Save')
    await page.keyboard.press('Enter')
    await asked(page, [['workspace.setDetails', { workspaceId: AUTH, comment: 'one\ntwo', issue: 34 }]], 'the request')
    same(await popovers(page), 0, 'open forms after Save')
  }],

  ['Escape in an input method cancels its composition and leaves the form', DETAILS, async (page) => {
    await openDetails(page, AUTH)
    await field(page, 'Comment').fill('typed ')
    const input = await page.context().newCDPSession(page)
    await input.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 })
    same(await field(page, 'Comment').inputValue(), 'typed にほ', 'the comment during the composition')
    await page.evaluate(() => window.addEventListener('keydown', (event) => (window.composing = event.isComposing), { capture: true, once: true }))
    await page.keyboard.press('Escape')
    same(await page.evaluate(() => window.composing), true, 'Escape came during the composition')
    same(await popovers(page), 1, 'open forms after Escape in the composition')
    same((await field(page, 'Comment').inputValue()).startsWith('typed '), true, 'the typed text is kept')
    await input.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
    await page.keyboard.press('Escape')
    same(await popovers(page), 0, 'open forms after the next Escape')
  }],

  ['details Orca refuses stay in the form with the reason', DETAILS, async (page) => {
    await refuse(page, 'workspace.setDetails', 'Orca is away')
    await openDetails(page, AUTH)
    await field(page, 'Comment').fill('new\ntext')
    await field(page, 'GitHub issue').fill('5')
    await endReloads(page)
    await reread(page, 'tree.load', () => document.querySelector('.popover .edit-save').click())
    const typed = [['Name', 'feature/oauth-pkce'], ['Comment', 'new\ntext'], ['GitHub issue', '5'], ['GitHub pull request', '7']]
    same([await problem(page), await fields(page), await footer(page)], ['Orca is away', typed, ''], 'the reason, the fields and the message')
    const request = ['workspace.setDetails', { workspaceId: AUTH, comment: 'new\ntext', issue: 5 }]
    await asked(page, [request], 'the request, not repeated by itself')
    await refuse(page, 'workspace.setDetails', null)
    await field(page, 'Comment').press('ControlOrMeta+a')
    await page.keyboard.type('newer')
    await press(page, 'Save')
    await asked(page, [request, ['workspace.setDetails', { workspaceId: AUTH, comment: 'newer', issue: 5 }]], 'the requests after another try')
    same(await popovers(page), 0, 'open forms after it')
  }],

  ['details saved in part say which part, and only the rest is sent again', DETAILS, async (page) => {
    await refuse(page, 'workspace.setDetails', 'Orca is away')
    await openDetails(page, AUTH)
    await field(page, 'Name').fill('login')
    await field(page, 'Comment').fill('new')
    await field(page, 'GitHub issue').fill('')
    await field(page, 'GitHub pull request').fill('8')
    await press(page, 'Save')
    const requests = [['workspace.rename', { workspaceId: AUTH, name: 'login' }], ['workspace.setDetails', { workspaceId: AUTH, comment: 'new', issue: null, pullRequest: 8 }]]
    await asked(page, requests, 'the requests')
    same(await problem(page), 'Saved: name. Failed: comment, GitHub issue, GitHub pull request. Orca is away', 'the reason')
    await press(page, 'Save')
    await asked(page, [...requests, requests[1]], 'the requests after another try')
    await refuse(page, 'workspace.rename', 'The name is taken')
    await field(page, 'Name').fill('signin')
    await press(page, 'Save')
    await asked(page, [...requests, requests[1], ['workspace.rename', { workspaceId: AUTH, name: 'signin' }]], 'the requests after a refused name')
    same(await problem(page), 'The name is taken', 'the reason when nothing was saved')
  }],

  ['details that may be saved after a failure are sent again when the old text is typed back', DETAILS, async (page) => {
    await refuse(page, 'workspace.setDetails', 'timed out')
    await openDetails(page, AUTH)
    await field(page, 'Comment').fill('new')
    await press(page, 'Save')
    const request = (comment) => ['workspace.setDetails', { workspaceId: AUTH, comment }]
    await asked(page, [request('new')], 'the request')
    same(await problem(page), 'timed out', 'the reason')
    await refuse(page, 'workspace.setDetails', null)
    await field(page, 'Comment').fill('half\ndone')
    await press(page, 'Save')
    await asked(page, [request('new'), request('half\ndone')], 'the requests after the old text')
    same(await popovers(page), 0, 'open forms after it')
  }],

  ['Edit Details… stays open with its text when the person leaves the panel', DETAILS, async (page) => {
    const leave = () => page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await openMenu(page, AUTH)
    await leave()
    same(await popovers(page), 0, 'open menus after leaving')
    await openDetails(page, AUTH)
    await field(page, 'Comment').fill('new\ntext')
    await leave()
    same([await popovers(page), (await fields(page))[1]], [1, ['Comment', 'new\ntext']], 'the form and its comment after leaving')
    await page.locator('.projects-section .header-title').click()
    same(await popovers(page), 0, 'open forms after a press outside')
  }],

  ['Edit Details… stays open with its text, and in view, when the panel gets narrower', DETAILS, async (page) => {
    const resize = async (width) => {
      // Added after the popover's own listener, so it is called after it.
      await page.evaluate(() => {
        window.resized = false
        window.addEventListener('resize', () => (window.resized = true), { once: true })
      })
      await page.setViewportSize({ width, height: 700 })
      await page.waitForFunction(() => window.resized, null, WAIT)
    }
    await openMenu(page, AUTH)
    await page.locator('.popover .menu').waitFor()
    await resize(400)
    same(await popovers(page), 0, 'open menus after the change')
    await openDetails(page, AUTH)
    await field(page, 'Comment').fill('new\ntext')
    const before = await rect(page, '.popover')
    await resize(320)
    same([await popovers(page), (await fields(page))[1]], [1, ['Comment', 'new\ntext']], 'the form and its comment after the change')
    const after = await rect(page, '.popover')
    same([before.right > 320, after.right <= 320, after.left >= 0, after.width], [true, true, true, before.width], 'the place of the form before and after')
  }],

  ['Edit Details… stays open with its text when the theme changes', DETAILS, async (page) => {
    const changeTheme = () => reread(page, 'theme.get', () => window.panelTest.emit('theme', {}))
    await openMenu(page, AUTH)
    await page.locator('.popover .menu').waitFor()
    await changeTheme()
    same(await popovers(page), 0, 'open menus after the change')
    await openDetails(page, AUTH)
    await field(page, 'Comment').fill('new\ntext')
    await changeTheme()
    same([await popovers(page), (await fields(page))[1]], [1, ['Comment', 'new\ntext']], 'the form and its comment after the change')
  }],

  ['a form closed while it saves gives the reason under the tree', DETAILS, async (page) => {
    await refuse(page, 'workspace.setDetails', 'Orca is away')
    await hold(page, 'workspace.setDetails')
    await openDetails(page, AUTH)
    await field(page, 'GitHub issue').fill('5')
    await page.keyboard.press('Enter')
    await isHeld(page)
    // A second Enter must not save again, nor may a text typed now be lost without a word.
    await page.keyboard.press('Enter')
    await page.keyboard.type('6')
    same([(await fields(page))[2], await footer(page)], [['GitHub issue', '5'], 'Saving…'], 'the field and the message while it saves')
    same(await page.evaluate(() => window.panelTest.waiting.length), 1, 'the saves under way')
    await page.keyboard.press('Escape')
    await release(page)
    await footerIs(page, 'Orca is away')
    await asked(page, [['workspace.setDetails', { workspaceId: AUTH, issue: 5 }]], 'the request')
    same(await popovers(page), 0, 'open forms')
  }],

  ['rename a tab', TABS, async (page) => {
    await openMenu(page, tabKey(CHAT))
    await pick(page, 'Rename')
    same([await page.locator('.popover .options-title').textContent(), await page.locator('.edit-input').inputValue()], ['Rename tab', CHAT.title], 'the form')
    await page.keyboard.type('Router')
    await page.keyboard.press('Enter')
    await asked(page, [['tab.rename', { tab: CHAT, name: 'Router' }]], 'the request')
  }],

  ['close a tab without a question', TABS, async (page) => {
    await openMenu(page, tabKey(CHAT))
    await pick(page, 'Close')
    await asked(page, [['tab.close', { tab: CHAT }]], 'the request of the menu')
    same(await footer(page), '', 'the message after the menu closed the tab')
    await row(page, tabKey(FILE)).hover()
    await row(page, tabKey(FILE)).locator('.tab-close').click()
    await asked(page, [['tab.close', { tab: CHAT }], ['tab.close', { tab: FILE }]], 'the request of the cross')
    same(await footer(page), '', 'the message after the cross closed the tab')
    same(await popovers(page), 0, 'questions')
  }],

  ['close the tab of a working agent with a question', TABS, async (page) => {
    const text = ['Close “Write tests”?', 'Its agent is working or waiting for you; closing stops the turn.', 'Cancel', 'Close']
    await openMenu(page, tabKey(BUSY_CHAT))
    await pick(page, 'Close')
    same(await question(page), text, 'the question')
    same(await focused(page), 'Cancel', 'the focus')
    await asked(page, [], 'the requests before the answer')
    await press(page, 'Cancel')
    same(await popovers(page), 0, 'questions after Cancel')
    await asked(page, [], 'the requests after Cancel')
    await openMenu(page, tabKey(BUSY_CHAT))
    await pick(page, 'Close')
    await press(page, 'Close')
    await asked(page, [['tab.close', { tab: BUSY_CHAT }]], 'the request after the answer')
    same(await footer(page), '', 'the message after the tab closed')
  }],

  ['close a busy terminal with a question', { ...TABS, replies: { ...TABS.replies, 'tab.activity': { idle: false, running: true, programs: ['node'] } } }, async (page) => {
    await row(page, tabKey(TERMINAL)).hover()
    await row(page, tabKey(TERMINAL)).locator('.tab-close').click()
    await page.locator('.popover').waitFor()
    same(await question(page), ['Close “server”?', 'Running: node. Closing stops everything in this terminal, in all its panes.', 'Cancel', 'Close'], 'the question')
    same(await page.locator('.row.selected').count(), 0, 'rows selected by the cross')
    await asked(page, [['tab.activity', { tab: TERMINAL }]], 'the requests before the answer')
    await press(page, 'Close')
    await asked(page, [['tab.activity', { tab: TERMINAL }], ['tab.close', { tab: TERMINAL }]], 'the requests after the answer')
    same(await footer(page), '', 'the message after the terminal closed')
  }],

  ['close a file with unsaved edits with a question', { ...TABS, replies: { ...TABS.replies, 'tab.close': { unsaved: true } } }, async (page) => {
    await openMenu(page, tabKey(FILE))
    await pick(page, 'Close')
    await page.locator('.popover').waitFor()
    same(await question(page), ['Unsaved Changes', '“notes.md” has unsaved changes. To keep them, show the file and save it there.', 'Cancel', 'Don’t Save', 'Show File'], 'the question')
    await asked(page, [['tab.close', { tab: FILE }]], 'the requests before the answer')
    await press(page, 'Don’t Save')
    await asked(page, [['tab.close', { tab: FILE }], ['tab.close', { tab: FILE, discard: true }]], 'the requests after the answer')
  }],

  ['a tab with unsaved edits does not replace a form with typed text', { ...TABS, replies: { ...TABS.replies, 'tab.close': { unsaved: true } } }, async (page) => {
    await hold(page, 'tab.close')
    await openMenu(page, tabKey(FILE))
    await pick(page, 'Close')
    await answerBesideForm(page, '“notes.md” was not closed. It has unsaved changes.')
    await asked(page, [['tab.close', { tab: FILE }]], 'the request, not repeated by itself')
  }],

  ['a question about a busy terminal does not replace a form with typed text', { ...TABS, replies: { ...TABS.replies, 'tab.activity': { idle: false, running: true, programs: ['node'] } } }, async (page) => {
    await hold(page, 'tab.activity')
    await openMenu(page, tabKey(TERMINAL))
    await pick(page, 'Close')
    await answerBesideForm(page, '“server” was not closed. Running: node. Closing stops everything in this terminal, in all its panes.')
    await asked(page, [['tab.activity', { tab: TERMINAL }]], 'the requests: the tab is not closed')
  }],

  ['pin and unpin a tab', TABS, async (page) => {
    await openMenu(page, tabKey(CHAT))
    await pick(page, 'Pin')
    await asked(page, [['tab.setPinned', { tab: CHAT, pinned: true }]], 'the request of Pin')
    await openMenu(page, tabKey(PINNED))
    await pick(page, 'Unpin')
    await asked(page, [['tab.setPinned', { tab: CHAT, pinned: true }], ['tab.setPinned', { tab: PINNED, pinned: false }]], 'the request of Unpin')
  }],

  ['pin and mute a workspace', { storage: { 'favorites:v1': [MOBILE] } }, async (page) => {
    await openMenu(page, GATEWAY)
    await pick(page, 'Pin')
    await openMenu(page, GATEWAY)
    await pick(page, 'Mute Notifications')
    const requests = [['workspace.setPinned', { workspaceId: GATEWAY, pinned: true }], ['workspace.setMuted', { workspaceId: GATEWAY, muted: true }]]
    await asked(page, requests, 'the requests')
    same([await saved(page), await rowKeys(page, 'fav')], [[], [`fav:${MOBILE}`]], 'the saved settings and Favorites after Pin')
    await openMenu(page, GATEWAY)
    await pick(page, 'Add to Favorites')
    await asked(page, requests, 'the requests after Add to Favorites')
  }],

  ['a refused pin or mute is shown', {}, async (page) => {
    await refuse(page, 'workspace.setPinned', 'selector_not_found')
    await openMenu(page, AUTH)
    await pick(page, 'Pin')
    await footerIs(page, 'selector_not_found')
    same(await footer(page), 'error: selector_not_found', 'the message of the pin')
    await refuse(page, 'workspace.setMuted', 'Orca is read-only')
    await openMenu(page, AUTH)
    await pick(page, 'Mute Notifications')
    await footerIs(page, 'Orca is read-only')
    same(await footer(page), 'error: Orca is read-only', 'the message of the mute')
    await asked(page, [['workspace.setPinned', { workspaceId: AUTH, pinned: true }], ['workspace.setMuted', { workspaceId: AUTH, muted: true }]], 'the requests, each made once')
  }],

  ['sleep a workspace without descendants', { replies: { 'workspace.sleep': SLEPT } }, async (page) => {
    // The stand-in host keeps no options, and the worker may take 110 s and more.
    await page.evaluate(() => {
      const { request } = window.orca.plugin
      window.orca.plugin.request = (name, input, options) => {
        if (name === 'workspace.sleep') window.sleepLimit = options?.timeoutMs
        return request(name, input, options)
      }
    })
    await openMenu(page, AUTH)
    await endReloads(page)
    const reads = await treeReads(page)
    await pick(page, 'Sleep')
    same(await popovers(page), 0, 'open menus and questions')
    await asked(page, [['workspace.sleep', { targets: [AUTH_TARGET] }]], 'the request')
    same(await page.evaluate(() => window.sleepLimit), 120_000, 'the time limit of the request')
    same(await footer(page), '', 'the message after it')
    await readAgain(page, reads)
  }],

  ['Sleep is off in a workspace with nothing open', { replies: { 'workspace.sleep': SLEPT, 'tabs.load': { [ROUTER]: [{ ...TERMINAL, terminal: undefined }, FILE], [DOCS]: [CHAT] } } }, async (page) => {
    const item = page.getByRole('menuitem', { name: 'Sleep', exact: true })
    // Its terminal is asleep: the tab is still there, but the tree counts no live one.
    await row(page, ROUTER).locator('.tabs-fold').waitFor({ state: 'attached' })
    await openMenu(page, ROUTER)
    same(await item.isDisabled(), true, 'the item of a workspace with a terminal asleep and a file')
    await page.mouse.click(...(await middle(page, 'Sleep')))
    same(await popovers(page), 1, 'the menu after a press on the item')
    await keyTo(page, 'Hide')
    await page.keyboard.press('ArrowDown')
    same(await focused(page), 'Mark Unread', 'the focus after Down over the item')
    await page.keyboard.press('Escape')
    await openMenu(page, DOCS)
    same(await item.isDisabled(), false, 'the item of a workspace with a chat')
    await page.keyboard.press('Escape')
    await asked(page, [], 'the requests')
    // Without the tab list the panel cannot tell that nothing is open.
    await page.getByRole('button', { name: 'Display options' }).click()
    await page.getByRole('switch', { name: 'Tabs', exact: true }).click()
    await page.keyboard.press('Escape')
    await openMenu(page, ROUTER)
    same(await item.isDisabled(), false, 'the item while the tabs are off')
  }],

  ['Sleep is not off when the tabs cannot be read', {}, async (page) => {
    const item = page.getByRole('menuitem', { name: 'Sleep', exact: true })
    await openMenu(page, ROUTER)
    same(await item.isDisabled(), true, 'the item while the tabs are known')
    await page.keyboard.press('Escape')
    await refuse(page, 'tabs.load', 'moved')
    await rereadTree(page)
    await footerIs(page, 'Could not read tabs: moved')
    await openMenu(page, ROUTER)
    same(await item.isDisabled(), false, 'the item after the failed read')
  }],

  ['Sleep of a workspace with descendants by the mouse', { width: 800, replies: { 'workspace.sleep': SLEPT, 'workspace.menuState': { [AUTH]: { descendants: [GATEWAY, DOCS] } } } }, async (page) => {
    await openMenu(page, AUTH)
    await page.getByRole('menuitem', { name: 'Sleep', exact: true }).hover()
    same(await submenu(page), ['This Workspace', 'With Descendants (2)'], 'the submenu')
    await pick(page, 'This Workspace')
    same(await popovers(page), 0, 'open menus and questions')
    const only = ['workspace.sleep', { targets: [AUTH_TARGET] }]
    await asked(page, [only], 'the request for the workspace alone')
    await openMenu(page, AUTH)
    await pick(page, 'Sleep')
    await pick(page, 'With Descendants (2)')
    await asked(page, [only, ['workspace.sleep', { targets: [AUTH_TARGET], withDescendants: true }]], 'the request with the descendants')
  }],

  ['Sleep of a workspace with descendants by keys', { width: 800, replies: { 'workspace.sleep': SLEPT, 'workspace.menuState': { [AUTH]: { descendants: [DOCS] } } } }, async (page) => {
    await openMenu(page, AUTH)
    await keyTo(page, 'Sleep')
    await page.keyboard.press('ArrowRight')
    same(await focused(page), 'This Workspace', 'the focus in the submenu')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await asked(page, [['workspace.sleep', { targets: [AUTH_TARGET], withDescendants: true }]], 'the request')
  }],

  ['Open in lists the applications of Orca and sends only the id of the one picked', { width: 800, replies: { 'workspace.openIn': { ok: true }, 'workspace.menuState': { [AUTH]: { ...UNSET, openIn: APPS } } } }, async (page) => {
    const opened = (applicationId) => ['workspace.openIn', { workspaceId: AUTH, applicationId }]
    await openMenu(page, AUTH)
    same(await items(page), LINKED_ITEMS.flatMap((item) => (item === 'Open in Finder' ? ['Open in', '-', item] : [item])), 'the items')
    await page.getByRole('menuitem', { name: 'Open in', exact: true }).hover()
    same(await submenu(page), ['Zed', 'Nimble Commander', 'Cursor'], 'the submenu')
    await pick(page, 'Nimble Commander')
    same(await popovers(page), 0, 'open menus')
    await asked(page, [opened('a1')], 'the request by the mouse')
    await openMenu(page, AUTH)
    await keyTo(page, 'Open in')
    await page.keyboard.press('ArrowRight')
    same(await focused(page), 'Zed', 'the focus in the submenu')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await asked(page, [opened('a1'), opened('cursor')], 'the request by keys')
    same(await footer(page), '', 'the message')
  }],

  ['an application that does not start is told in the message', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { openIn: APPS } } } }, async (page) => {
    await refuse(page, 'workspace.openIn', 'Could not open Zed: its command “zed” was not found')
    await openMenu(page, AUTH)
    await pick(page, 'Open in')
    await pick(page, 'Zed')
    await footerIs(page, 'Could not open Zed: its command “zed” was not found')
    same((await footer(page)).startsWith('error: '), true, 'the message is a failure')
  }],

  ['a choice of Sleep is off when it has nothing to put to sleep', { width: 800, replies: { 'workspace.menuState': { [DOCS]: { descendants: [ROUTER, AUTH] }, [ROUTER]: { descendants: [DOCS] } } } }, async (page) => {
    const choices = () => page.locator('.submenu button').evaluateAll((all) => all.map((el) => [el.textContent, el.disabled]))
    await openMenu(page, DOCS)
    await pick(page, 'Sleep')
    same(await choices(), [['This Workspace', true], ['With Descendants (2)', false]], 'the choices when only a descendant has something open')
    same(await focused(page), 'With Descendants (2)', 'the focus')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await openMenu(page, ROUTER)
    await pick(page, 'Sleep')
    same(await choices(), [['This Workspace', true], ['With Descendants (1)', true]], 'the choices when nothing is open')
  }],

  ['a sleep is shown until it ends, also over several requests, and a partial failure is told', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { descendants: [GATEWAY, DOCS] } } } }, async (page) => {
    await holdSleeps(page)
    const left = [{ workspaceId: DOCS, name: 'docs-site' }]
    await openMenu(page, AUTH)
    await pick(page, 'Sleep')
    await pick(page, 'With Descendants (2)')
    await endReloads(page)
    const reads = await treeReads(page)
    const requests = [['workspace.sleep', { targets: [AUTH_TARGET], withDescendants: true }], ['workspace.sleep', { targets: left }]]
    await asked(page, requests.slice(0, 1), 'the first request')
    same(await footer(page), 'Putting to sleep…', 'the message during the first request')
    await endSleep(page, { failed: [{ name: 'api-gateway', reason: 'terminal_still_live' }], left })
    await asked(page, requests, 'the requests')
    same(await footer(page), 'Putting to sleep…', 'the message during the second request')
    await endSleep(page, { failed: [{ name: 'docs-site', reason: 'timed out' }], left: [] })
    await footerIs(page, 'Could not put to sleep “api-gateway”: terminal_still_live; “docs-site”: timed out')
    same((await footer(page)).startsWith('error: '), true, 'the message is an error')
    await readAgain(page, reads)
    await asked(page, requests, 'the requests after the end, none repeated')
  }],

  ['a sleep under way is shown again after another action and after a failed read', {}, async (page) => {
    await holdSleeps(page)
    await openMenu(page, AUTH)
    await pick(page, 'Sleep')
    const sleep = ['workspace.sleep', { targets: [AUTH_TARGET] }]
    await asked(page, [sleep], 'the request')
    await row(page, GATEWAY).click()
    await asked(page, [sleep, ['workspace.open', { workspaceId: GATEWAY }]], 'the requests after a click on another row')
    same(await footer(page), 'Putting to sleep…', 'the message after another workspace was opened')
    await refuse(page, 'tabs.load', 'moved')
    await rereadTree(page)
    await footerIs(page, 'Could not read tabs: moved')
    await refuse(page, 'tabs.load', null)
    await rereadTree(page)
    await footerIs(page, 'Putting to sleep…')
    same(await footer(page), 'Putting to sleep…', 'the message after the next good read')
    await endSleep(page, SLEPT)
    same(await footer(page), '', 'the message after the end')
  }],

  ['a sleep is shown until the last one ends, and its end leaves the failure of another', {}, async (page) => {
    await holdSleeps(page)
    let started = 0
    const sleep = async () => {
      await openMenu(page, AUTH)
      await pick(page, 'Sleep')
      await asked(page, Array(++started).fill(['workspace.sleep', { targets: [AUTH_TARGET] }]), 'the requests')
    }
    const failed = { failed: [{ name: 'feature/oauth-pkce', reason: 'terminal_still_live' }], left: [] }
    const failure = 'error: Could not put to sleep “feature/oauth-pkce”: terminal_still_live'
    await sleep()
    await sleep()
    await endSleep(page, SLEPT, 1)
    same(await footer(page), 'Putting to sleep…', 'the message after the second sleep ended first')
    await sleep()
    await endSleep(page, failed, 1)
    same(await footer(page), failure, 'the message after another sleep failed')
    await sleep()
    same(await footer(page), 'Putting to sleep…', 'the message after one more sleep started')
    await endSleep(page, failed, 1)
    await endSleep(page, SLEPT)
    same(await footer(page), failure, 'the message after the last sleep ended well')
  }],

  ['a refused request for a sleep names the workspaces it was for', {}, async (page) => {
    await refuse(page, 'workspace.sleep', 'Orca is away')
    await openMenu(page, AUTH)
    await endReloads(page)
    const reads = await treeReads(page)
    await pick(page, 'Sleep')
    await footerIs(page, 'Could not put to sleep “feature/oauth-pkce”: Orca is away')
    await readAgain(page, reads)
    await asked(page, [['workspace.sleep', { targets: [AUTH_TARGET] }]], 'the requests')
  }],

  // Wide enough for the submenu to open beside its menu.
  ['move a workspace to a status', { width: 800, replies: { 'workspace.menuState': { [AUTH]: UNSET } } }, async (page) => {
    const labels = BOARD.map(({ label }) => label)
    const choose = (name) => page.locator('.submenu').getByRole('menuitemradio', { name, exact: true }).click()
    const marked = () => page.locator('.submenu [aria-checked="true"]').allTextContents()
    await openMenu(page, AUTH)
    await page.getByRole('menuitem', { name: 'Move to Status' }).hover()
    same([await submenu(page), await marked()], [labels, ['Waiting for Bob']], 'the statuses and the marked one')
    await choose('Waiting for Bob')
    same(await popovers(page), 0, 'open menus after the marked status')
    await frames(page, 2)
    same([await actions(page), await saved(page), await footer(page)], [[], [], ''], 'the requests, the saved settings and the message after the marked status')
    await openMenu(page, AUTH)
    await pick(page, 'Move to Status')
    await choose('Done')
    const done = ['workspace.setStatus', { workspaceId: AUTH, status: 'completed' }]
    same(await popovers(page), 0, 'open menus after another status')
    await asked(page, [done], 'the request')
    await openMenu(page, AUTH)
    await keyTo(page, 'Move to Status')
    await page.keyboard.press('ArrowRight')
    same(await focused(page), 'Todo', 'the focus in the submenu')
    await page.keyboard.press('Enter')
    await asked(page, [done, ['workspace.setStatus', { workspaceId: AUTH, status: 'todo' }]], 'the requests after a choice by keys')
  }],

  ['a status picked while the workspace still moves is sent after that move', { width: 800, replies: { 'workspace.menuState': { [AUTH]: UNSET } } }, async (page) => {
    const open = async () => {
      await openMenu(page, AUTH)
      await pick(page, 'Move to Status')
    }
    const choose = (name) => page.locator('.submenu').getByRole('menuitemradio', { name, exact: true }).click()
    const requests = ['completed', 'blocked', 'blocked'].map((status) => ['workspace.setStatus', { workspaceId: AUTH, status }])
    await holdSleeps(page, 'workspace.setStatus')
    await open()
    await choose('Done')
    await asked(page, requests.slice(0, 1), 'the first request')
    await open()
    await choose('Waiting for Bob')
    await asked(page, requests.slice(0, 1), 'the requests while the first one is on its way')
    await endSleep(page)
    await asked(page, requests.slice(0, 2), 'the requests after its end')
    await open()
    await endSleep(page)
    await choose('Waiting for Bob')
    await asked(page, requests, 'the requests after a menu opened before the last end')
  }],

  ['move a folder workspace to a status', { width: 800, replies: { 'tree.load': FOLDER_TREE, 'tree.status': FOLDER_TREE, 'workspace.menuState': { [FOLDER]: UNSET } } }, async (page) => {
    await openMenu(page, FOLDER)
    await pick(page, 'Move to Status')
    await page.getByRole('menuitemradio', { name: 'Todo' }).click()
    await asked(page, [['workspace.setStatus', { workspaceId: FOLDER, status: 'todo' }]], 'the request')
  }],

  ['a refused status is shown and the tree is read again', {}, async (page) => {
    await refuse(page, 'workspace.setStatus', 'selector_not_found')
    await openMenu(page, AUTH)
    await pick(page, 'Move to Status')
    await endReloads(page)
    await reread(page, 'tree.load', () => [...document.querySelectorAll('.submenu [role="menuitemradio"]')].find((item) => item.textContent === 'Done').click())
    await footerIs(page, 'selector_not_found')
    same(await footer(page), 'error: selector_not_found', 'the message')
    await asked(page, [['workspace.setStatus', { workspaceId: AUTH, status: 'completed' }]], 'the request, made once')
  }],

  ['the window items of a workspace in the main window', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { ...UNSET, windows: { owner: 'main', canOpenNew: true, destinations: [CLOSED_WINDOW, DOCS_WINDOW] } } } } }, async (page) => {
    await openMenu(page, AUTH)
    const at = LINKED_ITEMS.indexOf('Open in Finder')
    same(await items(page), [...LINKED_ITEMS.slice(0, at), 'Open in New Window', 'Move to Window', '-', ...LINKED_ITEMS.slice(at)], 'the items')
    await page.getByRole('menuitem', { name: 'Move to Window' }).hover()
    same(await submenu(page), ['mobile-app', 'docs · drafts'], 'the windows')
    same(await page.locator('.submenu button').evaluateAll((all) => all.map((el) => el.disabled)), [true, false], 'the windows that are off')
    await pick(page, 'docs · drafts')
    same(await popovers(page), 0, 'open menus after a choice')
    const claim = ['workspace.moveToWindow', { workspaceId: AUTH, to: DOCS_WINDOW }]
    await asked(page, [claim], 'the request of Move to Window')
    await openMenu(page, AUTH)
    await endReloads(page)
    const reads = await treeReads(page)
    await pick(page, 'Open in New Window')
    await asked(page, [claim, ['workspace.moveToWindow', { workspaceId: AUTH, to: 'new-window' }]], 'the request of Open in New Window')
    same(await footer(page), '', 'the message')
    await readAgain(page, reads)
  }],

  ['the window items and Open in stand together', { replies: { 'workspace.menuState': { [AUTH]: { ...UNSET, windows: { owner: 'win-1', canOpenNew: true, destinations: [MAIN_WINDOW] }, openIn: APPS } } } }, async (page) => {
    await openMenu(page, AUTH)
    const at = LINKED_ITEMS.indexOf('Open in Finder')
    same(await items(page), [...LINKED_ITEMS.slice(0, at), 'Show Window', 'Open in New Window', 'Move to Window', 'Open in', '-', ...LINKED_ITEMS.slice(at)], 'the items')
  }],

  ['the window items of a workspace in another window',{ width: 800, replies: { 'workspace.menuState': { [AUTH]: { windows: { owner: 'win-1', canOpenNew: false, destinations: [MAIN_WINDOW] } } } } }, async (page) => {
    await openMenu(page, AUTH)
    same(await windowItems(page), ['Show Window', 'Move to Window'], 'the items')
    await pick(page, 'Show Window')
    const focus = ['window.focus', { windowKey: 'win-1' }]
    await asked(page, [focus], 'the request of Show Window')
    await openMenu(page, AUTH)
    await keyTo(page, 'Move to Window')
    await page.keyboard.press('ArrowRight')
    same([await submenu(page), await focused(page)], [['Main Window'], 'Main Window'], 'the windows and the focus')
    await page.keyboard.press('Enter')
    await asked(page, [focus, ['workspace.moveToWindow', { workspaceId: AUTH, to: MAIN_WINDOW }]], 'the requests after a choice by keys')
  }],

  ['no window items beyond what Orca allows', { replies: { 'tree.load': REMOTE_AND_LOCAL, 'tree.status': REMOTE_AND_LOCAL, 'workspace.menuState': { 'demo:far': { windows: ALONE }, 'demo:near': { windows: ALONE }, 'demo:shut': { windows: { owner: 'main', canOpenNew: false, destinations: [] } } } } }, async (page) => {
    const itemsOf = async (key) => {
      await openMenu(page, key)
      const found = await windowItems(page)
      await page.keyboard.press('Escape')
      return found
    }
    same(await itemsOf('demo:near'), ['Open in New Window'], 'the items without destinations')
    same(await itemsOf('demo:shut'), [], 'the items of a workspace that cannot move')
    same(await itemsOf('demo:far'), [], 'the items of a workspace on another host')
  }],

  ['a refused window action is shown and made once', { replies: { 'workspace.menuState': { [AUTH]: { windows: { owner: 'win-1', canOpenNew: true, destinations: [] } } } } }, async (page) => {
    await refuse(page, 'window.focus', 'Orca could not show the window')
    await openMenu(page, AUTH)
    await pick(page, 'Show Window')
    await footerIs(page, 'Orca could not show the window')
    await refuse(page, 'workspace.moveToWindow', 'The workspace is already moving between windows')
    await openMenu(page, AUTH)
    await endReloads(page)
    const reads = await treeReads(page)
    await pick(page, 'Open in New Window')
    await footerIs(page, 'The workspace is already moving between windows')
    same((await footer(page)).startsWith('error: '), true, 'the message is an error')
    await readAgain(page, reads)
    await asked(page, [['window.focus', { windowKey: 'win-1' }], ['workspace.moveToWindow', { workspaceId: AUTH, to: 'new-window' }]], 'the requests')
  }],

  // Wide enough for the list to open beside the menu.
  ['Parent & Children of a workspace without a parent', { width: 1200, replies: { 'workspace.menuState': { [AUTH]: { ...UNSET, parents: { allowed: PARENTS } } } } }, async (page) => {
    await openMenu(page, AUTH)
    same(await items(page), LINKED_ITEMS, 'the items')
    await page.getByRole('menuitem', { name: 'Parent & Children' }).hover()
    same(await submenu(page), ['New Child Worktree…', 'Set Parent Worktree…'], 'the submenu')
    await pick(page, 'Set Parent Worktree…')
    same(await listed(page), ['docs-site', 'drafts', 'web-platform', 'web-platform / fix/invoice-tax'], 'the list')
    same(await page.locator('.picker .cmd-check svg').count(), 0, 'marked parents')
    // On its way out of the list the pointer passes the item that opened it, which must not take the list away.
    await pointAt(page, 'Parent & Children')
    await frames(page, 2)
    await page.locator('.picker .cmd-item', { hasText: 'drafts' }).click()
    same(await popovers(page), 0, 'open menus')
    await asked(page, [['workspace.setParent', { workspaceId: AUTH, parentId: FOLDER }]], 'the request')
  }],

  ['Parent & Children of a workspace with a parent', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { parents: { current: DOCS, allowed: PARENTS } } } } }, async (page) => {
    const open = async (name) => {
      await openMenu(page, AUTH)
      await pick(page, 'Parent & Children')
      same(await submenu(page), ['New Child Worktree…', 'Change Parent Worktree…', 'Open Parent Worktree', 'Remove from Parent'], 'the submenu')
      await pick(page, name)
    }
    const requests = [['workspace.open', { workspaceId: DOCS }], ['workspace.setParent', { workspaceId: AUTH, parentId: null }]]
    await open('Open Parent Worktree')
    await asked(page, requests.slice(0, 1), 'the request to open the parent')
    await endReloads(page)
    const reads = await treeReads(page)
    await open('Remove from Parent')
    await asked(page, requests, 'the request to remove the link')
    await readAgain(page, reads)
    await open('Change Parent Worktree…')
    same(await page.locator('.picker [aria-selected="true"]').allTextContents(), ['docs-site'], 'the marked parent')
    await page.keyboard.press('Enter')
    same(await popovers(page), 0, 'open menus after the marked parent')
    await asked(page, requests, 'the requests after the marked parent')
  }],

  ['a link to a parent that is gone can only be removed or replaced', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { parents: { current: null, allowed: PARENTS } } } } }, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Parent & Children')
    same(await submenu(page), ['New Child Worktree…', 'Set Parent Worktree…', 'Remove from Parent'], 'the submenu')
    await pick(page, 'Remove from Parent')
    await asked(page, [['workspace.setParent', { workspaceId: AUTH, parentId: null }]], 'the request')
  }],

  ['a parent cannot be set when no workspace can be one', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { parents: { allowed: [] } } } } }, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Parent & Children')
    same(await page.locator('.submenu button').evaluateAll((all) => all.map((el) => [el.textContent, el.disabled])), [['New Child Worktree…', false], ['Set Parent Worktree…', true]], 'the choices')
  }],

  ['a parent cannot be changed when no other workspace can be one', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { parents: { current: DOCS, allowed: PARENTS.filter(({ workspaceId }) => workspaceId === DOCS) } } } } }, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Parent & Children')
    same(
      await page.locator('.submenu button').evaluateAll((all) => all.map((el) => [el.textContent, el.disabled])),
      [['New Child Worktree…', false], ['Change Parent Worktree…', true], ['Open Parent Worktree', false], ['Remove from Parent', false]],
      'the choices'
    )
  }],

  // As wide as the usual sidebar, so the submenu and the list cover the menu.
  ['the list of parents by keys', { replies: { 'workspace.menuState': { [AUTH]: { parents: { allowed: PARENTS } } } } }, async (page) => {
    const active = () => page.locator('.picker .cmd-item.active').allTextContents()
    await openMenu(page, AUTH)
    await keyTo(page, 'Parent & Children')
    await page.keyboard.press('ArrowRight')
    same(await focused(page), 'New Child Worktree…', 'the focus in the submenu')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.down('Enter')
    same([await focused(page), await active()], ['Search workspaces', ['docs-site']], 'the focus and the highlight in the list')
    // The second `down` without an `up` is a repeat, as of a key held too long.
    await page.keyboard.down('Enter')
    await page.keyboard.up('Enter')
    same([await popovers(page), await actions(page)], [2, []], 'the menus and the requests after Enter was held')
    for (const key of ['ArrowLeft', 'Escape']) {
      await page.keyboard.press(key)
      same([await popovers(page), await focused(page)], [1, 'Parent & Children'], `the menus and the focus after ${key}`)
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
    }
    await page.keyboard.press('ArrowDown')
    same(await active(), ['drafts'], 'the highlight after Down')
    await page.keyboard.type('tax PLAT')
    same([await listed(page), await active()], [['web-platform / fix/invoice-tax'], ['web-platform / fix/invoice-tax']], 'the list after a search')
    await page.keyboard.type('x')
    same(await page.locator('.picker .setup-note').textContent(), 'No workspaces match your search.', 'the text without a match')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Enter')
    same(await popovers(page), 0, 'open menus')
    await asked(page, [['workspace.setParent', { workspaceId: AUTH, parentId: BILLING }]], 'the request')
  }],

  ['Enter in an input method confirms its text and picks no parent', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { parents: { allowed: PARENTS } } } } }, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Parent & Children')
    await pick(page, 'Set Parent Worktree…')
    same(await focused(page), 'Search workspaces', 'the focus')
    const input = await page.context().newCDPSession(page)
    await input.send('Input.imeSetComposition', { text: 'docs', selectionStart: 4, selectionEnd: 4 })
    same(await page.locator('.picker .cmd-item.active').allTextContents(), ['docs-site'], 'the highlight during the composition')
    await page.evaluate(() => window.addEventListener('keydown', (event) => (window.composing = event.isComposing), { capture: true, once: true }))
    await page.keyboard.press('Enter')
    same(await page.evaluate(() => window.composing), true, 'Enter came during the composition')
    same([await page.locator('.picker').count(), await actions(page)], [1, []], 'the open lists and the requests after Enter')
  }],

  ['a refused parent is told with the reason of Orca and the tree is read again', { width: 800, replies: { 'workspace.menuState': { [AUTH]: { parents: { allowed: PARENTS } } } } }, async (page) => {
    const reason = 'Parent selector would create a lineage cycle.'
    await refuse(page, 'workspace.setParent', reason)
    await openMenu(page, AUTH)
    await pick(page, 'Parent & Children')
    await pick(page, 'Set Parent Worktree…')
    await endReloads(page)
    await reread(page, 'tree.load', () => document.querySelector('.picker .cmd-item').click())
    await footerIs(page, reason)
    same(await footer(page), `error: ${reason}`, 'the message')
    await asked(page, [['workspace.setParent', { workspaceId: AUTH, parentId: DOCS }]], 'the request, made once')
  }],

  ['New Child Worktree… creates a worktree with the typed name, shows that it takes time, and opens the new one', CHILD, async (page) => {
    await page.evaluate(() => {
      const { request } = window.orca.plugin
      window.limits = []
      window.orca.plugin.request = (name, input, options) => {
        if (name === 'worktree.createChild') window.limits.push(options?.timeoutMs)
        return request(name, input, options)
      }
    })
    await hold(page, 'worktree.createChild')
    await openChildForm(page)
    same([await page.locator('.popover .options-title').textContent(), await fields(page), await focusedField(page)], ['New child worktree', [['Name', '']], 'Name'], 'the title, the fields and the focus')
    for (const blank of ['', '   ']) {
      await field(page, 'Name').fill(blank)
      await page.keyboard.press('Enter')
      same([await popovers(page), await page.locator('.popover .edit-save').isDisabled()], [1, true], `the form with the name ${JSON.stringify(blank)}`)
    }
    same(await page.evaluate(() => window.panelTest.waiting.length), 0, 'the requests with an empty name')
    await field(page, 'Name').fill(' --tax tests ')
    await endReloads(page)
    await page.keyboard.press('Enter')
    await isHeld(page)
    same([await childButton(page), await footer(page)], ['Creating…', 'Creating worktree…'], 'the button and the message while it is created')
    // A second Enter must not create another one, nor may a name typed now differ from the one sent.
    await page.keyboard.press('Enter')
    await page.keyboard.type('x')
    same([await fields(page), await page.evaluate(() => window.panelTest.waiting.length)], [[['Name', ' --tax tests ']], 1], 'the name and the requests under way')
    const reads = await treeReads(page)
    await release(page)
    await asked(page, [['worktree.createChild', { workspaceId: AUTH, name: '--tax tests' }], ['workspace.open', { workspaceId: 'demo:child' }]], 'the requests')
    await readAgain(page, reads)
    same([await popovers(page), await footer(page), await page.evaluate(() => window.limits)], [0, '', [120_000]], 'open forms, the message and the time limit')
  }],

  ['a child worktree that was not created leaves the form with the name and the reason, and nothing is repeated by itself', CHILD, async (page) => {
    const request = ['worktree.createChild', { workspaceId: AUTH, name: 'tax' }]
    const failures = [
      ['A branch with this name exists', undefined, 'A branch with this name exists'],
      // What the panel gets when the worker did not answer within the time limit.
      ['timeout', 'timeout', 'Orca did not answer in time. The worktree may still appear in the tree.']
    ]
    await openChildForm(page)
    await field(page, 'Name').fill('tax')
    await endReloads(page)
    for (const [at, [message, code, reason]] of failures.entries()) {
      await refuse(page, 'worktree.createChild', message, code)
      const reads = await treeReads(page)
      await press(page, 'Create')
      await page.waitForFunction((reason) => document.querySelector('.popover [role="alert"]')?.textContent === reason, reason, WAIT)
      await readAgain(page, reads)
      same([await fields(page), await childButton(page), await footer(page)], [[['Name', 'tax']], 'Create', ''], `the form and the message after ${message}`)
      await asked(page, Array(at + 1).fill(request), `the requests after ${message}`)
    }
    await refuse(page, 'worktree.createChild', null)
    await field(page, 'Name').fill('vat')
    await press(page, 'Create')
    await asked(page, [request, request, ['worktree.createChild', { workspaceId: AUTH, name: 'vat' }], ['workspace.open', { workspaceId: 'demo:child' }]], 'the requests after another name')
    same(await popovers(page), 0, 'open forms after it')
  }],

  ['the form of a child worktree closed while it is created gives the reason under the tree', CHILD, async (page) => {
    await refuse(page, 'worktree.createChild', 'A branch with this name exists')
    await hold(page, 'worktree.createChild')
    await openChildForm(page)
    await field(page, 'Name').fill('tax')
    await page.keyboard.press('Enter')
    await isHeld(page)
    await page.keyboard.press('Escape')
    same([await popovers(page), await footer(page)], [0, 'Creating worktree…'], 'open forms and the message after Escape')
    await release(page)
    await footerIs(page, 'A branch with this name exists')
    same(await footer(page), 'error: A branch with this name exists', 'the message')
  }],

  ['a child worktree opened after its form was closed leaves the reason of a refused deletion under the tree', CHILD, async (page) => {
    await refuse(page, 'workspace.delete', 'The worktree is locked')
    await hold(page, 'worktree.createChild')
    await openChildForm(page)
    await field(page, 'Name').fill('tax')
    await page.keyboard.press('Enter')
    await isHeld(page)
    await page.keyboard.press('Escape')
    await openMenu(page, BILLING)
    await pick(page, 'Delete')
    await press(page, 'Delete')
    await footerIs(page, 'The worktree is locked')
    await release(page)
    await asked(page, [['workspace.delete', { workspaceId: BILLING, force: false }], ['worktree.createChild', { workspaceId: AUTH, name: 'tax' }], ['workspace.open', { workspaceId: 'demo:child' }]], 'the requests')
    same(await footer(page), 'error: The worktree is locked', 'the message after the opening')
  }],

  ['a child worktree created without its parent is opened, and the warning of Orca stays under the tree', { replies: { 'worktree.createChild': { workspaceId: 'demo:child', warning: 'Worktree created, but without its parent.' } } }, async (page) => {
    await openChildForm(page)
    await field(page, 'Name').fill('tax')
    await endReloads(page)
    const reads = await treeReads(page)
    await page.keyboard.press('Enter')
    await footerIs(page, 'Worktree created, but without its parent.')
    await readAgain(page, reads)
    same([await popovers(page), await footer(page)], [0, 'error: Worktree created, but without its parent.'], 'open forms and the message')
    await asked(page, [['worktree.createChild', { workspaceId: AUTH, name: 'tax' }], ['workspace.open', { workspaceId: 'demo:child' }]], 'the requests')
  }],

  ['a child worktree created without its parent that cannot be opened gives both reasons', { replies: { 'worktree.createChild': { workspaceId: 'demo:child', warning: 'Worktree created, but without its parent.' } } }, async (page) => {
    await refuse(page, 'workspace.open', 'Orca is away')
    await openChildForm(page)
    await field(page, 'Name').fill('tax')
    await page.keyboard.press('Enter')
    await asked(page, [['worktree.createChild', { workspaceId: AUTH, name: 'tax' }], ['workspace.open', { workspaceId: 'demo:child' }]], 'the requests')
    same([await popovers(page), await footer(page)], [0, 'error: Worktree created, but without its parent. Could not open it: Orca is away'], 'open forms and the message')
  }],

  ['New Child Worktree… by keys, and its form stays when the person leaves the panel', CHILD, async (page) => {
    await openMenu(page, AUTH)
    await keyTo(page, 'Parent & Children')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await page.keyboard.type('tax')
    for (const [keys, expected] of [['Tab', 'Create'], ['Tab', 'Name'], ['Shift+Tab', 'Create']]) {
      await page.keyboard.press(keys)
      same(await focusedField(page), expected, `the focus after ${keys}`)
    }
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    same([await popovers(page), await fields(page)], [1, [['Name', 'tax']]], 'the form after leaving')
    await page.keyboard.press('Enter')
    await asked(page, [['worktree.createChild', { workspaceId: AUTH, name: 'tax' }], ['workspace.open', { workspaceId: 'demo:child' }]], 'the requests')
    await openChildForm(page)
    await page.keyboard.press('Escape')
    same(await popovers(page), 0, 'open forms after Escape')
  }],

  ['mark a workspace read', {}, async (page) => {
    await openMenu(page, GATEWAY)
    await pick(page, 'Mark Read')
    await asked(page, [['workspace.setUnread', { workspaceId: GATEWAY, unread: false }]], 'the request')
  }],

  ['mark a workspace unread', {}, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Mark Unread')
    await asked(page, [['workspace.setUnread', { workspaceId: AUTH, unread: true }]], 'the request')
  }],

  ['mark a tab read', { ...TABS, replies: { 'tabs.load': { [ROUTER]: [{ ...CHAT, unread: true }] } } }, async (page) => {
    await openMenu(page, tabKey(CHAT))
    await pick(page, 'Mark Read')
    await asked(page, [['tab.setUnread', { tab: { ...CHAT, unread: true }, unread: false }]], 'the request')
  }],

  ['mark a tab unread', TABS, async (page) => {
    await openMenu(page, tabKey(CHAT))
    await pick(page, 'Mark Unread')
    await asked(page, [['tab.setUnread', { tab: CHAT, unread: true }]], 'the request')
  }],

  // ------------------------------------------------------------ saved settings
  ['favorite', { storage: { 'groups:v1': [TEAM] } }, async (page) => {
    await openMenu(page, GATEWAY)
    await pick(page, 'Add to Favorites')
    same(await saved(page), [['favorites:v1', [GATEWAY]]], 'what Add to Favorites saves')
    same(await rowKeys(page, 'fav'), [`fav:${GATEWAY}`], 'the rows of Favorites')
    await openMenu(page, DOCS)
    await pick(page, 'Add to Favorites')
    same((await saved(page)).slice(1), [['favorites:v1', [GATEWAY, DOCS]], ['groups:v1', [{ ...TEAM, projects: [ROUTER] }]]], 'what it saves for a project of a group')
    await openMenu(page, `fav:${GATEWAY}`)
    await pick(page, 'Remove from Favorites')
    same((await saved(page)).slice(3), [['favorites:v1', [DOCS]]], 'what Remove from Favorites saves')
  }],

  ['hide', { storage: { 'favorites:v1': [MOBILE, GATEWAY] } }, async (page) => {
    await openMenu(page, DOCS)
    await pick(page, 'Hide')
    same(await saved(page), [['hidden:v1', [DOCS]]], 'what Hide saves')
    same((await rowKeys(page, 'projects')).includes(DOCS), false, 'the project is still in Projects')
    await openMenu(page, `fav:${MOBILE}`)
    await pick(page, 'Hide')
    same((await saved(page)).slice(1), [['hidden:v1', [DOCS, MOBILE]], ['favorites:v1', [GATEWAY]]], 'what it saves for a favorite')
  }],

  ['unhide', { storage: { 'hidden:v1': [DOCS, MOBILE], collapsed: [] } }, async (page) => {
    await openMenu(page, `hidden:${DOCS}`)
    same(await items(page), ['New tab', 'New workspace', '-', 'Unhide', '-', 'Sleep', 'Mark Unread', ...WORKSPACE_ITEMS, '-', 'Remove Project from Orca'], 'the items of a hidden project')
    await pick(page, 'Unhide')
    same(await saved(page), [['hidden:v1', [MOBILE]]], 'what Unhide saves')
    same((await rowKeys(page, 'projects')).includes(DOCS), true, 'the project is in Projects again')
  }],

  ['new group', { storage: { 'display:v1': { sort: 'manual' }, 'manualOrder:v1': { folder: [], flat: [DOCS, ROUTER] } } }, async (page) => {
    await openMenu(page, DOCS)
    await pick(page, 'New group from project')
    same([await page.locator('.popover .options-title').textContent(), await page.locator('.popover [aria-checked="true"]').getAttribute('aria-label')], ['New group', 'None'], 'the form')
    await page.keyboard.type('Texts')
    await page.getByRole('radio', { name: 'Green' }).click()
    same(await saved(page), [], 'what is saved before Create')
    await press(page, 'Create')
    const changes = await saved(page)
    const { id, ...group } = changes[0]?.[1][0] ?? {}
    same(group, { name: 'Texts', projects: [DOCS], color: '#22c55e' }, 'the saved group')
    same(changes.map(([key]) => key), ['groups:v1', 'manualOrder:v1'], 'the saved settings')
    same(changes[1][1], { folder: [], flat: [`group:${id}`, ROUTER] }, 'the saved order: the group takes the place of its project')
  }],

  ['rename a group and pick its colour', { storage: { 'groups:v1': [TEAM, OTHERS] } }, async (page) => {
    const color = (name) => page.getByRole('menuitemradio', { name, exact: true })
    await openMenu(page, 'group:team')
    same(await page.locator('.popover [aria-checked="true"]').getAttribute('aria-label'), 'Red', 'the colour before')
    await pick(page, 'Rename')
    same([await page.locator('.popover .options-title').textContent(), await page.locator('.edit-input').inputValue(), await page.locator('.popover .swatch').count()], ['Rename group', 'Team', 0], 'the form')
    await page.keyboard.type('Crew')
    await press(page, 'Save')
    const crew = { ...TEAM, name: 'Crew' }
    await openMenu(page, 'group:team')
    await color('Blue').click()
    same(await popovers(page), 0, 'open menus after a colour')
    await openMenu(page, 'group:team')
    await color('None').click()
    const { color: _color, ...plain } = crew
    same(await saved(page), [crew, { ...crew, color: '#3b82f6' }, plain].map((team) => ['groups:v1', [team, OTHERS]]), 'what is saved')
  }],

  ['ungroup', { storage: { 'groups:v1': [TEAM, OTHERS], 'favorites:v1': ['group:team', GATEWAY], 'hidden:v1': [], 'manualOrder:v1': { folder: [], flat: ['group:team', GATEWAY] } } }, async (page) => {
    await openMenu(page, 'fav:group:team')
    await pick(page, 'Ungroup all projects')
    const order = [...TEAM.projects, GATEWAY]
    same(await saved(page), [['groups:v1', [OTHERS]], ['favorites:v1', order], ['hidden:v1', []], ['manualOrder:v1', { folder: [], flat: order }]], 'what is saved')
  }],

  // Wide enough for the submenu to open beside its menu, so the mouse opens it by hover.
  ['move to group', { width: 800, storage: { 'groups:v1': [TEAM, OTHERS] } }, async (page) => {
    await openMenu(page, DOCS)
    await page.getByRole('menuitem', { name: 'Move to group' }).hover()
    same(await items(page, '.submenu .menu'), ['Others'], 'the other groups')
    await page.getByRole('menuitem', { name: 'Hide' }).hover()
    await page.locator('.submenu').waitFor({ state: 'detached' })
    await pick(page, 'Move to group')
    same(await focused(page), 'Others', 'the focus after a click')
    await pick(page, 'Others')
    same(await saved(page), [['groups:v1', [{ ...TEAM, projects: [ROUTER] }, { ...OTHERS, projects: [MOBILE, DOCS] }]]], 'what Move to group saves')
    await openMenu(page, DOCS)
    await pick(page, 'Remove from group')
    same((await saved(page)).slice(1), [['groups:v1', [{ ...TEAM, projects: [ROUTER] }, OTHERS]]], 'what Remove from group saves')
  }],

  // ------------------------------------------------------------ submenus
  ['Move to group by keys', { width: 800, storage: { 'groups:v1': [TEAM, OTHERS] } }, async (page) => {
    await openMenu(page, DOCS)
    await keyTo(page, 'Move to group')
    for (const [opens, closes] of [['Enter', 'ArrowLeft'], ['ArrowRight', 'Escape']]) {
      await page.keyboard.press(opens)
      same([await submenu(page), await focused(page)], [['Others'], 'Others'], `the submenu and the focus after ${opens}`)
      await page.keyboard.press(closes)
      same([await submenu(page), await popovers(page), await focused(page)], [null, 1, 'Move to group'], `the submenu, the open menus and the focus after ${closes}`)
    }
  }],

  ['a diagonal path to a submenu keeps it open', { width: 800, storage: { 'groups:v1': [TEAM, OTHERS] } }, async (page) => {
    await openMenu(page, DOCS)
    await stopClock(page)
    await pointAt(page, 'Move to group')
    same([await submenu(page), await focused(page)], [['Others'], 'New tab'], 'the submenu and the focus after the hover')
    await pointAt(page, 'Add to Favorites')
    await page.clock.runFor(200)
    same(await submenu(page), ['Others'], 'the submenu while the pointer crosses another item')
    await pointAt(page, 'Others')
    await page.clock.runFor(1000)
    same(await submenu(page), ['Others'], 'the submenu under the pointer')
    await pointAt(page, 'Hide')
    await page.clock.runFor(249)
    same(await submenu(page), ['Others'], 'the submenu just before the end of the grace period')
    await page.clock.runFor(1)
    same([await submenu(page), await popovers(page)], [null, 1], 'the submenu and the open menus after the grace period')
    await page.clock.resume()
  }],

  // The default panel is narrow, so the submenu covers its menu.
  ['a submenu over its menu has a way back', { storage: { 'groups:v1': [TEAM, OTHERS] } }, async (page) => {
    await openMenu(page, DOCS)
    await pointAt(page, 'Move to group')
    same(await submenu(page), null, 'the submenu after a hover')
    await page.mouse.down()
    await page.mouse.up()
    same([await submenu(page), await focused(page)], [['Back', '-', 'Others'], 'Others'], 'the submenu and the focus after a click')
    await press(page, 'Back to menu')
    same([await submenu(page), await popovers(page), await focused(page)], [null, 1, 'Move to group'], 'the submenu, the open menus and the focus after Back')
  }],

  ['two submenus in one menu by keys and clicks', { width: 800 }, async (page) => {
    await openFixture(page)
    await keyTo(page, 'Color')
    await page.keyboard.press('ArrowRight')
    same([await submenu(page), await expanded(page)], [['Red', 'Blue'], ['Color']], 'the first submenu by a key')
    await page.keyboard.press('ArrowLeft')
    await keyTo(page, 'Size')
    await page.keyboard.press('Enter')
    same([await submenu(page), await expanded(page), await focused(page)], [['Small', 'Large'], ['Size'], 'Small'], 'the second submenu by a key')
    await page.keyboard.press('Escape')
    same([await submenu(page), await expanded(page), await focused(page)], [null, [], 'Size'], 'no submenu after Escape')
    // Opened by hover, a submenu leaves the keyboard in the menu, so a key can open the other one over it.
    await pointAt(page, 'Color')
    same([await submenu(page), await focused(page)], [['Red', 'Blue'], 'Size'], 'the first submenu by hover')
    await page.keyboard.press('ArrowRight')
    same([await submenu(page), await expanded(page), await focused(page)], [['Small', 'Large'], ['Size'], 'Small'], 'the second submenu by a key in place of the first')
    await pick(page, 'Color')
    same([await submenu(page), await expanded(page), await focused(page)], [['Red', 'Blue'], ['Color'], 'Red'], 'the first submenu by a click in place of the second')
  }],

  ['two submenus in one menu by hover', { width: 800 }, async (page) => {
    await openFixture(page)
    await stopClock(page)
    await pointAt(page, 'Color')
    await page.mouse.down()
    await page.mouse.up()
    same(await focused(page), 'Red', 'the focus after a click')
    // The item of the other submenu is on the diagonal path to this one.
    await pointAt(page, 'Size')
    await page.clock.runFor(200)
    same(await submenu(page), ['Red', 'Blue'], 'the submenu while the pointer crosses the item of the other one')
    await pointAt(page, 'Blue')
    await page.clock.runFor(1000)
    same(await submenu(page), ['Red', 'Blue'], 'the submenu under the pointer')
    await pointAt(page, 'Size')
    await page.clock.runFor(250)
    same([await submenu(page), await expanded(page), await focused(page)], [['Small', 'Large'], ['Size'], 'Small'], 'the other submenu after the grace period, with the keyboard the first one had')
    await page.locator('.submenu').evaluate((el) => (el.dataset.first = ''))
    await pointAt(page, 'Copy')
    await pointAt(page, 'Size')
    await page.clock.runFor(1000)
    same(await page.locator('.submenu[data-first]').count(), 1, 'the same submenu after the pointer came back to its item')
    // The pointer still rests on the item of the other submenu, so nothing enters it.
    await page.keyboard.press('Escape')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowRight')
    same([await submenu(page), await focused(page)], [['Red', 'Blue'], 'Red'], 'the first submenu by a key')
    await page.mouse.move(...(await middle(page, 'Size')).map((at) => at + 2))
    await page.clock.runFor(250)
    same(await submenu(page), ['Small', 'Large'], 'the other submenu after a move over its item')
    await page.clock.resume()
  }],

  ['a submenu left by the pointer gives the focus back', { width: 800 }, async (page) => {
    await openFixture(page)
    await stopClock(page)
    await pick(page, 'Color')
    same(await focused(page), 'Red', 'the focus after a click')
    await pointAt(page, 'Copy')
    await page.clock.runFor(250)
    same([await submenu(page), await focused(page)], [null, 'Color'], 'the submenu and the focus after the grace period')
    await page.clock.resume()
  }],

  ['a submenu over its menu left for the item of another gives the focus back', {}, async (page) => {
    await openFixture(page)
    await stopClock(page)
    await pick(page, 'Size')
    same([await submenu(page), await focused(page)], [['Back', '-', 'Small', 'Large'], 'Small'], 'the submenu and the focus after a click')
    await pointAt(page, 'Color')
    await page.clock.runFor(250)
    same([await submenu(page), await focused(page)], [null, 'Size'], 'the submenu and the focus after the grace period')
    await page.clock.resume()
  }],

  ['a pen back on the item of a submenu keeps it open', { width: 800 }, async (page) => {
    await openFixture(page)
    await stopClock(page)
    await pick(page, 'Color')
    await page.locator('.submenu').evaluate((el) => (el.dataset.first = ''))
    await page.getByRole('menuitem', { name: 'Color', exact: true }).evaluate((el) => el.addEventListener('pointerenter', (event) => (el.dataset.entered = event.pointerType)))
    const input = await page.context().newCDPSession(page)
    for (const name of ['Copy', 'Color']) {
      const [x, y] = await middle(page, name)
      await input.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, pointerType: 'pen' })
    }
    same(await page.locator('.menu-item[data-entered="pen"]:hover').allTextContents(), ['Color'], 'the item the pen came back to')
    await page.clock.runFor(1000)
    same([await submenu(page), await page.locator('.submenu[data-first]').count()], [['Red', 'Blue'], 1], 'the same submenu after the grace period')
    await page.clock.resume()
  }],

  ['a marked choice in a submenu', { width: 800 }, async (page) => {
    await openFixture(page)
    await pick(page, 'Status')
    const choices = await page.locator('.submenu button').evaluateAll((all) => all.map((el) => [el.textContent, el.getAttribute('role'), el.getAttribute('aria-checked'), el.querySelector('.sort-radio.on') !== null]))
    same(choices.slice(0, 2), [['Todo', 'menuitemradio', 'false', false], ['Done', 'menuitemradio', 'true', true]], 'the choices')
    same(choices.at(-1), ['Manage', 'menuitem', null, false], 'a plain item beside them')
    await page.getByRole('menuitemradio', { name: 'Todo', checked: false }).click()
    same(await page.evaluate(() => window.picked), ['Todo'], 'what is picked')
  }],

  ['a separator in a submenu', { width: 800 }, async (page) => {
    await openFixture(page)
    await pick(page, 'Status')
    same(await submenu(page), ['Todo', 'Done', '-', 'Clear', 'Manage'], 'the entries')
  }],

  ['a disabled item in a submenu', { width: 800 }, async (page) => {
    await openFixture(page)
    await pick(page, 'Status')
    await keyTo(page, 'Done')
    await page.keyboard.press('ArrowDown')
    same(await focused(page), 'Manage', 'the focus after Down over the disabled item')
    const clear = page.getByRole('menuitem', { name: 'Clear' })
    await clear.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Space')
    same(await page.evaluate(() => window.picked.filter((label) => label === 'Clear')), [], 'what the keys pick')
    await page.mouse.click(...(await middle(page, 'Clear')))
    same([await page.evaluate(() => window.picked.filter((label) => label === 'Clear')), await clear.count()], [[], 1], 'what a click picks, and the submenu stays')
    await page.keyboard.press('ArrowUp')
    same(await focused(page), 'Done', 'the focus after the click and Up')
    same(await clear.isDisabled(), true, 'the item is disabled for assistive technology')
  }],

  ['a submenu with nothing to pick closes on Left', { width: 800 }, async (page) => {
    await openFixture(page)
    await keyTo(page, 'Parent')
    await page.keyboard.press('ArrowRight')
    same([await submenu(page), await focused(page)], [['None'], 'Parent'], 'the submenu and the focus after Right')
    await page.keyboard.press('ArrowLeft')
    same([await submenu(page), await popovers(page), await focused(page)], [null, 1, 'Parent'], 'the submenu, the open menus and the focus after Left')
  }],

  ['Left closes a submenu over its menu from another item', { width: 300 }, async (page) => {
    await openFixture(page)
    await pick(page, 'Parent')
    await page.keyboard.press('ArrowUp')
    same([await submenu(page), await focused(page)], [['Back', '-', 'None'], 'Status'], 'the submenu and the focus after a click and Up')
    await page.keyboard.press('ArrowLeft')
    same([await submenu(page), await popovers(page), await focused(page)], [null, 1, 'Parent'], 'the submenu, the open menus and the focus after Left')
  }],

  ['Left closes a submenu opened by hover from the item of another', { width: 800 }, async (page) => {
    await openFixture(page)
    await stopClock(page)
    await pick(page, 'Color')
    await pointAt(page, 'Parent')
    await page.clock.runFor(250)
    same([await submenu(page), await focused(page)], [['None'], 'Color'], 'the submenu and the focus after the grace period')
    await page.keyboard.press('ArrowLeft')
    same([await submenu(page), await popovers(page), await focused(page)], [null, 1, 'Parent'], 'the submenu, the open menus and the focus after Left')
    await page.clock.resume()
  }],

  ['Enter held on the item of a submenu picks nothing in it', { width: 800 }, async (page) => {
    await openFixture(page)
    await keyTo(page, 'Color')
    await page.keyboard.down('Enter')
    same(await focused(page), 'Red', 'the focus after Enter')
    await page.keyboard.down('Enter')
    same(await page.evaluate(() => window.picked), [], 'what the repeated Enter picks')
    await page.keyboard.up('Enter')
    await page.keyboard.press('Enter')
    same(await page.evaluate(() => window.picked), ['Red'], 'what a new Enter picks')
  }],

  ['a switch of Display options', TABS, async (page) => {
    await page.getByRole('button', { name: 'Display options' }).click()
    await page.getByRole('switch', { name: 'Activity time' }).click()
    same(await saved(page), [['display:v1', { ...DISPLAY, time: 'hide' }]], 'what Activity time saves')
    same(await page.locator('.row .age').count(), 0, 'the ages on screen')
    await page.getByRole('switch', { name: 'Tabs', exact: true }).click()
    same((await saved(page)).slice(1), [['display:v1', { ...DISPLAY, time: 'hide', tabs: 'hide' }]], 'what Tabs saves')
    same(await page.locator('.row.tab').count(), 0, 'the tabs on screen')
    // Counted in the same task as the click, so that no read by a timer of the panel gets in between.
    const reads = await page.getByRole('switch', { name: 'Tabs', exact: true }).evaluate((el) => {
      const count = () => window.panelTest.calls.filter(([name]) => name === 'tabs.load').length
      const before = count()
      el.click()
      return count() - before
    })
    same(reads, 1, 'reads of the tabs at once after Tabs is on')
    await row(page, tabKey(CHAT)).waitFor()
    same(await popovers(page), 1, 'the window stays open')
  }],

  // ------------------------------------------------------------ several workspaces
  ['Cmd-click selects workspaces, opens nothing and keeps the rows', TABS, async (page) => {
    await page.evaluate(() => (window.before = [...document.querySelectorAll('.row')]))
    await clickWith(page, 'Meta', AUTH)
    await clickWith(page, 'Meta', GATEWAY)
    // The middle of this row is the space that folds its tabs.
    await clickWith(page, 'Meta', ROUTER)
    same(await chosen(page), [GATEWAY, ROUTER, AUTH], 'the selected rows')
    for (const key of ['demo:web-platform', tabKey(FILE)]) await clickWith(page, 'Meta', key)
    same(await chosen(page), [GATEWAY, ROUTER, AUTH], 'the selected rows after a project that only folds and a tab')
    await clickWith(page, 'Meta', GATEWAY)
    same(await chosen(page), [ROUTER, AUTH], 'the selected rows after a second click on one')
    await clickWith(page, 'Shift', DOCS)
    same(await page.evaluate(() => [...document.querySelectorAll('.row')].map((el, i) => el === window.before[i]).filter((same) => !same)), [], 'the rows that are new elements')
    await asked(page, [], 'the requests')
    same(await saved(page), [], 'what is saved')
  }],

  ['Shift-click selects the workspaces from the last clicked row', TABS, async (page) => {
    await clickWith(page, 'Shift', MOBILE)
    same(await chosen(page), [MOBILE], 'without a row clicked before')
    await row(page, 'demo:cli-tools').click()
    const opened = [['workspace.open', { workspaceId: 'demo:cli-tools' }]]
    await clickWith(page, 'Shift', MOBILE)
    same(await chosen(page), ['cli-tools', 'design-system', 'docs-site', 'mobile-app'].map(demo), 'down from the clicked row')
    await clickWith(page, 'Shift', GATEWAY)
    same(await chosen(page), ['api-gateway', 'cli-tools'].map(demo), 'up from the same row')
    await clickWith(page, 'Meta', ROUTER)
    await clickWith(page, 'Shift', AUTH)
    same(await chosen(page), [ROUTER, 'demo:web-platform:main', AUTH], 'from the row clicked with Cmd, over tabs and a project that only folds')
    await asked(page, opened, 'the requests')
    same(await saved(page), [], 'what is saved')
  }],

  ['a plain click and Escape clear the selection', {}, async (page) => {
    const select = async () => {
      await clickWith(page, 'Meta', AUTH)
      await clickWith(page, 'Meta', GATEWAY)
      same(await chosen(page), [GATEWAY, AUTH], 'the selected rows')
    }
    await select()
    await row(page, DOCS).click()
    same(await chosen(page), [], 'the selected rows after a click')
    await asked(page, [['workspace.open', { workspaceId: DOCS }]], 'the requests')
    await select()
    await row(page, 'demo:web-platform').click()
    same([await chosen(page), await rowKeys(page, 'projects').then((keys) => keys.includes(AUTH))], [[], false], 'the selected rows after a project was folded, and whether its worktree is shown')
    await row(page, 'demo:web-platform').click()
    await select()
    await page.keyboard.press('Escape')
    same(await chosen(page), [], 'the selected rows after Escape')
    await select()
    await page.keyboard.press('Enter')
    same(await chosen(page), [], 'the selected rows after Enter')
    await asked(page, [DOCS, GATEWAY].map((workspaceId) => ['workspace.open', { workspaceId }]), 'the requests in the end')
  }],

  ['Escape in an input method of the filter leaves the selection', {}, async (page) => {
    await clickWith(page, 'Meta', AUTH)
    await clickWith(page, 'Meta', GATEWAY)
    const filter = page.getByRole('searchbox')
    await filter.focus()
    const input = await page.context().newCDPSession(page)
    await input.send('Input.imeSetComposition', { text: 'feat', selectionStart: 4, selectionEnd: 4 })
    same([await filter.inputValue(), await chosen(page)], ['feat', [GATEWAY, AUTH]], 'the filter and the selected rows during the composition')
    await page.evaluate(() => window.addEventListener('keydown', (event) => (window.composing = event.isComposing), { capture: true, once: true }))
    await page.keyboard.press('Escape')
    same(await page.evaluate(() => window.composing), true, 'Escape came during the composition')
    same(await chosen(page), [GATEWAY, AUTH], 'the selected rows after Escape in the composition')
  }],

  ['a workspace without a row leaves the selection', {}, async (page) => {
    await clickWith(page, 'Meta', AUTH)
    await clickWith(page, 'Meta', GATEWAY)
    await clickWith(page, 'Meta', DOCS)
    const filter = page.getByRole('searchbox')
    await filter.fill('feat')
    same(await chosen(page), [GATEWAY, AUTH], 'the selected rows under a filter')
    await filter.fill('')
    same(await chosen(page), [GATEWAY, AUTH], 'the selected rows after the filter')
    // Folds and opens everything, without a click on a row.
    await page.locator('.projects-section .header').hover()
    await page.getByRole('button', { name: 'Collapse all' }).evaluate((el) => (el.click(), el.click()))
    same(await chosen(page), [], 'the selected rows after a fold')
    await clickWith(page, 'Meta', AUTH)
    await clickWith(page, 'Meta', GATEWAY)
    await reread(page, 'tree.load', () => {
      const { replies, emit } = window.panelTest
      const without = (nodes) => nodes.filter(({ key }) => key !== 'demo:api-gateway').map((node) => ({ ...node, children: without(node.children) }))
      window.fullTree = replies['tree.load']
      replies['tree.load'] = replies['tree.status'] = { nodes: without(window.fullTree.nodes) }
      emit('tree.changed', {})
    })
    same(await chosen(page), [AUTH], 'the selected rows after a reload without one')
    await reread(page, 'tree.load', () => {
      window.panelTest.replies['tree.load'] = window.panelTest.replies['tree.status'] = window.fullTree
      window.panelTest.emit('tree.changed', {})
    })
    same([await chosen(page), await row(page, GATEWAY).count()], [[AUTH], 1], 'the selected rows after it came back')
  }],

  ...['light', 'dark'].map((theme) => [`a selected row looks like no other row, ${theme}`, { ...TABS, theme }, async (page) => {
    const look = (key) => row(page, key).evaluate((el) => {
      const { backgroundColor, backgroundImage, boxShadow, outlineStyle, outlineColor } = getComputedStyle(el)
      return [backgroundColor, backgroundImage, boxShadow, outlineStyle, outlineColor].join(' ')
    })
    const looks = {}
    // `tiny-router` has its tabs open, which draws the light of the pointer and the open card in another way.
    for (const key of [DOCS, ROUTER]) {
      const at = (state) => `${state}, ${key}`
      const away = () => page.mouse.move(1, 1)
      await away()
      looks[at('plain')] = await look(key)
      await row(page, key).hover()
      looks[at('hovered')] = await look(key)
      await row(page, key).locator('.label').click()
      await away()
      same(await page.locator('.row.current').evaluateAll((all) => all.map((el) => el.dataset.key)), [key], 'the row of the open workspace')
      looks[at('open')] = await look(key)
      await clickWith(page, 'Meta', key)
      await away()
      looks[at('open and selected')] = await look(key)
      await row(page, GATEWAY).click()
      await clickWith(page, 'Meta', key)
      looks[at('selected and hovered')] = await look(key)
      await away()
      looks[at('selected')] = await look(key)
      await page.keyboard.press('Escape')
      const own = Object.entries(looks).filter(([name]) => name.endsWith(key))
      same(own.filter(([, look], i) => own.findIndex(([, other]) => other === look) !== i).map(([name]) => name), [], 'the states that look like another one')
    }
  }]),

  ['the ring of a selected row stands out from the one of the open workspace in the dark theme', { theme: 'dark' }, async (page) => {
    await row(page, ROUTER).click()
    await clickWith(page, 'Meta', DOCS)
    await page.mouse.move(1, 1)
    same([await page.locator('.row.current').evaluateAll((all) => all.map((el) => el.dataset.key)), await chosen(page)], [[ROUTER], [DOCS]], 'the open and the selected row')
    /** The WCAG luminance of the drawn left edge of a row. */
    const ring = async (key) => {
      const shot = (await row(page, key).screenshot()).toString('base64')
      return page.evaluate(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
        const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')
        canvas.drawImage(image, 0, 0)
        const [r, g, b] = [...canvas.getImageData(1, Math.floor(image.height / 2), 1, 1).data].map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }, shot)
    }
    const contrast = ((await ring(DOCS)) + 0.05) / ((await ring(ROUTER)) + 0.05)
    // What WCAG asks of two marks told apart by their colour.
    same(contrast >= 3, true, `the contrast of the two rings, ${contrast.toFixed(2)}, is at least 3`)
  }],

  // With all its worktrees in Favorites the project opens its main checkout, which is in Favorites too.
  ['the menu of several workspaces, one of them shown twice', { storage: { 'favorites:v1': ['demo:web-platform:main', AUTH, 'demo:web-platform:billing'] } }, async (page) => {
    const twice = ['fav:demo:web-platform:main', 'demo:web-platform']
    await clickWith(page, 'Meta', twice[0])
    same(await chosen(page), twice, 'the rows of the workspace shown twice')
    await openMenu(page, twice[1])
    same([(await items(page))[0], await chosen(page)], ['New tab', []], 'the first item and the selected rows after a right click on the only selected workspace')
    await page.keyboard.press('Escape')
    await clickWith(page, 'Meta', twice[1])
    await clickWith(page, 'Meta', GATEWAY)
    const several = ['Sleep 2 Workspaces', '-', 'Move Statuses To', '-', 'Delete 0 Workspaces']
    await openMenu(page, twice[1])
    same(await items(page), several, 'the items by a right click')
    same(await focused(page), 'Sleep 2 Workspaces', 'the focus')
    await page.keyboard.press('Escape')
    same([await popovers(page), await chosen(page)], [0, [twice[0], GATEWAY, twice[1]]], 'open menus and the selected rows after Escape in the menu')
    await row(page, GATEWAY).hover()
    await row(page, GATEWAY).locator('.more').click()
    same(await items(page), several, 'the items by the button')
    await page.keyboard.press('Escape')
    await page.locator('.projects-section .tree').focus()
    await page.keyboard.press('Shift+F10')
    same(await items(page), several, 'the items by a key')
    await page.keyboard.press('Escape')
    await openMenu(page, DOCS)
    same([(await items(page))[0], await chosen(page)], ['New tab', []], 'the first item and the selected rows after a right click on another row')
    same(await stateReads(page).then((reads) => reads[1]), { workspaceIds: ['demo:web-platform', GATEWAY] }, 'what the menu of several read')
  }],

  ['sleep several workspaces', { replies: { 'tabs.load': { [ROUTER]: [FILE], [DOCS]: [CHAT] } } }, async (page) => {
    const select = async (...keys) => {
      await page.keyboard.press('Escape')
      for (const key of keys) await clickWith(page, 'Meta', key)
      await openMenu(page, keys[0])
    }
    const sleep = page.getByRole('menuitem', { name: /^Sleep/ })
    const told = async () => [await sleep.textContent(), await sleep.isDisabled()]
    await holdSleeps(page)
    await select(ROUTER, 'demo:cli-tools')
    same(await told(), ['Sleep 0 Workspaces', true], 'the item when nothing is open')
    same(await focused(page), 'Move Statuses To', 'the focus past the item')
    await page.keyboard.press('Escape')
    await select(ROUTER, DOCS)
    same(await told(), ['Sleep 1 Workspace', false], 'the item when one has something open')
    await page.keyboard.press('Escape')
    await select(AUTH, ROUTER, GATEWAY, DOCS)
    same(await told(), ['Sleep 3 Workspaces', false], 'the item when three have')
    await endReloads(page)
    const reads = await treeReads(page)
    await sleep.click()
    const targets = [{ workspaceId: GATEWAY, name: 'api-gateway' }, { workspaceId: DOCS, name: 'docs-site' }, AUTH_TARGET]
    const requests = [['workspace.sleep', { targets }], ['workspace.sleep', { targets: targets.slice(2) }]]
    await asked(page, requests.slice(0, 1), 'the first request')
    same([await popovers(page), await footer(page)], [0, 'Putting to sleep…'], 'open menus and the message')
    await endSleep(page, { failed: [{ name: 'docs-site', reason: 'timed out' }], left: targets.slice(2) })
    await asked(page, requests, 'the requests')
    await endSleep(page, { failed: [{ name: 'feature/oauth-pkce', reason: 'terminal_still_live' }], left: [] })
    await footerIs(page, 'Could not put to sleep “docs-site”: timed out; “feature/oauth-pkce”: terminal_still_live')
    await readAgain(page, reads)
    await asked(page, requests, 'the requests after the end, none repeated')
  }],

  ['Sleep of several counts only workspaces on this Mac', { replies: { 'tree.load': REMOTE_AND_LOCAL, 'tree.status': REMOTE_AND_LOCAL, 'workspace.menuState': { 'demo:near': UNSET } } }, async (page) => {
    await clickWith(page, 'Meta', 'demo:near')
    await clickWith(page, 'Meta', 'demo:far')
    // Without the tab list both count as open.
    await page.getByRole('button', { name: 'Display options' }).click()
    await page.getByRole('switch', { name: 'Tabs', exact: true }).click()
    await page.keyboard.press('Escape')
    await openMenu(page, 'demo:near')
    same(await items(page), ['Sleep 1 Workspace', '-', 'Move Statuses To', '-', 'Delete 0 Workspaces'], 'the items')
  }],

  ['move several workspaces to a status', { width: 800, replies: { 'workspace.menuState': { [AUTH]: UNSET, [DOCS]: UNSET, [GATEWAY]: { ...UNSET, status: { board: BOARD, current: 'completed' } } } } }, async (page) => {
    const marked = () => page.locator('.submenu [aria-checked="true"]').allTextContents()
    const choose = (name) => page.locator('.submenu').getByRole('menuitemradio', { name, exact: true }).click()
    for (const key of [AUTH, DOCS]) await clickWith(page, 'Meta', key)
    await openMenu(page, AUTH)
    await page.getByRole('menuitem', { name: 'Move Statuses To' }).hover()
    same([await submenu(page), await marked()], [BOARD.map(({ label }) => label), ['Waiting for Bob']], 'the statuses and the shared one')
    await choose('Waiting for Bob')
    await frames(page, 2)
    same([await popovers(page), await footer(page)], [0, ''], 'open menus and the message after the shared status')
    await clickWith(page, 'Meta', GATEWAY)
    await openMenu(page, AUTH)
    await keyTo(page, 'Move Statuses To')
    await page.keyboard.press('ArrowRight')
    same([await focused(page), await marked()], ['Todo', []], 'the focus in the submenu and the marked status of workspaces that differ')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await clickWith(page, 'Meta', 'demo:cli-tools')
    await clickWith(page, 'Meta', GATEWAY)
    await openMenu(page, AUTH)
    await pick(page, 'Move Statuses To')
    same(await marked(), [], 'the marked status when Orca did not tell that of one')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await clickWith(page, 'Meta', GATEWAY)
    await openMenu(page, AUTH)
    await pick(page, 'Move Statuses To')
    await holdSleeps(page, 'workspace.setStatus')
    await refuse(page, 'workspace.setStatus', 'selector_not_found')
    await endReloads(page)
    const reads = await treeReads(page)
    await choose('Done')
    const moved = ['demo:cli-tools', DOCS, AUTH].map((workspaceId) => ['workspace.setStatus', { workspaceId, status: 'completed' }])
    await asked(page, moved.slice(0, 1), 'the first request, past the workspace that is there already')
    same([await popovers(page), await footer(page)], [0, 'Moving…'], 'open menus and the message')
    await endSleep(page)
    await asked(page, moved.slice(0, 2), 'the requests after the first one failed')
    await refuse(page, 'workspace.setStatus', null)
    await endSleep(page)
    await asked(page, moved, 'the requests after the second one')
    same(await treeReads(page), reads, 'the reads of the tree before the end')
    await refuse(page, 'workspace.setStatus', 'timed out')
    await endSleep(page)
    await footerIs(page, 'Could not move “cli-tools”: selector_not_found; “feature/oauth-pkce”: timed out')
    same((await footer(page)).startsWith('error: '), true, 'the message is an error')
    await readAgain(page, reads)
    await asked(page, moved, 'the requests after the end, none repeated')
    same(await chosen(page), ['demo:cli-tools', GATEWAY, DOCS, AUTH].sort(), 'the selected rows after the end')
  }],

  ['the last status picked for several workspaces wins over a move still running', { width: 800, replies: { 'workspace.menuState': Object.fromEntries([GATEWAY, DOCS, AUTH].map((id) => [id, { ...UNSET, status: { board: BOARD, current: 'todo' } }])) } }, async (page) => {
    const all = [GATEWAY, DOCS, AUTH]
    const choose = async (name) => {
      await openMenu(page, AUTH)
      await pick(page, 'Move Statuses To')
      await page.locator('.submenu').getByRole('menuitemradio', { name, exact: true }).click()
    }
    const moves = (status) => all.map((workspaceId) => ['workspace.setStatus', { workspaceId, status }])
    for (const key of all) await clickWith(page, 'Meta', key)
    await holdSleeps(page, 'workspace.setStatus')
    await choose('Done')
    await endSleep(page)
    await asked(page, moves('completed').slice(0, 2), 'the requests after the first answer')
    await page.evaluate(({ id, state }) => (window.panelTest.replies['workspace.menuState'][id] = state), { id: GATEWAY, state: { ...UNSET, status: { board: BOARD, current: 'completed' } } })
    await choose('Todo')
    await asked(page, moves('completed').slice(0, 2), 'the requests while the first choice is on its way')
    same(await footer(page), 'Moving…', 'the message of the choice that waits')
    await endSleep(page)
    await endSleep(page)
    for (const _ of all) await endSleep(page)
    await asked(page, [...moves('completed'), ...moves('todo')], 'the requests of both choices')
    await footerIs(page, '')
  }],

  ['the menu of several workspaces when their state is late or refused', { replies: { 'tabs.load': { [DOCS]: [FILE] } } }, async (page) => {
    await clickWith(page, 'Meta', ROUTER)
    await clickWith(page, 'Meta', DOCS)
    await holdState(page)
    await openMenu(page, DOCS)
    await page.keyboard.press('Escape')
    await answerState(page)
    same([await popovers(page), await chosen(page)], [0, [DOCS, ROUTER]], 'open menus and the selected rows after Escape before the menu')
    await openMenu(page, DOCS)
    await page.clock.runFor(150)
    same(await items(page), ['Sleep 0 Workspaces', '-', 'Delete 0 Workspaces'], 'the items without the state')
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowDown')
    same([await popovers(page), await chosen(page)], [1, [DOCS, ROUTER]], 'open menus and the selected rows after keys in a menu with nothing to pick')
    await page.clock.resume()
    await asked(page, [], 'the requests')
  }],

  // `null`: a link to a parent that is gone.
  ['remove several workspaces from their parents', { replies: { 'workspace.menuState': { [AUTH]: { parents: { current: DOCS, allowed: PARENTS } }, [BILLING]: { parents: { current: null, allowed: PARENTS } }, [GATEWAY]: { parents: { allowed: PARENTS } } } } }, async (page) => {
    await holdSleeps(page, 'workspace.setParent')
    await openSeveral(page, AUTH, BILLING, GATEWAY)
    await endReloads(page)
    const reads = await treeReads(page)
    await pick(page, 'Remove from Parent')
    const requests = [AUTH, BILLING].map((workspaceId) => ['workspace.setParent', { workspaceId, parentId: null }])
    await asked(page, requests.slice(0, 1), 'the first request')
    same([await popovers(page), await footer(page)], [0, 'Removing from the parent…'], 'open menus and the message')
    await endSleep(page)
    await asked(page, requests, 'the requests')
    await endSleep(page)
    await readAgain(page, reads)
    same(await footer(page), '', 'the message after the end')
    await refuse(page, 'workspace.setParent', 'selector_not_found')
    await openMenu(page, AUTH)
    await pick(page, 'Remove from Parent')
    await endSleep(page)
    await endSleep(page)
    await footerIs(page, 'Could not remove from the parent “feature/oauth-pkce”: selector_not_found; “fix/invoice-tax”: selector_not_found')
    await asked(page, [...requests, ...requests], 'the requests after a failure of the first')
    await page.keyboard.press('Escape')
    await openSeveral(page, GATEWAY, DOCS)
    same((await items(page)).includes('Remove from Parent'), false, 'the item without a parent')
  }],

  ['several workspaces move to one new window together', { replies: { 'workspace.menuState': { [AUTH]: { ...UNSET, descendants: [], windows: ALONE, parents: { current: DOCS, allowed: PARENTS } }, [DOCS]: { ...UNSET, windows: { owner: 'win-1', canOpenNew: false, destinations: [MAIN_WINDOW] } }, [GATEWAY]: { ...UNSET, windows: { ...ALONE, canOpenNew: false } } } } }, async (page) => {
    await openSeveral(page, AUTH, DOCS, GATEWAY)
    same(await items(page), ['Sleep 2 Workspaces', '-', 'Move Statuses To', '-', 'Open 2 Workspaces in New Window', '-', 'Remove from Parent', '-', 'Delete 1 Workspace'], 'the items, without the workspace Orca gives no window')
    await endReloads(page)
    let reads = await treeReads(page)
    await watchLimit(page, 'workspaces.openInNewWindow')
    await pick(page, 'Open 2 Workspaces in New Window')
    const request = ['workspaces.openInNewWindow', { workspaceIds: [DOCS, AUTH] }]
    await asked(page, [request], 'the request')
    same([await popovers(page), await footer(page), await limit(page)], [0, '', 120_000], 'open menus, the message and the time limit')
    await readAgain(page, reads)
    await refuse(page, 'workspaces.openInNewWindow', 'One of the workspaces is already moving between windows')
    await openMenu(page, AUTH)
    reads = await treeReads(page)
    await pick(page, 'Open 2 Workspaces in New Window')
    await footerIs(page, 'One of the workspaces is already moving between windows')
    same((await footer(page)).startsWith('error: '), true, 'the message is an error')
    await readAgain(page, reads)
    await asked(page, [request, request], 'the requests, none repeated by itself')
  }],

  ['several workspaces in the same window are shown there or moved to the main one', { replies: { 'tree.load': REMOTE_AND_LOCAL, 'tree.status': REMOTE_AND_LOCAL, 'workspaces.moveToMainWindow': { failed: [] }, 'workspace.menuState': Object.fromEntries(['demo:near', 'demo:shut', 'demo:far'].map((id) => [id, { windows: { owner: 'win-1', canOpenNew: true, destinations: [MAIN_WINDOW] } }])) } }, async (page) => {
    await openSeveral(page, 'demo:near', 'demo:shut')
    same(await windowItems(page), ['Show Window', 'Move to Main Window'], 'the items')
    await pick(page, 'Show Window')
    const focus = ['window.focus', { windowKey: 'win-1' }]
    await asked(page, [focus], 'the request to show the window')
    await watchLimit(page, 'workspaces.moveToMainWindow')
    await openMenu(page, 'demo:near')
    await endReloads(page)
    const reads = await treeReads(page)
    await pick(page, 'Move to Main Window')
    const move = ['workspaces.moveToMainWindow', { targets: [{ workspaceId: 'demo:near', name: 'near' }, { workspaceId: 'demo:shut', name: 'shut' }] }]
    await asked(page, [focus, move], 'the request to move them')
    same([await footer(page), await limit(page)], ['', 120_000], 'the message and the time limit')
    await readAgain(page, reads)
    await page.evaluate(() => (window.panelTest.replies['workspaces.moveToMainWindow'] = { failed: [{ name: 'shut', reason: 'The workspace is already moving between windows' }] }))
    await openMenu(page, 'demo:near')
    await pick(page, 'Move to Main Window')
    await footerIs(page, 'Could not move to the main window “shut”: The workspace is already moving between windows')
    await openSeveral(page, 'demo:far')
    same(await windowItems(page), ['Open 2 Workspaces in New Window'], 'the items with a workspace on another host')
    await page.keyboard.press('Escape')
    await clickWith(page, 'Meta', 'demo:far')
    for (const [near, shut] of [['win-1', 'win-2'], ['main', 'main']]) {
      await page.evaluate((owners) => {
        const states = window.panelTest.replies['workspace.menuState']
        for (const [id, owner] of Object.entries(owners)) states[id] = { windows: { ...states[id].windows, owner } }
      }, { 'demo:near': near, 'demo:shut': shut })
      await openMenu(page, 'demo:near')
      same(await windowItems(page), ['Open 2 Workspaces in New Window'], `the items with workspaces in ${near} and ${shut}`)
      await page.keyboard.press('Escape')
    }
  }],

  // `demo:shut` stands for a child in its parent's window, without a claim of its own.
  ['several workspaces get no new window that would only replace the one they have', { replies: { 'tree.load': REMOTE_AND_LOCAL, 'tree.status': REMOTE_AND_LOCAL, 'workspace.menuState': { 'demo:near': { ...UNSET, windows: { owner: 'win-1', canOpenNew: false, destinations: [MAIN_WINDOW] } }, 'demo:shut': { ...UNSET, windows: { owner: 'win-1', canOpenNew: true, destinations: [MAIN_WINDOW] } }, 'demo:far': UNSET } } }, async (page) => {
    await openSeveral(page, 'demo:near', 'demo:far')
    same((await items(page)).includes('Move Statuses To'), true, 'the state came')
    same(await windowItems(page), [], 'the window items of one alone in its window')
    await page.keyboard.press('Escape')
    await openSeveral(page, 'demo:shut')
    same((await items(page)).includes('Move Statuses To'), true, 'the state came again')
    same(await windowItems(page), [], 'the window items of all that its window holds')
  }],

  ['several workspaces get no window item when Orca did not tell the window of one', { replies: { 'tree.load': REMOTE_AND_LOCAL, 'tree.status': REMOTE_AND_LOCAL, 'workspace.menuState': { 'demo:near': { ...UNSET, windows: { owner: 'win-1', canOpenNew: true, destinations: [MAIN_WINDOW] } }, 'demo:shut': UNSET } } }, async (page) => {
    await openSeveral(page, 'demo:near', 'demo:shut')
    same((await items(page)).slice(0, 4), ['Sleep 0 Workspaces', '-', 'Move Statuses To', '-'], 'the other items')
    same(await windowItems(page), [], 'the window items')
  }],

  ['a question before several workspaces are deleted, without the main checkouts', SELECTED_KIN, async (page) => {
    await openSeveral(page, AUTH, BILLING, DOCS)
    same(await page.locator('.popover .menu-item.destructive').allTextContents(), ['Delete 2 Workspaces'], 'the red items')
    same((await items(page)).at(-1), 'Delete 2 Workspaces', 'the last item')
    await pick(page, 'Delete 2 Workspaces')
    const [title, , staying, ...buttons] = await question(page)
    same([title, ...buttons], ['Delete 2 Workspaces?', 'Cancel', 'Delete'], 'the title and the buttons')
    same(await lists(page), [['Will be deleted (2)', ['fix/invoice-tax', 'feature/oauth-pkce']], ['Will stay (2)', ['drafts', 'web-platform']]], 'the workspaces named in the question')
    same(staying, 'They are under workspaces to delete. Only selected ones are deleted, and never main checkouts.', 'why some stay')
    same(await focused(page), 'Cancel', 'the focus')
    await page.keyboard.press('Enter')
    same([await popovers(page), await chosen(page)], [0, [AUTH, BILLING, DOCS].sort()], 'questions and the selected rows after Cancel')
    await clickWith(page, 'Meta', AUTH)
    await clickWith(page, 'Meta', BILLING)
    await openSeveral(page, GATEWAY)
    same(await page.getByRole('menuitem', { name: 'Delete 0 Workspaces' }).isDisabled(), true, 'the item for main checkouts alone is off')
    await asked(page, [], 'the requests')
  }],

  ['several workspaces cannot be deleted when Orca did not tell what is under one', { replies: { 'workspace.menuState': { ...KIN, [AUTH]: {} } } }, async (page) => {
    await openSeveral(page, AUTH, BILLING)
    same(await page.locator('.popover .menu-item.destructive').allTextContents(), [], 'the red items')
  }],

  ['delete several workspaces, children first; they leave the selection', SELECTED_KIN, async (page) => {
    await answerSteps(page, [DELETED, DELETED])
    await openSeveral(page, AUTH, BILLING, DOCS)
    await pick(page, 'Delete 2 Workspaces')
    await endReloads(page)
    await page.evaluate((gone) => {
      const { replies } = window.panelTest
      const without = (nodes) => nodes.filter((node) => !gone.includes(node.key)).map((node) => ({ ...node, children: without(node.children) }))
      replies['tree.load'] = { nodes: without(replies['tree.load'].nodes) }
    }, [AUTH, BILLING])
    await press(page, 'Delete')
    await row(page, AUTH).waitFor({ state: 'detached' })
    await asked(page, KIN_STEPS, 'the requests')
    same([await footer(page), await popovers(page), await chosen(page)], ['', 0, [DOCS]], 'the message, the questions and the selected rows')
  }],

  ['a refusal stops the deletion of several workspaces and is told', SELECTED_KIN, async (page) => {
    await answerSteps(page, [REFUSED])
    await openSeveral(page, AUTH, BILLING)
    await pick(page, 'Delete 2 Workspaces')
    await endReloads(page)
    const reads = await treeReads(page)
    await press(page, 'Delete')
    await footerIs(page, 'Deleted: none. Remaining: “feature/oauth-pkce”, “fix/invoice-tax”. Could not delete “feature/oauth-pkce”: The worktree is locked')
    await readAgain(page, reads)
    await asked(page, KIN_STEPS.slice(0, 1), 'the requests')
  }],

  ['a timeout in the deletion of several workspaces is told with what was deleted and what may remain', SELECTED_KIN, async (page) => {
    await answerSteps(page, [DELETED, { state: 'unknown', reason: 'timed out after 110 s' }])
    await openSeveral(page, AUTH, BILLING)
    await pick(page, 'Delete 2 Workspaces')
    await endReloads(page)
    const reads = await treeReads(page)
    await press(page, 'Delete')
    await footerIs(page, 'Deleted: “feature/oauth-pkce”. May remain: “fix/invoice-tax”. Orca did not finish “fix/invoice-tax”: timed out after 110 s')
    await readAgain(page, reads)
    await asked(page, KIN_STEPS, 'the requests, none repeated')
  }],

  ['one of several workspaces refused over changed files is forced only after a question of its own', SELECTED_KIN, async (page) => {
    await answerSteps(page, [{ state: 'refused', reason: 'It has changed files. Use Force Delete to delete it anyway.\nM a.ts' }, DELETED])
    await openSeveral(page, AUTH, BILLING)
    await pick(page, 'Delete 2 Workspaces')
    await press(page, 'Delete')
    await page.locator('.confirm-failure').waitFor()
    same((await question(page))[1].split('\n').slice(0, 2), ['Deleted: none. Remaining: “feature/oauth-pkce”, “fix/invoice-tax”.', 'Force Delete deletes only “feature/oauth-pkce”.'], 'the question')
    await asked(page, KIN_STEPS.slice(0, 1), 'the requests without consent')
    await press(page, 'Force Delete')
    await asked(page, [KIN_STEPS[0], ['workspace.deleteStep', { workspaceId: AUTH, force: true }]], 'the requests with it')
  }],

  ['no empty menu opens for several workspaces', { replies: { 'tree.load': FAR_TREE, 'tree.status': FAR_TREE, 'workspace.menuState': {} } }, async (page) => {
    for (const { key } of FAR_TREE.nodes) await clickWith(page, 'Meta', key)
    await openMenu(page, 'demo:far')
    await footerIs(page, 'Could not read the statuses from Orca')
    same((await footer(page)).startsWith('error: '), true, 'the message is an error')
    same([await popovers(page), await page.locator('.menu-target').count()], [0, 0], 'open menus and rows of a menu')
    same(await chosen(page), ['demo:away', 'demo:far'], 'the selected rows')
  }],

  // ------------------------------------------------------------ agents
  ['launch an agent', { storage: { ...AGENTS, 'last:claude': { model: 'opus', effort: 'high' } } }, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'New tab')
    same(await page.locator('.launch-main .launch-label').allTextContents(), ['Claude', 'Codex'], 'the agents')
    same(await focused(page), 'Search agents', 'the focus')
    await page.locator('.launch-row[data-agent="claude"] .launch-main').click()
    same(await popovers(page), 0, 'open menus')
    await asked(page, [['agent.launch', { workspaceId: AUTH, agent: 'claude', prompt: '', model: 'opus', effort: 'high' }]], 'the request, with the last choice')
  }],

  ['the agent submenu', { storage: AGENTS, replies: MODELS }, async (page) => {
    await openMenu(page, ROUTER)
    await pick(page, 'New tab')
    const agent = page.locator('.launch-row[data-agent="claude"]')
    await agent.locator('.launch-segment').click()
    await page.locator('.setup .seg').first().waitFor()
    same(await page.locator('.setup .cmd-item').evaluateAll((all) => all.map((el) => [el.textContent, el.getAttribute('aria-selected')])), [['Opus', 'true'], ['Haiku', 'false']], 'the models')
    same(await page.locator('.setup .seg').evaluateAll((all) => all.map((el) => [el.textContent, el.getAttribute('aria-checked')])), [['Low', 'true'], ['High', 'false']], 'the levels')
    same(await page.locator('.launch-row.open').count(), 1, 'the marked agents')
    same(await focused(page), 'Search models', 'the focus')
    // The panel is narrow, so the submenu covers its menu and has a way back.
    await page.getByRole('button', { name: 'Back to agents' }).click()
    same([await popovers(page), await page.locator('.launch-row.open').count()], [1, 0], 'the menu alone after Back')
    await agent.locator('.launch-segment').click()
    await page.locator('.setup .cmd-item', { hasText: 'Haiku' }).click()
    await page.getByRole('textbox', { name: 'Prompt' }).fill('Fix it')
    await press(page, 'Launch terminal')
    same(await popovers(page), 0, 'open menus after the launch')
    await asked(page, [['agent.launch', { workspaceId: ROUTER, agent: 'claude', prompt: 'Fix it', surface: 'terminal', model: 'haiku' }]], 'the request')
    same(await page.evaluate(() => window.panelTest.storage['last:claude']), { model: 'haiku' }, 'the remembered choice')
  }],

  // Wide enough for the submenu to open beside its menu.
  ['the agent submenu opens by hover', { width: 1200, storage: AGENTS, replies: MODELS }, async (page) => {
    await openMenu(page, ROUTER)
    await pick(page, 'New tab')
    await page.locator('.launch-row[data-agent="claude"] .launch-segment').hover()
    await page.locator('.setup').waitFor()
    same(await page.getByRole('button', { name: 'Back to agents' }).count(), 0, 'ways back in a submenu beside the menu')
    await page.locator('.launch-row[data-agent="codex"] .launch-main').hover()
    same([await popovers(page), await page.locator('.launch-row.open').count()], [1, 0], 'the menu alone over another agent')
  }],

  // ------------------------------------------------------------ deleting
  ['a question before a worktree is deleted', {}, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    const text = 'Removes a Git worktree from git and disk (branch kept), or removes a folder workspace from Orca, and stops its sessions.'
    same(await question(page), ['Delete “feature/oauth-pkce”?', text, 'Cancel', 'Delete'], 'the question')
    same(await focused(page), 'Cancel', 'the focus')
    await asked(page, [], 'the requests before the answer')
    await page.keyboard.press('Enter')
    same(await popovers(page), 0, 'questions after Cancel')
    await asked(page, [], 'the requests after Cancel')
  }],

  ['delete a worktree', {}, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    await press(page, 'Delete')
    await asked(page, [['workspace.delete', { workspaceId: AUTH, force: false }]], 'the request')
    same(await footer(page), '', 'the message after the deletion')
  }],

  ['a refused deletion is shown', {}, async (page) => {
    await refuse(page, 'workspace.delete', 'The worktree is locked')
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    await press(page, 'Delete')
    await footerIs(page, 'The worktree is locked')
    same([await footer(page), await popovers(page)], ['error: The worktree is locked', 0], 'the message, and no question')
    await refuse(page, 'workspace.delete', 'worker: It has changed files. Use Force Delete to delete it anyway. M a.ts')
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    await press(page, 'Delete')
    await page.locator('.confirm-failure').waitFor()
    same(await question(page), ['Failed to delete workspace “feature/oauth-pkce”', 'It has changed files. Use Force Delete to delete it anyway. M a.ts', 'Cancel', 'Force Delete'], 'the question about changed files')
    same(await footer(page), '', 'the message beside the question')
    await refuse(page, 'workspace.delete', null)
    await press(page, 'Force Delete')
    const request = (force) => ['workspace.delete', { workspaceId: AUTH, force }]
    await asked(page, [request(false), request(false), request(true)], 'the requests')
  }],

  ['a deletion refused over changed files does not replace a form with typed text', {}, async (page) => {
    await refuse(page, 'workspace.delete', 'worker: It has changed files. Use Force Delete to delete it anyway.\nM a.ts\n?? b.ts\n?? c.ts')
    await hold(page, 'workspace.delete')
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    await press(page, 'Delete')
    // Without the files: the message has no height limit, a long list would cover the tree.
    await answerBesideForm(page, 'Could not delete “feature/oauth-pkce”. It has changed files. Use Force Delete to delete it anyway.')
    await asked(page, [['workspace.delete', { workspaceId: AUTH, force: false }]], 'the request, not repeated by itself')
  }],

  ['a failed read of the tree does not replace a refused deletion', {}, async (page) => {
    await refuse(page, 'workspace.delete', 'The worktree is locked')
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    await press(page, 'Delete')
    await footerIs(page, 'The worktree is locked')
    await refuse(page, 'tree.load', 'Orca is away')
    await rereadTree(page)
    same(await footer(page), 'error: The worktree is locked', 'the message after a failed read')
    // The same failed read is shown once the person has dismissed the message, so the read above did fail.
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await rereadTree(page)
    same(await footer(page), 'error: Orca is away', 'the message after the next failed read')
  }],

  ['a failed read of the agents does not replace a refused deletion', {}, async (page) => {
    await refuse(page, 'workspace.delete', 'The worktree is locked')
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    await press(page, 'Delete')
    await footerIs(page, 'The worktree is locked')
    await refuse(page, 'agents.installed', 'No agents')
    await rereadAgents(page)
    same(await footer(page), 'error: The worktree is locked', 'the message after a failed read')
    await page.getByRole('button', { name: 'Dismiss' }).click()
    same(await footer(page), '', 'the message after Dismiss')
    await rereadAgents(page)
    same(await footer(page), 'error: No agents', 'the message after the next failed read')
  }],

  ['the question of Delete says when the descendants are not known', {}, async (page) => {
    await refuse(page, 'workspace.menuState', 'Orca is away')
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    const text = (await question(page))[1]
    same(text.endsWith('stops its sessions. Orca did not tell in time whether other workspaces are under it: any that are will stay.'), true, `the text: ${text}`)
  }],

  ['a question before a worktree is deleted with its descendants', FAMILY, async (page) => {
    await openMenu(page, AUTH)
    same(await page.locator('.popover .menu-item.destructive').allTextContents(), ['Delete with Descendants…'], 'the red items')
    await pick(page, 'Delete with Descendants…')
    same((await question(page))[0], 'Delete “feature/oauth-pkce”?', 'the title')
    same(await lists(page), [['Will be deleted (3)', ['feature/oauth-pkce', 'drafts', 'spike']], ['Will stay (2)',['web-platform', 'far away']]], 'the workspaces named in the question')
    same(await focused(page), 'Cancel', 'the focus')
    await page.keyboard.press('Enter')
    same(await popovers(page), 0, 'questions after Cancel')
    await openMenu(page, BILLING)
    await pick(page, 'Delete')
    same((await question(page))[0], 'Delete “fix/invoice-tax”?', 'the question of a workspace without descendants')
    same(await lists(page), [], 'the lists in that question')
    await asked(page, [], 'the requests after both')
  }],

  ['the question names the descendants whose own Git checkouts go from disk', { replies: { 'workspace.menuState': { [AUTH]: { deletion: { ...PLAN, goes: PLAN.goes.map((target) => (target.workspaceId === FOLDER ? { ...target, hasCheckouts: true } : target)) } } } } }, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    same((await question(page))[2], 'Orca also deletes the Git checkouts of these from disk, files Git ignores included: “drafts”.', 'the text under the list')
  }],

  ['the buttons of a long question stay in a low panel, and its lists scroll', { height: 330, replies: { 'workspace.menuState': { [AUTH]: { deletion: LONG_PLAN } } } }, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await frames(page, 2)
    const { popover, overflow, actions, heights } = await page.locator('.popover').evaluate((el) => ({
      popover: el.getBoundingClientRect().bottom,
      overflow: el.scrollHeight - el.clientHeight,
      actions: el.querySelector('.confirm-actions').getBoundingClientRect().bottom,
      heights: [...el.querySelectorAll('ul')].map((list) => [list.clientHeight >= 16, list.scrollHeight > list.clientHeight])
    }))
    same([popover <= 352, actions < popover], [true, true], `the bottom of the question (${popover}) and of its buttons (${actions})`)
    same(overflow, 0, 'how far the question itself scrolls')
    same(heights, [[true, true], [true, true]], 'each list shows a line and scrolls')
  }],

  ['delete a worktree with its descendants', FAMILY, async (page) => {
    await answerSteps(page, [DELETED, DELETED, DELETED])
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await endReloads(page)
    const reads = await treeReads(page)
    await press(page, 'Delete')
    await readAgain(page, reads)
    await asked(page, [FIRST_STEP, ['workspace.deleteStep', { workspaceId: FOLDER }], ['workspace.deleteStep', { workspaceId: AUTH }]], 'the requests')
    same([await footer(page), await popovers(page)], ['', 0], 'the message, and no question')
  }],

  ['the question about descendants comes back when they have changed', FAMILY, async (page) => {
    const deletion = { goes: [{ workspaceId: 'demo:new', name: 'new one' }, ...PLAN.goes], stays: [] }
    await answerSteps(page, [{ state: 'changed', deletion }, REFUSED])
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await endReloads(page)
    const reads = await treeReads(page)
    await press(page, 'Delete')
    await page.getByText('The descendants have changed, so nothing was deleted.').waitFor()
    same(await lists(page), [['Will be deleted (4)', ['feature/oauth-pkce', 'drafts', 'spike', 'new one']]], 'the workspaces named in the new question')
    same([await footer(page), await focused(page)], ['', 'Cancel'], 'the message and the focus')
    await readAgain(page, reads)
    await asked(page, [FIRST_STEP], 'the requests before the second answer')
    await press(page, 'Delete')
    await asked(page, [FIRST_STEP, ['workspace.deleteStep', { workspaceId: 'demo:new', confirmed: deletion }]], 'the requests')
  }],

  ['a refusal stops a deletion with descendants and is told with what was deleted and what remains', FAMILY, async (page) => {
    await answerSteps(page, [DELETED, REFUSED])
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await endReloads(page)
    const reads = await treeReads(page)
    await press(page, 'Delete')
    await footerIs(page, 'Deleted: “spike”. Remaining: “drafts”, “feature/oauth-pkce”. Could not delete “drafts”: The worktree is locked')
    same([(await footer(page)).startsWith('error: '), await popovers(page)], [true, 0], 'an error, and no question')
    await readAgain(page, reads)
    await asked(page, [FIRST_STEP, ['workspace.deleteStep', { workspaceId: FOLDER }]], 'the requests')
  }],

  ['a timeout stops a deletion with descendants, is told and nothing is repeated', FAMILY, async (page) => {
    await answerSteps(page, [DELETED, { state: 'unknown', reason: 'Could not delete workspace: timed out after 110 s' }])
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await endReloads(page)
    const reads = await treeReads(page)
    await press(page, 'Delete')
    await footerIs(page, 'Deleted: “spike”. May remain: “drafts”. Remaining: “feature/oauth-pkce”. Orca did not finish “drafts”: Could not delete workspace: timed out after 110 s')
    same([(await footer(page)).startsWith('error: '), await popovers(page)], [true, 0], 'an error, and no question')
    await readAgain(page, reads)
    await asked(page, [FIRST_STEP, ['workspace.deleteStep', { workspaceId: FOLDER }]], 'the requests')
  }],

  ['a request of a deletion with descendants that fails itself may still have deleted', FAMILY, async (page) => {
    await refuse(page, 'workspace.deleteStep', 'The request timed out')
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await press(page, 'Delete')
    await footerIs(page, 'Deleted: none. May remain: “spike”. Remaining: “drafts”, “feature/oauth-pkce”. Orca did not finish “spike”: The request timed out')
    await asked(page, [FIRST_STEP], 'the requests')
  }],

  ['Force Delete covers only the descendant refused over changed files', FAMILY, async (page) => {
    const dirty = { state: 'refused', reason: 'It has changed files. Use Force Delete to delete it anyway.\nM a.ts' }
    await answerSteps(page, [DELETED, dirty, dirty, DELETED])
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await endReloads(page)
    let reads = await treeReads(page)
    await press(page, 'Delete')
    const told = 'Deleted: “spike”. Remaining: “drafts”, “feature/oauth-pkce”.\nForce Delete deletes only “drafts”.\n\nIt has changed files. Use Force Delete to delete it anyway.\nM a.ts'
    await page.locator('.confirm-failure').waitFor()
    await readAgain(page, reads)
    await frames(page, 2)
    same(await question(page), ['Failed to delete workspace “drafts”', told, 'Cancel', 'Force Delete'], 'the question about changed files, after the tree was read again')
    same([await footer(page), await focused(page)], ['', 'Cancel'], 'the message beside the question and the focus')
    const unforced = [FIRST_STEP, ['workspace.deleteStep', { workspaceId: FOLDER }]]
    const forced = ['workspace.deleteStep', { workspaceId: FOLDER, force: true }]
    await asked(page, unforced, 'the requests without consent')
    await press(page, 'Force Delete')
    await asked(page, [...unforced, forced], 'the requests after the first consent')
    await page.locator('.confirm-failure').waitFor()
    same((await question(page))[1], told, 'the question after a second refusal')
    reads = await treeReads(page)
    await press(page, 'Force Delete')
    await readAgain(page, reads)
    await asked(page, [...unforced, forced, forced], 'the requests: the parent is not deleted')
    same([await footer(page), await popovers(page)], ['', 0], 'the message, and no question')
  }],

  ['changed descendants do not replace a form with typed text', FAMILY_AND_FORM, async (page) => {
    await answerSteps(page, [{ state: 'changed', deletion: { goes: [AUTH_TARGET], stays: PLAN.stays } }])
    await hold(page, 'workspace.deleteStep')
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await press(page, 'Delete')
    await answerBesideForm(page, '“feature/oauth-pkce” was not deleted. Its descendants have changed.')
    await asked(page, [FIRST_STEP], 'the request, not repeated by itself')
  }],

  ['a descendant refused over changed files does not replace a form with typed text', FAMILY_AND_FORM, async (page) => {
    await answerSteps(page, [{ state: 'refused', reason: 'It has changed files. Use Force Delete to delete it anyway.\nM a.ts\n?? b.ts' }])
    await hold(page, 'workspace.deleteStep')
    await openMenu(page, AUTH)
    await pick(page, 'Delete with Descendants…')
    await press(page, 'Delete')
    await answerBesideForm(page, 'Deleted: none. Remaining: “spike”, “drafts”, “feature/oauth-pkce”. Could not delete “spike”: It has changed files. Use Force Delete to delete it anyway.')
    await asked(page, [FIRST_STEP], 'the request, not repeated by itself')
  }],

  ['a question before a project is removed', {}, async (page) => {
    const text = 'Orca forgets the project. Its files and worktrees stay on disk. Its running terminals are stopped.'
    await openMenu(page, GATEWAY)
    same(await page.locator('.popover .menu-item.destructive').allTextContents(), ['Remove Project from Orca'], 'the red items')
    await pick(page, 'Remove Project from Orca')
    same(await question(page), ['Remove “api-gateway” from Orca?', text, 'Cancel', 'Remove Project'], 'the question')
    same(await focused(page), 'Cancel', 'the focus')
    await page.keyboard.press('Enter')
    same(await popovers(page), 0, 'questions after Cancel')
    await openMenu(page, 'demo:web-platform')
    await pick(page, 'Remove Project from Orca')
    same((await question(page))[0], 'Remove “web-platform” from Orca?', 'the question about a project with worktrees')
    await page.keyboard.press('Escape')
    same(await popovers(page), 0, 'questions after Escape')
    await asked(page, [], 'the requests after both')
  }],

  ['remove a project', { storage: { 'favorites:v1': [GATEWAY], 'groups:v1': [TEAM], 'hidden:v1': [MOBILE], 'manualOrder:v1': { folder: [], flat: [GATEWAY, DOCS] } } }, async (page) => {
    await page.evaluate((key) => {
      const { panelTest, orca } = window
      const { request } = orca.plugin
      const without = (nodes) => nodes.filter((node) => node.key !== key).map((node) => ({ ...node, children: without(node.children) }))
      orca.plugin.request = (name, input, options) => {
        // Not `tree.status`: that is the read by the panel's timer.
        if (name === 'project.remove') panelTest.replies['tree.load'] = { nodes: without(panelTest.replies['tree.load'].nodes) }
        return request(name, input, options)
      }
    }, GATEWAY)
    await openMenu(page, `fav:${GATEWAY}`)
    await pick(page, 'Remove Project from Orca')
    await endReloads(page)
    await press(page, 'Remove Project')
    await row(page, `fav:${GATEWAY}`).waitFor({ state: 'detached' })
    await asked(page, [['project.remove', { workspaceId: GATEWAY }]], 'the request')
    same(await footer(page), '', 'the message after the removal')
    same(await saved(page), [], 'the changed settings')
  }],

  ['a failed removal of a project is shown and the tree is read again', {}, async (page) => {
    const reason = 'Could not remove the project: repo_not_found'
    await refuse(page, 'project.remove', reason)
    await openMenu(page, GATEWAY)
    await pick(page, 'Remove Project from Orca')
    await endReloads(page)
    const reads = await treeReads(page)
    await press(page, 'Remove Project')
    await footerIs(page, reason)
    await readAgain(page, reads)
    await refuse(page, 'tree.load', 'Orca is away')
    await rereadTree(page)
    same(await footer(page), `error: ${reason}`, 'the message after a failed read')
    await asked(page, [['project.remove', { workspaceId: GATEWAY }]], 'the requests')
  }],

  // ------------------------------------------------------------ opening and closing
  ['Escape closes a menu', { storage: AGENTS, replies: MODELS }, async (page) => {
    await openMenu(page, GATEWAY)
    same([await popovers(page), await focused(page)], [1, 'New tab'], 'the open menu and the focus')
    await page.keyboard.press('Escape')
    same([await popovers(page), await focused(page), await page.locator('.menu-target').count()], [0, 'Projects', 0], 'open menus, the focus and marked rows after Escape')
    await openMenu(page, GATEWAY)
    await pick(page, 'New tab')
    await page.locator('.launch-row[data-agent="codex"] .launch-segment').click()
    await page.locator('.setup').waitFor()
    await page.keyboard.press('Escape')
    same([await popovers(page), await focused(page)], [1, 'Codex'], 'the menu and the focus after Escape in the agent submenu')
    await page.keyboard.press('Escape')
    same([await popovers(page), await focused(page)], [0, 'Projects'], 'open menus and the focus after the second Escape')
  }],

  ['a press outside closes a menu', { storage: { 'favorites:v1': [MOBILE] } }, async (page) => {
    await openMenu(page, GATEWAY)
    same(await popovers(page), 1, 'the open menu')
    await page.locator('.projects-section .header-title').hover()
    await page.mouse.down()
    same([await popovers(page), await page.locator('.menu-target').count()], [0, 0], 'open menus and marked rows after the press')
    await page.mouse.up()
    await timers(page)
    const keys = await rowKeys(page, 'projects')
    await page.keyboard.press('ArrowDown')
    const selected = await page.locator('.row.selected').evaluateAll((rows) => rows.map((el) => el.dataset.key))
    same(selected, [keys[keys.indexOf(GATEWAY) + 1]], 'the selected row after a press on the title and Down')
    same(await focused(page), 'Projects', 'the focus after a press on the title')
    await openMenu(page, GATEWAY)
    await page.getByRole('searchbox', { name: 'Filter projects' }).click()
    await timers(page)
    same([await popovers(page), await focused(page)], [0, 'Filter projects'], 'open menus and the focus after a press on the filter')
    for (const [key, focus] of [['demo:web-platform', 'Projects'], [`fav:${MOBILE}`, 'nothing']]) {
      await openMenu(page, GATEWAY)
      const { left, top } = await rowRect(page, key)
      await page.mouse.move(left + 40, top + 5)
      await page.mouse.down()
      await timers(page)
      same([await popovers(page), await focused(page)], [0, focus], `open menus and the focus after a press on the row ${key}`)
      await page.mouse.up()
    }
  }],

  ['a press on the message closes a menu and can select its text', {}, async (page) => {
    await refuse(page, 'workspace.delete', 'The worktree is locked')
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    await press(page, 'Delete')
    await footerIs(page, 'The worktree is locked')
    const { x, y } = await page.locator('.footer-text').boundingBox()
    await openMenu(page, GATEWAY)
    await page.mouse.move(x + 2, y + 8)
    await page.mouse.down()
    await timers(page)
    same(await popovers(page), 0, 'open menus after the press')
    await page.mouse.move(x + 120, y + 8, { steps: 5 })
    await page.mouse.up()
    await timers(page)
    same(await page.evaluate(() => String(getSelection()).startsWith('The worktree')), true, 'the text is selected by the drag')
    // The selection left from the drag does not keep the focus from the tree.
    await openMenu(page, GATEWAY)
    await page.locator('.projects-section .header-title').click()
    await timers(page)
    same(await focused(page), 'Projects', 'the focus after a press on the title')
    await openMenu(page, GATEWAY)
    await page.mouse.click(x + 2, y + 8)
    await timers(page)
    same(await focused(page), 'Projects', 'the focus after a click on the message')
  }],

  ['the pointer and an open menu light a workspace with all its tabs', TABS, async (page) => {
    const group = [ROUTER, ...TABS.replies['tabs.load'][ROUTER].map(tabKey)]
    const lit = () => page.locator('.row.lit').evaluateAll((rows) => rows.map((el) => el.dataset.key))
    await row(page, tabKey(TERMINAL)).hover()
    same(await lit(), group, 'the rows lit from a tab')
    await row(page, DOCS).hover()
    same(await lit(), [DOCS], 'the rows lit from a row without tabs')
    await openMenu(page, ROUTER)
    await page.mouse.move(5, 5)
    await frames(page, 2)
    same(await lit(), group, 'the rows lit by the menu')
    await page.keyboard.press('Escape')
    await frames(page, 2)
    same(await lit(), [], 'the rows lit after the menu')
  }],

  ['Shift+F10 opens the menu of the selected row', {}, async (page) => {
    await page.locator('.projects-section .tree').focus()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Shift+F10')
    same(await page.locator('.menu-target').evaluateAll((rows) => rows.map((el) => el.dataset.key)), [GATEWAY], 'the row of the menu')
    const { left, bottom } = await rowRect(page, GATEWAY)
    const at = await page.locator('.popover').boundingBox()
    same([at.x, at.y].map(Math.round), [left + 24, bottom].map(Math.round), 'the place of the menu')
    same(await focused(page), 'New tab', 'the focus')
    await page.keyboard.press('ArrowDown')
    same(await focused(page), 'New workspace', 'the focus after Down')
  }]
]

// The cases share nothing, each has a browser of its own.
await runCases(CASES, 4)
