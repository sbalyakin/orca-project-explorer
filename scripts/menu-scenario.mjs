#!/usr/bin/env node
// Opens the menus and forms of the real panel in headless Chromium and checks their items, what they save and what they ask Orca for.
// The stand-in host only records requests: nothing is launched, closed or deleted.
//   node scripts/menu-scenario.mjs     exits 1 on a difference or a page error, naming each failed case
import { answerGroup, answerHidden, demo, frames, holdGroups, holdHidden, rect, regrouped, rowKeys, rowRect, runCases, same, saved, WAIT } from './scenario.mjs'

const [ROUTER, GATEWAY, MOBILE, DOCS, AUTH] = ['tiny-router', 'api-gateway', 'mobile-app', 'docs-site', 'web-platform:auth'].map(demo)
const DISPLAY = {
  group: 'none', sort: 'name', sortDir: 'asc', detail: 'branch', folders: 'arrows', guides: 'none', density: 'comfort', projectColor: 'icon', time: 'show',
  wave: 'show', cacheTimer: 'show', tabs: 'show', tabIcons: 'show', terminalTabs: 'show', browserTabs: 'show', fileTabs: 'show'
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
/** With enough projects under the first to have a row behind all of its menu. */
const LONG_TREE = { nodes: [...FOLDER_TREE.nodes, ...Array.from({ length: 20 }, (_, at) => workspace(`demo:z${at}`, `z${at}`, { linked: false }))] }
const NAMED_TREE = { nodes: [workspace('demo:app', 'app', { linked: false, children: [workspace('demo:main', 'app', { name: 'trunk', primary: true }), workspace('demo:linked', 'fix/tax')] })] }
const TEAL_TREE = { nodes: [workspace('demo:teal', 'teal', { linked: false, color: '#14b8a6' })] }
/** A project without a colour of its own, which Orca draws red. */
const AUTO_TREE = { nodes: [workspace('demo:auto', 'auto', { linked: false, color: '#ef4444', badgeColor: '#737373' })] }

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
/** The answer to a sleep that went well, and how the panel names `AUTH` in its request. */
const SLEPT = { failed: [], left: [] }
const AUTH_TARGET = { workspaceId: AUTH, name: 'feature/oauth-pkce' }
const BILLING = demo('web-platform:billing')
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
const ungroupTeam = (hidden = false, inside = []) => ['group.ungroup', { groupId: 'team', inside, hidden }]
const tabKey = (tab) => `${ROUTER}/tab:${tab.id}`

const row = (page, key) => page.locator(`.row[data-key="${key}"]`)
const clickWith = (page, key, rowKey) => row(page, rowKey).click({ modifiers: [key] })
/** The rows told as selected to assistive technology. */
const chosen = (page) => page.locator('.row[aria-selected="true"]').evaluateAll((rows) => rows.map((el) => el.dataset.key))
const openMenu = (page, key) => row(page, key).click({ button: 'right' })
/** Cancelled means no autoscroll: only where a tab is closed. */
const middlePressCancelled = (page, key) => row(page, key).evaluate((el) => !el.dispatchEvent(new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true })))
/** Opens the menu of a row and, on a project row, the items of its workspace. */
async function openWorkspaceItems(page, key) {
  await openMenu(page, key)
  const main = page.locator('.popover').getByRole('menuitem', { name: 'Main Workspace', exact: true })
  if (await main.count()) await main.click()
}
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

/** The names of the checked colours of the open form. */
const checkedColors = (page) => page.locator('.popover [role="radio"][aria-checked="true"]').evaluateAll((swatches) => swatches.map((el) => el.getAttribute('aria-label')))

/** Why the open form was not saved. */
const problem = (page) => page.locator('.popover [role="alert"]').textContent()

/** The label of the field with the focus, or the text of the button. */
const focusedField = (page) => page.evaluate(() => (document.activeElement.labels?.[0]?.firstChild ?? document.activeElement).textContent)

/** Opens `Edit Details…` of a row. */
async function openDetails(page, key) {
  await openWorkspaceItems(page, key)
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
  ['the menu of a project', { groups: [TEAM] }, async (page) => {
    await openMenu(page, GATEWAY)
    same(await items(page), ['New tab', 'New workspace', '-', 'Edit Project…', 'Add to Favorites', 'Hide', 'New group from project', 'Move to group', '-', 'Main Workspace', '-', 'Remove Project from Orca'], 'a project with one checkout')
    same(await page.locator('.row.selected.menu-target').evaluateAll((rows) => rows.map((el) => el.dataset.key)), [GATEWAY], 'the row of the menu')
    same(await focused(page), 'New tab', 'the focus')
    await page.keyboard.press('Escape')
    await openMenu(page, 'demo:web-platform')
    same(await items(page), ['New tab', 'New workspace', '-', 'Edit Project…', 'Add to Favorites', 'Hide', 'New group from project', 'Move to group', '-', 'Main Workspace', '-', 'Remove Project from Orca'], 'a project with worktrees, which only folds')
    await pick(page, 'Main Workspace')
    same(await items(page), ['Back', '-', 'Open in Finder', 'Copy Path'], 'its workspace items')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await row(page, DOCS).hover()
    await row(page, DOCS).locator('.more').click()
    same(await items(page), ['New tab', 'New workspace', '-', 'Edit Project…', 'Add to Favorites', 'Hide', 'Remove from group', '-', 'Main Workspace', '-', 'Remove Project from Orca'], 'a project in the only group, by its button')
    await pick(page, 'Main Workspace')
    same(await items(page), ['Back', '-', 'Sleep', 'Mark Unread', ...WORKSPACE_ITEMS], 'its workspace items')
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

  ['the state of a workspace is read when its menu opens', { ...TABS, groups: [TEAM] }, async (page) => {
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
    await openWorkspaceItems(page, MOBILE)
    same(await stateItems(), ['Move to Status'], 'the items with the status alone')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await openMenu(page, AUTH)
    same(await items(page), LINKED_ITEMS.filter((item) => item !== 'Mute Notifications' && item !== 'Move to Status'), 'the items without the mute and the status')
    await pick(page, 'Pin')
    await openWorkspaceItems(page, GATEWAY)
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
    same(await items(page), ['New tab', 'New workspace', '-', 'Add to Favorites', 'Hide', 'New group from project', '-', 'Main Workspace'], 'the items')
    await pick(page, 'Main Workspace')
    same(await items(page), ['Back', '-', 'Mark Unread', '-', 'Copy Path', 'Copy Name'], 'the items of its workspace')
  }],

  ['Main Workspace of a project by keys, and back', {}, async (page) => {
    await openMenu(page, DOCS)
    await keyTo(page, 'Main Workspace')
    for (const back of ['ArrowLeft', 'Escape']) {
      await page.keyboard.press('ArrowRight')
      // `Sleep` is off here, so the first item that takes the focus is the next one.
      same(await focused(page), 'Mark Unread', 'the focus in the workspace items')
      await page.keyboard.press(back)
      same([await popovers(page), await focused(page)], [1, 'Main Workspace'], `the menu and the focus after ${back}`)
    }
    await page.keyboard.press('Enter')
    await press(page, 'Back to menu')
    same(await focused(page), 'Main Workspace', 'the focus after Back')
    await pick(page, 'Main Workspace')
    await keyTo(page, 'Parent & Children')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    same([await submenu(page), await focused(page)], [null, 'Parent & Children'], 'the submenu and the focus after Left in it')
  }],

  ['a double-click on Main Workspace only opens its items', {}, async (page) => {
    await openMenu(page, GATEWAY)
    await page.getByRole('menuitem', { name: 'Main Workspace', exact: true }).dblclick()
    await asked(page, [], 'the requests')
    same((await items(page))[0], 'Back', 'the first item')
  }],

  ['a double-click on Main Workspace of a project that only folds does not reach the tree', { replies: { 'tree.load': LONG_TREE, 'tree.status': LONG_TREE } }, async (page) => {
    await openMenu(page, 'demo:notes')
    const at = await middle(page, 'Main Workspace')
    await page.mouse.click(...at)
    // The menu takes its place in the next frame.
    await frames(page, 2)
    const last = await page.getByRole('menuitem', { name: 'Copy Path', exact: true }).boundingBox()
    same(last.y + last.height < at[1], true, 'the pointer is under the last item')
    await page.mouse.down({ clickCount: 2 })
    await page.mouse.up({ clickCount: 2 })
    await asked(page, [], 'the requests')
    same([await popovers(page), await items(page)], [1, ['Back', '-', 'Open in Finder', 'Copy Path']], 'the menu after the second click')
  }],

  // In the low panel the longer list stands higher than its menu was opened.
  ...[700, 420].map((height) => [`a double-click on Back only returns to the menu, in a panel ${height} px high`, { height }, async (page) => {
    await openWorkspaceItems(page, GATEWAY)
    const back = await page.getByRole('button', { name: 'Back to menu', exact: true }).boundingBox()
    const at = [back.x + back.width / 2, back.y + back.height / 2]
    await page.mouse.click(...at)
    // The menu takes its place in the next frame.
    await frames(page, 2)
    same((await items(page))[0], 'New tab', 'the first item after one click')
    await page.mouse.down({ clickCount: 2 })
    await page.mouse.up({ clickCount: 2 })
    await asked(page, [], 'the requests')
    same([await popovers(page), (await items(page))[0]], [1, 'New tab'], 'the menu after the second click')
  }]),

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

  ['the menu of a user group', { groups: [TEAM] }, async (page) => {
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
        'Project colour', '* Colour of the icon only', 'Coloured project name', 'Coloured stripe along the project', 'Light tint behind the project',
        '* Activity time', '* Activity animation', '* Cache timer', '* Tabs', '* Tab icons', '* Terminal tabs', '* Browser tabs', '* File tabs'
      ],
      'the window'
    )
  }],

  ['the Display options window scrolls to its last setting in a low panel', { height: 460 }, async (page) => {
    await page.getByRole('button', { name: 'Display options' }).click()
    const frame = await rect(page, '.popover')
    same([frame.top, frame.bottom], [8, 452], 'the window is inside the panel')
    await page.mouse.move(frame.left + 20, frame.top + 20)
    await page.mouse.wheel(0, 1000)
    await page.waitForFunction(() => [...document.querySelectorAll('.popover .options-toggle')].at(-1).getBoundingClientRect().bottom <= 452, null, WAIT)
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
    await openWorkspaceItems(page, GATEWAY)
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

  ['a middle click on a tab that cannot be closed does nothing', { ...TABS, replies: { 'tabs.load': { [ROUTER]: [{ ...TERMINAL, terminal: undefined }] } } }, async (page) => {
    await clickWith(page, 'Meta', GATEWAY)
    await row(page, tabKey(TERMINAL)).click({ button: 'middle' })
    same([await chosen(page), await middlePressCancelled(page, tabKey(TERMINAL))], [[GATEWAY], false], 'the selection, and whether the press is cancelled')
    await asked(page, [], 'the requests')
  }],

  ['close a tab with the middle button', TABS, async (page) => {
    await row(page, ROUTER).click({ modifiers: ['Meta'] })
    same(await middlePressCancelled(page, tabKey(FILE)), true, 'a middle press on a tab row')
    same(await middlePressCancelled(page, ROUTER), false, 'a middle press on a project row')
    await row(page, tabKey(FILE)).click({ button: 'middle' })
    await asked(page, [['tab.close', { tab: FILE }]], 'the request of the middle click')
    same(await chosen(page), [], 'the selection after the middle click')
    await row(page, tabKey(BUSY_CHAT)).click({ button: 'middle' })
    same(await popovers(page), 1, 'the question of a working chat')
    await asked(page, [['tab.close', { tab: FILE }]], 'the requests before the answer')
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

  ['pin and unpin a tab', TABS, async (page) => {
    await openMenu(page, tabKey(CHAT))
    await pick(page, 'Pin')
    await asked(page, [['tab.setPinned', { tab: CHAT, pinned: true }]], 'the request of Pin')
    await openMenu(page, tabKey(PINNED))
    await pick(page, 'Unpin')
    await asked(page, [['tab.setPinned', { tab: CHAT, pinned: true }], ['tab.setPinned', { tab: PINNED, pinned: false }]], 'the request of Unpin')
  }],

  ['pin and mute a workspace', { storage: { 'favorites:v1': [MOBILE] } }, async (page) => {
    await openWorkspaceItems(page, GATEWAY)
    await pick(page, 'Pin')
    await watchLimit(page, 'workspace.setMuted')
    await openWorkspaceItems(page, GATEWAY)
    await pick(page, 'Mute Notifications')
    const requests = [['workspace.setPinned', { workspaceId: GATEWAY, pinned: true }], ['workspace.setMuted', { workspaceId: GATEWAY, muted: true }]]
    await asked(page, requests, 'the requests')
    same(await limit(page), 120_000, 'the time limit of the mute')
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
    await openWorkspaceItems(page, ROUTER)
    same(await item.isDisabled(), true, 'the item of a workspace with a terminal asleep and a file')
    await page.mouse.click(...(await middle(page, 'Sleep')))
    same(await popovers(page), 1, 'the menu after a press on the item')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    same(await focused(page), 'Mark Unread', 'the focus after Up under the item')
    await page.keyboard.press('Escape')
    await openWorkspaceItems(page, DOCS)
    same(await item.isDisabled(), false, 'the item of a workspace with a chat')
    await page.keyboard.press('Escape')
    await asked(page, [], 'the requests')
    // Without the tab list the panel cannot tell that nothing is open.
    await page.getByRole('button', { name: 'Display options' }).click()
    await page.getByRole('switch', { name: 'Tabs', exact: true }).click()
    await page.keyboard.press('Escape')
    await openWorkspaceItems(page, ROUTER)
    same(await item.isDisabled(), false, 'the item while the tabs are off')
  }],

  ['Sleep is not off when the tabs cannot be read', {}, async (page) => {
    const item = page.getByRole('menuitem', { name: 'Sleep', exact: true })
    await openWorkspaceItems(page, ROUTER)
    same(await item.isDisabled(), true, 'the item while the tabs are known')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await refuse(page, 'tabs.load', 'moved')
    await rereadTree(page)
    await footerIs(page, 'Could not read tabs: moved')
    await openWorkspaceItems(page, ROUTER)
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
    await watchLimit(page, 'workspace.moveToWindow')
    same(await submenu(page), ['mobile-app', 'docs · drafts'], 'the windows')
    same(await page.locator('.submenu button').evaluateAll((all) => all.map((el) => el.disabled)), [true, false], 'the windows that are off')
    await pick(page, 'docs · drafts')
    same(await popovers(page), 0, 'open menus after a choice')
    const claim = ['workspace.moveToWindow', { workspaceId: AUTH, to: DOCS_WINDOW }]
    await asked(page, [claim], 'the request of Move to Window')
    same(await limit(page), 120_000, 'the time limit of the request')
    await openMenu(page, AUTH)
    await endReloads(page)
    const reads = await treeReads(page)
    await pick(page, 'Open in New Window')
    await asked(page, [claim, ['workspace.moveToWindow', { workspaceId: AUTH, to: 'new-window' }]], 'the request of Open in New Window')
    same(await footer(page), '', 'the message')
    await readAgain(page, reads)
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

  ['mark a workspace read', {}, async (page) => {
    await openWorkspaceItems(page, GATEWAY)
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
  ['favorite', { groups: [TEAM] }, async (page) => {
    await openMenu(page, GATEWAY)
    await pick(page, 'Add to Favorites')
    same(await saved(page), [['favorites:v1', [GATEWAY]]], 'what Add to Favorites saves')
    same(await rowKeys(page, 'fav'), [`fav:${GATEWAY}`], 'the rows of Favorites')
    await openMenu(page, DOCS)
    await pick(page, 'Add to Favorites')
    await asked(page, [['project.setGroup', { workspaceId: DOCS, groupId: null }]], 'what it asks for a project of a group')
    same((await saved(page)).slice(1), [['favorites:v1', [GATEWAY, DOCS]]], 'what it saves for one')
    await openMenu(page, `fav:${GATEWAY}`)
    await pick(page, 'Remove from Favorites')
    same((await saved(page)).slice(2), [['favorites:v1', [DOCS]]], 'what Remove from Favorites saves')
  }],

  ['hide', { storage: { 'favorites:v1': [MOBILE, GATEWAY] } }, async (page) => {
    await openMenu(page, DOCS)
    await pick(page, 'Hide')
    await page.locator('.hidden-section .section-count', { hasText: '1' }).waitFor(WAIT)
    await asked(page, [['project.setHidden', { workspaceId: DOCS, hidden: true }]], 'the request of Hide')
    same(await saved(page), [], 'what Hide saves')
    same((await rowKeys(page, 'projects')).includes(DOCS), false, 'the project is still in Projects')
    await openMenu(page, `fav:${MOBILE}`)
    await pick(page, 'Hide')
    await page.locator('.hidden-section .section-count', { hasText: '2' }).waitFor(WAIT)
    same(await saved(page), [['favorites:v1', [GATEWAY]]], 'what it saves for a favorite')
    await endReloads(page)
    same([await rowKeys(page, 'fav'), await page.locator('.hidden-section .section-count').textContent(), await footer(page)], [[`fav:${GATEWAY}`], '2', ''], 'the sections after the next read of the tree')
  }],

  ['a refused Hide changes nothing and says why', { storage: { 'favorites:v1': [MOBILE] } }, async (page) => {
    await page.evaluate(() => {
      const { plugin } = window.orca
      const { request } = plugin
      plugin.request = async (name, input, options) => {
        if (name === 'project.setHidden') throw new Error('Orca no longer lists this project')
        return request(name, input, options)
      }
    })
    await openMenu(page, `fav:${MOBILE}`)
    await pick(page, 'Hide')
    // The stand-in refuses to show the project again too, so it may be hidden.
    await footerIs(page, 'Orca no longer lists this project (some projects may stay hidden in Orca)')
    await endReloads(page)
    same([await rowKeys(page, 'fav'), await page.locator('.hidden-section').isVisible(), await saved(page)], [[`fav:${MOBILE}`], false, []], 'Favorites, Hidden and what is saved')
  }],

  ['unhide', { hidden: [DOCS, MOBILE], storage: { collapsed: [] } }, async (page) => {
    await openMenu(page, `hidden:${DOCS}`)
    same(await items(page), ['New tab', 'New workspace', '-', 'Edit Project…', 'Unhide', '-', 'Main Workspace', '-', 'Remove Project from Orca'], 'the items of a hidden project')
    await pick(page, 'Unhide')
    await row(page, DOCS).waitFor(WAIT)
    await asked(page, [['project.setHidden', { workspaceId: DOCS, hidden: false }]], 'the request of Unhide')
    same([await saved(page), await rowKeys(page, 'hidden')], [[], [`hidden:${MOBILE}`]], 'what Unhide saves, and what stays hidden')
  }],

  ['a project starred while another is being hidden stays in Favorites', { storage: { 'favorites:v1': [MOBILE] } }, async (page) => {
    await holdHidden(page)
    await openMenu(page, `fav:${MOBILE}`)
    await pick(page, 'Hide')
    await footerIs(page, 'Hiding…')
    await openMenu(page, DOCS)
    await pick(page, 'Add to Favorites')
    // The tree is read before Orca answers, and says already that the project is hidden.
    await page.evaluate(() => window.panelTest.emit('tree.changed'))
    await page.locator('.hidden-section .section-count', { hasText: '1' }).waitFor(WAIT)
    await answerHidden(page)
    await footerIs(page, '')
    same(await saved(page), [['favorites:v1', [MOBILE, DOCS]], ['favorites:v1', [DOCS]]], 'what is saved')
  }],

  ['a group hidden or shown while a project is keeps its change', { groups: [TEAM], storage: { collapsed: [] } }, async (page) => {
    await holdHidden(page)
    await openMenu(page, MOBILE)
    await pick(page, 'Hide')
    await footerIs(page, 'Hiding…')
    await openMenu(page, 'group:team')
    await pick(page, 'Hide')
    await answerHidden(page)
    await footerIs(page, '')
    same(await saved(page), [['hidden:v1', ['group:team']]], 'what is saved after Hide')
    await openMenu(page, `hidden:${MOBILE}`)
    await pick(page, 'Unhide')
    await footerIs(page, 'Unhiding…')
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Unhide')
    await answerHidden(page)
    await footerIs(page, '')
    same((await saved(page)).slice(1), [['hidden:v1', []]], 'what is saved after Unhide')
  }],

  ['a project being shown stays in its group when the group is hidden meanwhile', { hidden: [DOCS], groups: [TEAM], storage: { collapsed: [] } }, async (page) => {
    await holdHidden(page)
    await openMenu(page, `hidden:${DOCS}`)
    await pick(page, 'Unhide')
    await footerIs(page, 'Unhiding…')
    await openMenu(page, 'group:team')
    await pick(page, 'Hide')
    await answerHidden(page)
    await footerIs(page, '')
    same(await saved(page), [['hidden:v1', ['group:team']]], 'what is saved')
  }],

  ['two favorites hidden in a row both leave Favorites', { storage: { 'favorites:v1': [MOBILE, GATEWAY, DOCS] } }, async (page) => {
    await holdHidden(page)
    for (const key of [MOBILE, GATEWAY]) {
      await openMenu(page, `fav:${key}`)
      await pick(page, 'Hide')
    }
    await answerHidden(page)
    await answerHidden(page)
    await footerIs(page, '')
    same(await saved(page), [['favorites:v1', [GATEWAY, DOCS]], ['favorites:v1', [DOCS]]], 'what is saved')
  }],

  ['new group', { storage: { 'display:v1': { sort: 'manual' }, 'manualOrder:v1': { folder: [], flat: [DOCS, ROUTER] } } }, async (page) => {
    await openMenu(page, DOCS)
    await pick(page, 'New group from project')
    same([await page.locator('.popover .options-title').textContent(), await page.locator('.popover [aria-checked="true"]').getAttribute('aria-label')], ['New group', 'None'], 'the form')
    await page.keyboard.type('Texts')
    await page.getByRole('radio', { name: 'Green' }).click()
    same(await saved(page), [], 'what is saved before Create')
    await press(page, 'Create')
    const texts = ['group.create', { name: 'Texts', color: '#22c55e', workspaceIds: [DOCS] }]
    await asked(page, [texts], 'the request')
    same(await saved(page), [['manualOrder:v1', { folder: [], flat: ['group:new-1', ROUTER] }]], 'what is saved: the group takes the place of its project')
    same([(await rowKeys(page, 'projects')).slice(0, 2), await row(page, 'group:new-1').locator('.glyph').evaluate((el) => el.style.color)], [['group:new-1', DOCS], 'rgb(34, 197, 94)'], 'the first rows and the colour of the group')
    await openMenu(page, MOBILE)
    await pick(page, 'New group from project')
    await page.keyboard.type('Plain')
    await press(page, 'Create')
    await asked(page, [texts, ['group.create', { name: 'Plain', color: null, workspaceIds: [MOBILE] }]], 'the requests, the second with None')
  }],

  ['rename a group and pick its colour', { groups: [TEAM, OTHERS] }, async (page) => {
    const color = (name) => page.getByRole('menuitemradio', { name, exact: true })
    await openMenu(page, 'group:team')
    same(await page.locator('.popover [aria-checked="true"]').getAttribute('aria-label'), 'Red', 'the colour before')
    await pick(page, 'Rename')
    same([await page.locator('.popover .options-title').textContent(), await page.locator('.edit-input').inputValue(), await page.locator('.popover .swatch').count()], ['Rename group', 'Team', 0], 'the form')
    await page.keyboard.type('Crew')
    await press(page, 'Save')
    await row(page, 'group:team').getByText('Crew', { exact: true }).waitFor(WAIT)
    await openMenu(page, 'group:team')
    await color('Blue').click()
    same(await popovers(page), 0, 'open menus after a colour')
    const glyph = () => row(page, 'group:team').locator('.glyph').evaluate((el) => el.style.color)
    same(await glyph(), 'rgb(59, 130, 246)', 'the colour of the group')
    await openMenu(page, 'group:team')
    await color('None').click()
    await asked(page, [{ name: 'Crew' }, { color: '#3b82f6' }, { color: null }].map((change) => ['group.update', { groupId: 'team', ...change }]), 'the requests')
    same([await glyph(), await saved(page)], ['', []], 'the colour after None, and what is saved')
  }],

  ['ungroup', { groups: [TEAM, OTHERS], storage: { 'favorites:v1': ['group:team', GATEWAY], 'hidden:v1': [], 'manualOrder:v1': { folder: [], flat: ['group:team', GATEWAY] } } }, async (page) => {
    await openMenu(page, 'fav:group:team')
    await pick(page, 'Ungroup all projects')
    await asked(page, [ungroupTeam()], 'the request')
    const order = [...TEAM.projects, GATEWAY]
    same(await saved(page), [['favorites:v1', order], ['manualOrder:v1', { folder: [], flat: order }]], 'what is saved')
  }],

  ['a group with groups in it in Orca is ungrouped only after a question', { groups: [{ ...TEAM, inside: ['inner', 'lowest'] }, { id: 'inner', name: 'Inner', projects: [MOBILE], inside: ['lowest'] }, { id: 'lowest', name: 'Lowest', projects: [] }], storage: { 'favorites:v1': ['group:team'], collapsed: [] } }, async (page) => {
    await openMenu(page, 'fav:group:team')
    await pick(page, 'Ungroup all projects')
    const [title, text, ...buttons] = await question(page)
    same([title, ['Inner', 'Lowest'].every((name) => text.includes(name)), buttons], ['Ungroup “Team”?', true, ['Cancel', 'Ungroup']], 'the question')
    await press(page, 'Cancel')
    await asked(page, [], 'the requests after Cancel')
    await openMenu(page, 'fav:group:team')
    await pick(page, 'Ungroup all projects')
    await press(page, 'Ungroup')
    await asked(page, [ungroupTeam(false, ['inner', 'lowest'])], 'the request')
    same(await rowKeys(page, 'fav'), [DOCS, ROUTER].map((key) => `fav:${key}`), 'Favorites, with the projects as the group showed them')
    await row(page, 'group:inner').waitFor({ state: 'detached' })
    same(await row(page, MOBILE).getAttribute('aria-level'), '1', 'the depth of the project of the inner group')
  }],

  ['the question of Ungroup names the hidden groups whose projects come back to Projects', {
    hidden: [demo('cli-tools')],
    groups: [
      { ...TEAM, inside: ['seen', 'bare', 'flagged', 'shut'] },
      { id: 'seen', name: 'Seen', projects: [MOBILE] },
      { id: 'bare', name: 'Bare', projects: [] },
      { id: 'flagged', name: 'Flagged', projects: [demo('cli-tools')] },
      { id: 'shut', name: 'Shut', projects: [GATEWAY] }
    ],
    storage: { 'hidden:v1': ['group:bare', 'group:flagged', 'group:shut'], collapsed: [] }
  }, async (page) => {
    await openMenu(page, 'group:team')
    await pick(page, 'Ungroup all projects')
    const [, text] = await question(page)
    same(text.split('without a group.')[1], ' The projects hidden with “Shut” will be shown again.', 'the end of the question')
    await press(page, 'Ungroup')
    await row(page, GATEWAY).waitFor(WAIT)
    same(await rowKeys(page, 'hidden'), [`hidden:${demo('cli-tools')}`], 'the rows of Hidden')
  }],

  ['the question of Ungroup names the favorite groups whose projects leave Favorites', {
    hidden: [demo('cli-tools')],
    groups: [
      { ...TEAM, inside: ['seen', 'flagged', 'starred', 'loved'] },
      { id: 'seen', name: 'Seen', projects: [MOBILE] },
      { id: 'flagged', name: 'Flagged', projects: [demo('cli-tools')] },
      { id: 'starred', name: 'Starred', projects: [demo('analytics-db')] },
      { id: 'loved', name: 'Loved', projects: [GATEWAY] }
    ],
    storage: { 'favorites:v1': ['group:flagged', 'group:starred', demo('analytics-db'), 'group:loved'], collapsed: [] }
  }, async (page) => {
    await openMenu(page, 'group:team')
    await pick(page, 'Ungroup all projects')
    const [, text] = await question(page)
    same(text.split('without a group.')[1], ' The projects of “Loved” will leave Favorites.', 'the end of the question')
    await press(page, 'Ungroup')
    await row(page, GATEWAY).waitFor(WAIT)
    same(await rowKeys(page, 'fav'), [`fav:${demo('analytics-db')}`], 'the rows of Favorites')
  }],

  ['a favorite project whose group becomes a favorite is saved only with it', { groups: [TEAM], storage: { 'favorites:v1': [DOCS, GATEWAY], collapsed: [] } }, async (page) => {
    await openMenu(page, 'group:team')
    await pick(page, 'Add to Favorites')
    same([await saved(page), await regrouped(page)], [[['favorites:v1', [GATEWAY, 'group:team']]], []], 'what is saved and asked')
  }],

  ['a project taken out of a favorite group follows it in Favorites, and keeps the place it has there by itself', { groups: [TEAM], storage: { 'favorites:v1': ['group:team', GATEWAY, DOCS], collapsed: [] } }, async (page) => {
    for (const key of [DOCS, ROUTER]) {
      await openMenu(page, `fav:${key}`)
      await pick(page, 'Remove from group')
      await endReloads(page)
    }
    same(await saved(page), [['favorites:v1', ['group:team', ROUTER, GATEWAY, DOCS]]], 'what is saved')
  }],

  ...[
    ['Hide', DOCS, [['project.setHidden', { workspaceId: DOCS, hidden: true }], ['project.setGroup', { workspaceId: DOCS, groupId: null }], ['project.setHidden', { workspaceId: DOCS, hidden: false }]]],
    ['Remove from group', DOCS, [['project.setGroup', { workspaceId: DOCS, groupId: null }]]],
    ['New group from project', MOBILE, [['group.create', { name: 'New', color: null, workspaceIds: [MOBILE] }]]],
    ['Rename', 'group:team', [['group.update', { groupId: 'team', name: 'New' }]]],
    ['Ungroup all projects', 'group:team', [ungroupTeam()]]
  ].map(([item, key, asks]) => [`${item} refused by Orca says why and changes nothing`, { groups: [TEAM], storage: { 'favorites:v1': [GATEWAY], 'manualOrder:v1': { folder: [], flat: [MOBILE, 'group:team'] }, 'display:v1': { sort: 'manual' }, collapsed: [] } }, async (page) => {
    await endReloads(page)
    const all = async () => [await rowKeys(page, 'fav'), await rowKeys(page, 'projects'), await rowKeys(page, 'hidden'), await row(page, 'group:team').locator('.label').textContent()]
    const before = await all()
    await page.evaluate(() => {
      const { panelTest, orca } = window
      const { request } = orca.plugin
      orca.plugin.request = async (name, input, options) => {
        if (name !== 'project.setGroup' && !name.startsWith('group.')) return request(name, input, options)
        panelTest.calls.push([name, input])
        throw new Error('Orca is away')
      }
    })
    const reads = await treeReads(page)
    await openMenu(page, key)
    await pick(page, item)
    if (await page.locator('.popover .edit-input').count()) {
      await page.keyboard.type('New')
      await page.keyboard.press('Enter')
    }
    await footerIs(page, 'Orca is away')
    await readAgain(page, reads)
    await frames(page, 2)
    await asked(page, asks, 'the requests')
    same([await all(), await saved(page), await footer(page)], [before, [], 'error: Orca is away'], 'the rows, what is saved and the message after the next read')
  }]),

  ['a change of the groups that ran out of time but happened is shown with its error', { groups: [TEAM] }, async (page) => {
    await refuse(page, 'project.setGroup', 'Orca did not answer in time')
    await openMenu(page, DOCS)
    await pick(page, 'Remove from group')
    await footerIs(page, 'Orca did not answer in time')
    await page.locator(`.row[data-key="${DOCS}"][aria-level="1"]`).waitFor(WAIT)
    same(await footer(page), 'error: Orca did not answer in time', 'the message')
  }],

  ['a move done in Orca but not answered in time is shown, also when a chat starts before the next read', { groups: [TEAM], storage: { collapsed: [`tabs-open:${GATEWAY}`] } }, async (page) => {
    await page.evaluate((key) => {
      const { panelTest, orca } = window
      const { request } = orca.plugin
      let treeHeld
      orca.plugin.request = async (name, input, options) => {
        const answer = await request(name, input, options)
        if (name === 'project.setGroup') {
          treeHeld = new Promise((done) => (window.answerTree = done))
          await new Promise((done) => (window.answerMove = done))
          window.moveAnswered = true
          panelTest.replies['tabs.load'] = { [key]: [{ kind: 'chat', id: 'agent-session:s9', worktree: 'w', title: 'New', agent: 'claude', sessionId: 's9', state: 'working', paneKey: 'p9' }] }
          throw new Error('Orca did not answer in time')
        }
        if (name === 'tree.load' && window.moveAnswered) await treeHeld
        return answer
      }
    }, GATEWAY)
    await openMenu(page, DOCS)
    await pick(page, 'Remove from group')
    await footerIs(page, 'Saving…')
    // A read meanwhile has the project out of its group already; the panel stores a tree it has drawn.
    await page.evaluate(() => window.panelTest.emit('tree.changed'))
    await page.waitForFunction((key) => {
      const find = (nodes) => nodes.flatMap((node) => [...(node.key === key ? [node] : []), ...find(node.children)])
      return find(window.panelTest.storage['tree:v3'].nodes)[0].groupId === undefined
    }, DOCS, WAIT)
    await endReloads(page)
    same(await row(page, DOCS).getAttribute('aria-level'), '2', 'the depth of the project before the answer')
    await page.evaluate(() => window.answerMove())
    await row(page, `${GATEWAY}/tab:agent-session:s9`).waitFor(WAIT)
    same(await row(page, DOCS).getAttribute('aria-level'), '2', 'the depth of the project once the chat is drawn')
    await page.evaluate(() => window.answerTree())
    await page.locator(`.row[data-key="${DOCS}"][aria-level="1"]`).waitFor(WAIT)
    same(await footer(page), 'error: Orca did not answer in time', 'the message')
  }],

  ['Move to group into a group that Orca has deleted meanwhile changes nothing', { width: 800, groups: [TEAM, OTHERS], storage: { 'favorites:v1': [GATEWAY], collapsed: [] } }, async (page) => {
    await openMenu(page, `fav:${GATEWAY}`)
    await pick(page, 'Move to group')
    await page.evaluate(() => {
      const { panelTest } = window
      const without = (nodes) => nodes.map(({ groupId, ...node }) => ({ ...node, ...(groupId && groupId !== 'others' ? { groupId } : {}), children: without(node.children) }))
      for (const name of ['tree.load', 'tree.status']) panelTest.replies[name] = { nodes: without(panelTest.replies[name].nodes), groups: panelTest.replies[name].groups.filter(({ id }) => id !== 'others') }
      panelTest.emit('tree.changed')
    })
    await row(page, 'group:others').waitFor({ state: 'detached' })
    await pick(page, 'Others')
    await footerIs(page, 'Orca no longer has this group')
    same([await rowKeys(page, 'fav'), await saved(page), await actions(page)], [[`fav:${GATEWAY}`], [], []], 'Favorites, what is saved and what is asked')
  }],

  ['a hidden group stays as it was when Orca refuses to delete it', { groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    const asks = (hidden) => [ROUTER, DOCS].map((workspaceId) => ['project.setHidden', { workspaceId, hidden }])
    const before = await rowKeys(page, 'hidden')
    await page.evaluate(() => {
      const { panelTest, orca } = window
      const { request } = orca.plugin
      orca.plugin.request = async (name, input, options) => {
        if (name !== 'group.ungroup') return request(name, input, options)
        panelTest.calls.push([name, input])
        throw new Error('Orca is away')
      }
    })
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await footerIs(page, 'Orca is away')
    await asked(page, [...asks(true), ungroupTeam(true), ...asks(false)], 'the requests')
    await endReloads(page)
    same([await rowKeys(page, 'hidden'), await saved(page), await footer(page)], [before, [], 'error: Orca is away'], 'Hidden, what is saved and the message after the next read')
  }],

  ['what Orca could not finish of a move is told', { groups: [TEAM, OTHERS], replies: { 'project.setGroup': { ok: true, warning: 'The empty group stays in Orca.' } } }, async (page) => {
    await openMenu(page, MOBILE)
    await pick(page, 'Remove from group')
    await footerIs(page, 'The empty group stays in Orca.')
    await endReloads(page)
    same([await footer(page), await page.locator(`.row[data-key="${MOBILE}"]`).getAttribute('aria-level')], ['error: The empty group stays in Orca.', '1'], 'the message after the next read, and the depth of the project')
  }],

  ['nothing done while Orca changes a group is lost', { groups: [TEAM, OTHERS], storage: { collapsed: [], 'manualOrder:v1': { folder: [], flat: [DOCS] }, 'display:v1': { sort: 'manual' } } }, async (page) => {
    await holdGroups(page)
    await openMenu(page, DOCS)
    await pick(page, 'Add to Favorites')
    await footerIs(page, 'Saving…')
    // The same again, one more with the same setting, and one more change of the groups.
    await openMenu(page, DOCS)
    await pick(page, 'Add to Favorites')
    await openMenu(page, GATEWAY)
    await pick(page, 'Add to Favorites')
    await openMenu(page, 'group:others')
    await pick(page, 'Rename')
    await page.keyboard.type('Crew')
    await press(page, 'Save')
    // The tree is read before Orca answers, and has all of it already.
    const reads = await treeReads(page)
    await page.evaluate(() => window.panelTest.emit('tree.changed'))
    await readAgain(page, reads)
    await frames(page, 2)
    same([await row(page, DOCS).getAttribute('aria-level'), await row(page, 'group:others').locator('.label').textContent()], ['2', 'Others'], 'the project and the group before the answers')
    await openDetails(page, MOBILE)
    await field(page, 'Comment').fill('typed')
    for (let left = 3; left > 0; left--) await answerGroup(page)
    await frames(page, 2)
    same([await field(page, 'Comment').inputValue(), await footer(page)], ['typed', ''], 'the typed text and the message after the answers')
    await page.keyboard.press('Escape')
    await endReloads(page)
    same([(await saved(page)).at(-1), await rowKeys(page, 'fav')], [['favorites:v1', [GATEWAY, DOCS]], [`fav:${GATEWAY}`, `fav:${DOCS}`]], 'the favorites')
    same([await row(page, 'group:others').locator('.label').textContent(), await row(page, ROUTER).getAttribute('aria-level')], ['Crew', '2'], 'the groups')
  }],

  ['a favorite and a move made while a group is being created stay', { groups: [TEAM, OTHERS], storage: { collapsed: [], 'favorites:v1': [MOBILE] } }, async (page) => {
    await holdGroups(page)
    await openMenu(page, GATEWAY)
    await pick(page, 'New group from project')
    await page.keyboard.type('Late')
    await press(page, 'Create')
    await footerIs(page, 'Saving…')
    await openMenu(page, AUTH)
    await pick(page, 'Add to Favorites')
    await openMenu(page, DOCS)
    await pick(page, 'Remove from group')
    for (let left = 2; left > 0; left--) await answerGroup(page)
    await footerIs(page, '')
    await endReloads(page)
    same(await saved(page), [['favorites:v1', [MOBILE, AUTH]]], 'what is saved')
    same([await row(page, 'group:new-1').count(), await row(page, GATEWAY).getAttribute('aria-level'), await row(page, DOCS).getAttribute('aria-level')], [1, '2', '1'], 'the new group, its project and the one taken out')
  }],

  ['the projects of a hidden group stay hidden once it is ungrouped', { groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await row(page, 'hidden:group:team').waitFor({ state: 'detached' })
    const hidden = (await rowKeys(page, 'hidden')).map((key) => key.slice('hidden:'.length))
    same(hidden.toSorted(), TEAM.projects.toSorted(), 'the rows of Hidden')
    same((await saved(page)).filter(([key]) => key === 'hidden:v1'), [['hidden:v1', []]], 'the saved hidden groups')
    same(await actions(page), [...[ROUTER, DOCS].map((workspaceId) => ['project.setHidden', { workspaceId, hidden: true }]), ungroupTeam(true)], 'the requests')
  }],

  ...[false, true].map((read) => [`the projects of a hidden group ungrouped twice stay hidden${read ? ', with a read of the tree in between' : ''}`, { groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    await holdHidden(page)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await footerIs(page, 'Hiding…')
    if (read) {
      const reads = await treeReads(page)
      await page.evaluate(() => window.panelTest.emit('tree.changed'))
      await readAgain(page, reads)
    }
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    const asks = [ROUTER, DOCS].map((workspaceId) => ['project.setHidden', { workspaceId, hidden: true }])
    await asked(page, asks, 'the requests of both clicks')
    for (const _ of TEAM.projects) await answerHidden(page)
    await footerIs(page, '')
    await endReloads(page)
    same((await rowKeys(page, 'hidden')).toSorted(), TEAM.projects.map((key) => `hidden:${key}`).toSorted(), 'the rows of Hidden')
    await asked(page, [...asks, ungroupTeam(true)], 'the requests after the answers')
  }]),

  ['a hidden group shown while it is being ungrouped leaves its projects in Projects',{ groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    const asks = (hidden) => [ROUTER, DOCS].map((workspaceId) => ['project.setHidden', { workspaceId, hidden }])
    await holdHidden(page)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await asked(page, asks(true), 'the requests of Ungroup')
    // The tree is read before Orca answers, and says already that the projects are hidden.
    const reads = await treeReads(page)
    await page.evaluate(() => window.panelTest.emit('tree.changed'))
    await readAgain(page, reads)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Unhide')
    same((await rowKeys(page, 'hidden')).toSorted(), TEAM.projects.map((key) => `hidden:${key}`).toSorted(), 'Hidden, as the tree says')
    for (const _ of TEAM.projects) await answerHidden(page)
    await asked(page, [...asks(true), ungroupTeam(), ...asks(false)], 'the requests after the answers')
    for (const _ of TEAM.projects) await answerHidden(page)
    await footerIs(page, '')
    await endReloads(page)
    same([await page.locator('.hidden-section').isVisible(), (await rowKeys(page, 'projects')).filter((key) => TEAM.projects.includes(key))], [false, TEAM.projects], 'Hidden and the projects of the group')
    same([await row(page, 'group:team').count(), (await saved(page)).filter(([key]) => key === 'hidden:v1')], [0, [['hidden:v1', []]]], 'the group, and the saved hidden groups')
  }],

  ['a project shown while its hidden group is being ungrouped is alone in Projects', { groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    const hide = [ROUTER, DOCS].map((workspaceId) => ['project.setHidden', { workspaceId, hidden: true }])
    await holdHidden(page)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await openMenu(page, `hidden:${DOCS}`)
    await pick(page, 'Unhide')
    for (const _ of TEAM.projects) await answerHidden(page)
    await asked(page, [...hide, ['project.setGroup', { workspaceId: DOCS, groupId: null }], ungroupTeam(true), ['project.setHidden', { workspaceId: DOCS, hidden: false }]], 'the requests')
    await answerHidden(page)
    await footerIs(page, '')
    await endReloads(page)
    same([await rowKeys(page, 'hidden'), (await rowKeys(page, 'projects')).includes(DOCS)], [[`hidden:${ROUTER}`], true], 'Hidden, and whether the project is in Projects')
  }],

  ['a project starred while a hidden group is being ungrouped stays in Favorites', { groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    await holdHidden(page)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await footerIs(page, 'Hiding…')
    await openMenu(page, GATEWAY)
    await pick(page, 'Add to Favorites')
    for (const _ of TEAM.projects) await answerHidden(page)
    await footerIs(page, '')
    same((await saved(page)).filter(([key]) => key === 'favorites:v1').at(-1), ['favorites:v1', [GATEWAY]], 'the saved favorites')
  }],

  ['a hidden group stays as it was when Orca refuses to hide one of its projects', { groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    const asks = (hidden) => [ROUTER, DOCS].map((workspaceId) => ['project.setHidden', { workspaceId, hidden }])
    await holdHidden(page, ROUTER)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await asked(page, asks(true), 'the requests of Ungroup')
    same(await footer(page), 'Hiding…', 'the message until the last answer')
    await answerHidden(page)
    await asked(page, [...asks(true), ...asks(false)], 'the requests after the answer')
    for (const _ of TEAM.projects) await answerHidden(page)
    await footerIs(page, 'Orca is away')
    same(await saved(page), [], 'what is saved')
    await endReloads(page)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await asked(page, [...asks(true), ...asks(false), ...asks(true)], 'the requests of the next Ungroup')
    await answerHidden(page)
    await asked(page, [...asks(true), ...asks(false), ...asks(true), ...asks(false)], 'the requests after its answer')
    for (const _ of TEAM.projects) await answerHidden(page)
    await footerIs(page, 'Orca is away')
    await endReloads(page)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Unhide')
    same([await page.locator('.hidden-section').isVisible(), (await rowKeys(page, 'projects')).filter((key) => TEAM.projects.includes(key))], [false, TEAM.projects], 'Hidden and the projects of the group once it is shown')
  }],

  ['a hidden group refused by Orca can be ungrouped again before the tree is read', { groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    const asks = (hidden) => [ROUTER, DOCS].map((workspaceId) => ['project.setHidden', { workspaceId, hidden }])
    await holdHidden(page, ROUTER)
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await asked(page, asks(true), 'the requests of Ungroup')
    // The tree is read before the last answer, and says already that the projects are hidden; the panel stores a tree it has drawn.
    await page.evaluate(() => window.panelTest.emit('tree.changed'))
    await page.waitForFunction(() => JSON.stringify(window.panelTest.storage['tree:v3']).split('"hidden":true').length === 3, null, WAIT)
    // From here on no read of the tree is answered.
    await page.evaluate(() => {
      const { plugin } = window.orca
      const { request } = plugin
      plugin.request = (name, input, options) => (['tree.load', 'tree.status'].includes(name) ? new Promise(() => {}) : request(name, input, options))
    })
    await answerHidden(page)
    await asked(page, [...asks(true), ...asks(false)], 'the requests after the answer')
    for (const _ of TEAM.projects) await answerHidden(page)
    await footerIs(page, 'Orca is away')
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await asked(page, [...asks(true), ...asks(false), ...asks(true)], 'the requests of the next Ungroup')
    same(await saved(page), [], 'what is saved')
  }],

  ['the worker is told to hide a project absent while its hidden group is ungrouped', { groups: [TEAM], storage: { 'hidden:v1': ['group:team'], collapsed: [] } }, async (page) => {
    await page.evaluate((key) => {
      const { panelTest } = window
      const without = (nodes) => nodes.filter((node) => node.key !== key).map((node) => ({ ...node, children: without(node.children) }))
      for (const name of ['tree.load', 'tree.status']) panelTest.replies[name] = { ...panelTest.replies[name], nodes: without(panelTest.replies[name].nodes) }
      panelTest.emit('tree.changed')
    }, DOCS)
    await row(page, `hidden:${DOCS}`).waitFor({ state: 'detached' })
    await openMenu(page, 'hidden:group:team')
    await pick(page, 'Ungroup all projects')
    await row(page, 'hidden:group:team').waitFor({ state: 'detached' })
    same(await rowKeys(page, 'hidden'), [`hidden:${ROUTER}`], 'Hidden without the absent project')
    await asked(page, [['project.setHidden', { workspaceId: ROUTER, hidden: true }], ungroupTeam(true)], 'the requests')
  }],

  // Wide enough for the submenu to open beside its menu, so the mouse opens it by hover.
  ['move to group', { width: 800, groups: [TEAM, OTHERS] }, async (page) => {
    await openMenu(page, DOCS)
    await page.getByRole('menuitem', { name: 'Move to group' }).hover()
    same(await items(page, '.submenu .menu'), ['Others'], 'the other groups')
    await page.getByRole('menuitem', { name: 'Hide' }).hover()
    await page.locator('.submenu').waitFor({ state: 'detached' })
    await pick(page, 'Move to group')
    same(await focused(page), 'Others', 'the focus after a click')
    await pick(page, 'Others')
    const intoOthers = ['project.setGroup', { workspaceId: DOCS, groupId: 'others' }]
    await asked(page, [intoOthers], 'the request of Move to group')
    same((await rowKeys(page, 'projects')).filter((key) => key.startsWith('group:') || [DOCS, MOBILE, ROUTER].includes(key)), ['group:others', DOCS, MOBILE, 'group:team', ROUTER], 'the groups')
    await openMenu(page, DOCS)
    await pick(page, 'Remove from group')
    await asked(page, [intoOthers, ['project.setGroup', { workspaceId: DOCS, groupId: null }]], 'the requests with the one of Remove from group')
    same(await saved(page), [], 'what is saved')
  }],

  // ------------------------------------------------------------ submenus
  ['Move to group offers no group that is hidden or has none of its projects in the tree or shown', { width: 800, hidden: [GATEWAY], groups: [OTHERS, { id: 'away', name: 'Away', projects: ['demo:gone'] }, { id: 'dark', name: 'Dark', projects: [GATEWAY] }, { id: 'shy', name: 'Shy', projects: [ROUTER] }, { id: 'above', name: 'Above', projects: [], inside: ['below'] }, { id: 'below', name: 'Below', projects: [demo('ai-copilot')] }], storage: { 'hidden:v1': ['group:shy'] } }, async (page) => {
    await openMenu(page, DOCS)
    await pick(page, 'Move to group')
    same(await submenu(page), ['Others', 'Below'], 'the groups, one inside another in Orca among them')
  }],

  ['ungroup puts the projects where the group was, also one with an older place of its own', { groups: [TEAM], storage: { 'display:v1': { sort: 'manual' }, 'manualOrder:v1': { folder: [], flat: [ROUTER, GATEWAY, 'group:team', MOBILE] } } }, async (page) => {
    await openMenu(page, 'group:team')
    await pick(page, 'Ungroup all projects')
    same((await saved(page)).find(([key]) => key === 'manualOrder:v1')[1].flat, [GATEWAY, ROUTER, DOCS, MOBILE], 'the saved order: the projects as the group showed them')
  }],

  ['Move to group by keys', { width: 800, groups: [TEAM, OTHERS] }, async (page) => {
    await openMenu(page, DOCS)
    await keyTo(page, 'Move to group')
    for (const [opens, closes] of [['Enter', 'ArrowLeft'], ['ArrowRight', 'Escape']]) {
      await page.keyboard.press(opens)
      same([await submenu(page), await focused(page)], [['Others'], 'Others'], `the submenu and the focus after ${opens}`)
      await page.keyboard.press(closes)
      same([await submenu(page), await popovers(page), await focused(page)], [null, 1, 'Move to group'], `the submenu, the open menus and the focus after ${closes}`)
    }
  }],

  ['a diagonal path to a submenu keeps it open', { width: 800, groups: [TEAM, OTHERS] }, async (page) => {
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
  ['a submenu over its menu has a way back', { groups: [TEAM, OTHERS] }, async (page) => {
    await openMenu(page, DOCS)
    await pointAt(page, 'Move to group')
    same(await submenu(page), null, 'the submenu after a hover')
    await page.mouse.down()
    await page.mouse.up()
    same([await submenu(page), await focused(page)], [['Back', '-', 'Others'], 'Others'], 'the submenu and the focus after a click')
    await press(page, 'Back to menu')
    same([await submenu(page), await popovers(page), await focused(page)], [null, 1, 'Move to group'], 'the submenu, the open menus and the focus after Back')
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

  ['a selected workspace with open tabs takes them into its selection', TABS, async (page) => {
    const ringed = () => page.locator('.row.tab.in-chosen').count()
    await row(page, tabKey(CHAT)).waitFor()
    await clickWith(page, 'Meta', ROUTER)
    same(await ringed(), 7, 'the selected tabs')
    await page.keyboard.press('Escape')
    same(await ringed(), 0, 'the selected tabs after Escape')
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
      // The selection is drawn on the row's `::after`.
      return [el, [el, '::after']].flatMap((of) => {
        const { backgroundColor, backgroundImage, boxShadow, borderTopStyle, borderTopColor } = getComputedStyle(...[of].flat())
        return [backgroundColor, backgroundImage, boxShadow, borderTopStyle, borderTopColor]
      }).join(' ')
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

  ['a selected row is blue, unlike the card of the open workspace', { theme: 'dark' }, async (page) => {
    await row(page, ROUTER).click()
    await clickWith(page, 'Meta', DOCS)
    await page.mouse.move(1, 1)
    same([await page.locator('.row.current').evaluateAll((all) => all.map((el) => el.dataset.key)), await chosen(page)], [[ROUTER], [DOCS]], 'the open and the selected row')
    /** How much more blue than red the drawn background of a row is, near its left edge. */
    const blueness = async (key) => {
      const shot = (await row(page, key).screenshot()).toString('base64')
      return page.evaluate(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
        const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')
        canvas.drawImage(image, 0, 0)
        const [r, , b] = canvas.getImageData(6, Math.floor(image.height / 2), 1, 1).data
        return b - r
      }, shot)
    }
    /** The sum of the channels at the same point. */
    const brightness = async (key) => {
      const shot = (await row(page, key).screenshot()).toString('base64')
      return page.evaluate(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
        const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')
        canvas.drawImage(image, 0, 0)
        const [r, g, b] = canvas.getImageData(6, Math.floor(image.height / 2), 1, 1).data
        return r + g + b
      }, shot)
    }
    const dim = await brightness(ROUTER)
    const [selected, open] = [await blueness(DOCS), await blueness(ROUTER)]
    same(selected - open >= 15, true, `the selected row is bluer than the open one: ${selected} against ${open}`)
    await clickWith(page, 'Meta', ROUTER)
    await page.mouse.move(1, 1)
    const lit = await brightness(ROUTER)
    same([(await blueness(ROUTER)) - open < 10, lit - dim >= 5], [true, true], `the open row, selected, is brighter and not blue: ${lit} against ${dim}`)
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
    const several = ['Sleep 2 Workspaces', '-', 'Move Statuses To']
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
    same(await items(page), ['Sleep 0 Workspaces'], 'the items without the state')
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
    same(await items(page), ['Sleep 2 Workspaces', '-', 'Move Statuses To', '-', 'Open 2 Workspaces in New Window', '-', 'Remove from Parent'], 'the items, without the workspace Orca gives no window and with nothing to delete the linked one')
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

  ['the question of Delete for a git worktree says when its other checkouts and the descendants are not known', {}, async (page) => {
    await refuse(page, 'workspace.menuState', 'Orca is away')
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    const text = (await question(page))[1]
    const checkouts = 'Orca did not tell in time whether it has other Git checkouts: any it has are deleted from disk, files Git ignores included.'
    same(text.endsWith(`stops its sessions. ${checkouts} Orca did not tell in time whether other workspaces are under it: any that are will stay.`), true, `the text: ${text}`)
  }],

  ['the question of Delete says that the own Git checkouts of the workspace go from disk', { replies: { 'workspace.menuState': { [AUTH]: { descendants: [], hasCheckouts: true } } } }, async (page) => {
    await openMenu(page, AUTH)
    await pick(page, 'Delete')
    const text = (await question(page))[1]
    same(text.endsWith('stops its sessions. Orca also deletes its Git checkouts from disk, files Git ignores included.'), true, `the text: ${text}`)
  }],

  ['the question of Delete for a folder workspace warns of Git checkouts of its own unless it has none', { replies: { 'tree.load': FOLDER_TREE, 'tree.status': FOLDER_TREE, 'workspace.menuState': { [FOLDER]: { descendants: [] } } } }, async (page) => {
    const ending = async () => {
      await openMenu(page, FOLDER)
      await pick(page, 'Delete')
      const [, text] = await question(page)
      await page.keyboard.press('Escape')
      return text.split('stops its sessions.')[1]
    }
    const checkouts = ' Orca did not tell in time whether it has Git checkouts of its own: any it has are deleted from disk, files Git ignores included.'
    same(await ending(), checkouts, 'the end of the text without the list of worktrees')
    await page.evaluate((id) => (window.panelTest.replies['workspace.menuState'][id].hasCheckouts = false), FOLDER)
    same(await ending(), '', 'the end of the text for one without checkouts')
    await refuse(page, 'workspace.menuState', 'Orca is away')
    same(await ending(), `${checkouts} Orca did not tell in time whether other workspaces are under it: any that are will stay.`, 'the end of the text without the state')
  }],

  ['a workspace with others under it has the plain Delete, which takes only that one', { replies: { 'workspace.menuState': { [AUTH]: { descendants: [BILLING, FOLDER], hasCheckouts: false } } } }, async (page) => {
    await openMenu(page, AUTH)
    same(await page.locator('.popover .menu-item.destructive').allTextContents(), ['Delete'], 'the red items')
    await pick(page, 'Delete')
    const [title, text] = await question(page)
    same(title, 'Delete “feature/oauth-pkce”?', 'the title')
    same(text.endsWith('stops its sessions. The workspaces under it stay.'), true, `the text: ${text}`)
    await press(page, 'Delete')
    await asked(page, [['workspace.delete', { workspaceId: AUTH, force: false }]], 'the request')
  }],

  ['Edit Project… sends only what changed', {}, async (page) => {
    const open = async () => {
      await openMenu(page, GATEWAY)
      await pick(page, 'Edit Project…')
      await page.locator('.popover .edit-input').waitFor()
    }
    await open()
    same(await page.locator('.popover .options-title').textContent(), 'Edit project', 'the form')
    await press(page, 'Save')
    await asked(page, [], 'the requests after saving nothing')
    await open()
    await page.locator('.popover .edit-input').fill('dropped')
    await press(page, 'Cancel')
    same(await popovers(page), 0, 'forms after Cancel')
    await asked(page, [], 'the requests after Cancel')
    await open()
    await page.locator('.popover .edit-input').fill('  gateway  ')
    await page.locator('.popover [aria-label="Teal"]').click()
    await press(page, 'Save')
    await asked(page, [['project.update', { workspaceId: GATEWAY, name: 'gateway', color: '#14b8a6' }]], 'the request')
  }],

  ['Edit Project… gives a project the automatic colour', { replies: { 'tree.load': TEAL_TREE, 'tree.status': TEAL_TREE } }, async (page) => {
    await openMenu(page, 'demo:teal')
    await pick(page, 'Edit Project…')
    same(await checkedColors(page), ['Teal'], 'the colour before')
    await press(page, 'Save')
    await asked(page, [], 'the requests after saving the same colour')
    await openMenu(page, 'demo:teal')
    await pick(page, 'Edit Project…')
    const automatic = page.getByRole('radio', { name: 'Automatic', exact: true })
    same(await automatic.evaluate((el) => getComputedStyle(el).backgroundImage.startsWith('conic-gradient')), true, 'the swatch is drawn in many colours')
    await automatic.click()
    await press(page, 'Save')
    await asked(page, [['project.update', { workspaceId: 'demo:teal', color: '#737373' }]], 'the request')
  }],

  ['Edit Project… can keep the colour Orca only draws', { replies: { 'tree.load': AUTO_TREE, 'tree.status': AUTO_TREE } }, async (page) => {
    await openMenu(page, 'demo:auto')
    await pick(page, 'Edit Project…')
    same(await checkedColors(page), ['Automatic'], 'the colour before')
    await page.getByRole('radio', { name: 'Red', exact: true }).click()
    await press(page, 'Save')
    await asked(page, [['project.update', { workspaceId: 'demo:auto', color: '#ef4444' }]], 'the request')
  }],

  ['the arrows in the colours of Edit Project… when none is checked', {}, async (page) => {
    for (const [key, name] of [['ArrowLeft', 'Pink'], ['ArrowRight', 'Automatic']]) {
      await openMenu(page, GATEWAY)
      await pick(page, 'Edit Project…')
      await page.locator('.popover .edit-input').waitFor()
      await page.keyboard.press('Tab')
      same([await focused(page), await checkedColors(page)], ['Automatic', []], 'the focus and the colour before')
      await page.keyboard.press(key)
      same([await focused(page), await checkedColors(page)], [name, [name]], `the focus and the colour after ${key}`)
      await press(page, 'Cancel')
    }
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

  ['remove a project', { groups: [TEAM], storage: { 'favorites:v1': [GATEWAY], 'manualOrder:v1': { folder: [], flat: [GATEWAY, DOCS] } } }, async (page) => {
    await page.evaluate((key) => {
      const { panelTest, orca } = window
      const { request } = orca.plugin
      const without = (nodes) => nodes.filter((node) => node.key !== key).map((node) => ({ ...node, children: without(node.children) }))
      orca.plugin.request = (name, input, options) => {
        // Not `tree.status`: that is the read by the panel's timer.
        if (name === 'project.remove') panelTest.replies['tree.load'] = { ...panelTest.replies['tree.load'], nodes: without(panelTest.replies['tree.load'].nodes) }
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
