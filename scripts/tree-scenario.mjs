#!/usr/bin/env node
// Uses the tree of the real panel in headless Chromium as a person does: grouping, sorting, filter, folding, keys, sections, tabs and marks.
//   node scripts/tree-scenario.mjs     exits 1 on a difference or a page error, naming each failed case
import { demo, rect, runCases, same, saved, WAIT } from './scenario.mjs'

const [WEB, AUTH, BILLING, GATEWAY, ANALYTICS, DESIGN, MOBILE, EXPLORER, ROUTER, CLI, COPILOT, DOCS] = [
  'web-platform', 'web-platform:auth', 'web-platform:billing', 'api-gateway', 'analytics-db', 'design-system', 'mobile-app', 'orca-project-explorer', 'tiny-router', 'cli-tools', 'ai-copilot', 'docs-site'
].map(demo)
const TEAM = { id: 'team', name: 'Team', projects: [DOCS, GATEWAY], color: '#ef4444' }
const shown = (display, rest = {}) => ({ storage: { 'display:v1': display, collapsed: [], ...rest } })
const FOLDERS = { group: 'folder' }
const WEB_ROWS = ['web-platform', '  web-platform', '  feature/oauth-pkce', '  fix/invoice-tax']

const TABS = {
  [ROUTER]: [
    { kind: 'chat', id: 'c1', worktree: 'w', title: 'Fix the router', agent: 'claude', sessionId: 's1', state: 'working', unread: true, pinned: true, color: '#a855f7' },
    { kind: 'chat', id: 'c2', worktree: 'w', title: 'Ship it', agent: 'claude', sessionId: 's2', state: 'done', unread: true, forked: true, active: true },
    { kind: 'terminal', id: 't1', worktree: 'w', title: 'server', terminal: 'term_1', running: ['node'] },
    { kind: 'terminal', id: 't2', worktree: 'w', title: 'tests', terminal: 'term_2', paneKey: 't2:l', running: ['claude'] },
    { kind: 'browser', id: 'b1', worktree: 'w', title: 'Docs' },
    { kind: 'file', id: 'f1', worktree: 'w', title: 'notes.md', git: 'M', unsaved: true }
  ],
  [GATEWAY]: [{ kind: 'terminal', id: 't3', worktree: 'w', title: 'redis', terminal: 'term_3' }],
  [CLI]: [{ kind: 'browser', id: 'b2', worktree: 'w', title: 'Page' }]
}

const row = (page, key) => page.locator(`.row[data-key="${key}"]`)
/** The rows of a section as an outline: the indent is the depth, `+` marks a folded row. */
const outline = (page, section = 'projects') =>
  page.locator(`.${section}-section .row`).evaluateAll((rows) =>
    rows.map((el) => `${'  '.repeat(el.getAttribute('aria-level') - 1)}${el.querySelector('.label').textContent}${el.getAttribute('aria-expanded') === 'false' ? ' +' : ''}`)
  )
/** The colour of a group's icon. */
const colour = (page, key) => row(page, key).locator('.glyph').evaluate((el) => el.style.color)
const RED = 'rgb(239, 68, 68)'
/** What a row says to a screen reader: its name, branch and marks. */
const said = (page, key) => row(page, key).getAttribute('aria-label')
const chosenByKeys = (page) => page.locator('.row.selected').evaluateAll((rows) => rows.map((el) => el.dataset.key))
const emit = (page, name, payload) => page.evaluate(([name, payload]) => window.panelTest.emit(name, payload), [name, payload])
const focusOn = (page, workspaceId) => emit(page, 'workspace.changed', { context: { workspaceId } })

/** Orca answers with a tree without these projects, or with the whole tree again. */
async function loadWithout(page, ...absent) {
  await page.evaluate((absent) => {
    const { replies, emit } = window.panelTest
    window.panelTest.whole ??= replies['tree.load']
    const keep = (nodes) => nodes.filter(({ key }) => !absent.includes(key)).map((node) => ({ ...node, children: keep(node.children) }))
    replies['tree.load'] = replies['tree.status'] = { nodes: keep(window.panelTest.whole.nodes) }
    emit('tree.changed', null)
  }, absent)
  await page.waitForFunction((absent) => {
    const stored = JSON.stringify(window.panelTest.storage['tree:v2'])
    return absent.length ? absent.every((key) => !stored.includes(`"${key}"`)) : stored === JSON.stringify(window.panelTest.whole)
  }, absent, WAIT)
}

/** Orca answers with `auth` under the main checkout and `billing` under `auth`. */
async function nestWorktrees(page) {
  await page.evaluate((key) => {
    const { replies, emit } = window.panelTest
    const tree = structuredClone(replies['tree.load'])
    const find = (nodes) => nodes.flatMap((node) => (node.key === key ? [node] : find(node.children)))[0]
    const project = find(tree.nodes)
    const [main, auth, billing] = project.children
    project.children = [main]
    main.children = [auth]
    auth.children = [billing]
    replies['tree.load'] = replies['tree.status'] = tree
    emit('tree.changed', null)
  }, WEB)
  await page.locator(`.row[data-key="${BILLING}"]:is([aria-level="3"], [aria-level="4"])`).waitFor(WAIT)
}
const NESTED = ['web-platform', '  web-platform', '    feature/oauth-pkce', '      fix/invoice-tax']
const webRows = async (page) => (await outline(page)).slice(-NESTED.length)

/** [name, options of `openPanel`, steps] */
const CASES = [
  ['Group by folder: folders above projects, each by name', shown(FOLDERS), async (page) => {
    same(await outline(page), [
      '~/labs', '  ai-copilot', '  docs-site',
      '~/oss', '  cli-tools', '  orca-project-explorer', '  tiny-router',
      '~/work', '  backend', '    analytics-db', '    api-gateway', '  clients', '    design-system', '    mobile-app', ...WEB_ROWS.map((name) => `  ${name}`)
    ], 'the tree')
  }],

  ['Group by agent status: a section per status, the strongest first, and a filter that ignores its title', shown({ group: 'status' }), async (page) => {
    same(await outline(page), [
      'Permission', '  ai-copilot', ...WEB_ROWS.map((name) => `  ${name}`), 'Unread', '  api-gateway', '  cli-tools', 'Working', '  mobile-app',
      'Monitoring', '  orca-project-explorer', 'Idle', '  analytics-db', '  design-system', '  docs-site', '  tiny-router'
    ], 'the sections')
    same(await page.locator('.section .section-count').allTextContents(), ['2', '2', '1', '1', '4'], 'their counts')
    await row(page, 'status:none').click()
    same((await outline(page)).slice(-2), ['  orca-project-explorer', 'Idle +'], 'the end of the list once Idle is folded')
    await page.locator('input').first().fill('working')
    same(await outline(page), [], 'the matches of a status name')
  }],

  ['Sort by Recent, both ways', shown({ sort: 'recent' }), async (page) => {
    const recent = ['web-platform', '  web-platform', '  feature/oauth-pkce', '  fix/invoice-tax', 'ai-copilot', 'mobile-app', 'api-gateway', 'orca-project-explorer', 'cli-tools', 'design-system', 'analytics-db', 'tiny-router', 'docs-site']
    same(await outline(page), recent, 'the newest first')
  }],

  ['Sort by Recent, the oldest first; the main checkout stays first', shown({ sort: 'recent', sortDir: 'asc' }), async (page) => {
    same(await outline(page), ['docs-site', 'tiny-router', 'analytics-db', 'design-system', 'cli-tools', 'orca-project-explorer', 'api-gateway', 'mobile-app', 'ai-copilot', 'web-platform', '  web-platform', '  fix/invoice-tax', '  feature/oauth-pkce'], 'the tree')
  }],

  ['Sort by Status puts the strongest first, then the newest, and a group stands by its strongest project', shown({ sort: 'status' }, { 'groups:v1': [TEAM] }), async (page) => {
    same(await outline(page), [
      'web-platform', '  web-platform', '  fix/invoice-tax', '  feature/oauth-pkce', 'ai-copilot', 'Team', '  api-gateway', '  docs-site', 'cli-tools',
      'mobile-app', 'orca-project-explorer', 'design-system', 'analytics-db', 'tiny-router'
    ], 'the tree')
  }],

  ['Sort by Name, Z to A', shown({ sortDir: 'desc' }), async (page) => {
    same(await outline(page), ['web-platform', '  web-platform', '  fix/invoice-tax', '  feature/oauth-pkce', 'tiny-router', 'orca-project-explorer', 'mobile-app', 'docs-site', 'design-system', 'cli-tools', 'api-gateway', 'analytics-db', 'ai-copilot'], 'the tree')
  }],

  ['Sort by Manual: saved projects in their order, new ones after them by name', shown({ sort: 'manual' }, { 'manualOrder:v1': { folder: [], flat: [ROUTER, 'group:team', CLI] }, 'groups:v1': [TEAM] }), async (page) => {
    same(await outline(page), ['tiny-router', 'Team', '  api-gateway', '  docs-site', 'cli-tools', 'ai-copilot', 'analytics-db', 'design-system', 'mobile-app', 'orca-project-explorer', ...WEB_ROWS], 'the tree')
  }],

  ['a user group shows only without grouping, in its colour', shown({}, { 'groups:v1': [TEAM] }), async (page) => {
    same((await outline(page)).slice(5, 10), ['orca-project-explorer', 'Team', '  api-gateway', '  docs-site', 'tiny-router'], 'the group among the projects')
    same(await colour(page, 'group:team'), RED, 'its colour')
    await row(page, 'group:team').click()
    same([(await outline(page))[6], await said(page, 'group:team')], ['Team +', 'Team · Unread inside'], 'the folded group')
  }],

  ['Favorites: in the saved order, a worktree with its project, a group whole, and none of them in Projects', shown(FOLDERS, { 'favorites:v1': [ROUTER, AUTH, 'group:team', DESIGN, MOBILE], 'groups:v1': [TEAM] }), async (page) => {
    same(await outline(page, 'fav'), ['tiny-router', 'feature/oauth-pkce', 'Team', '  docs-site', '  api-gateway', 'design-system', 'mobile-app'], 'Favorites')
    same(await colour(page, 'fav:group:team'), RED, 'the colour of the group')
    same(await row(page, `fav:${AUTH}`).locator('.detail').textContent(), 'web-platform · feature/oauth-pkce', 'what follows the name of the worktree')
    same(await outline(page), ['~/labs', '  ai-copilot', '~/oss', '  cli-tools', '  orca-project-explorer', '~/work', '  backend', '    analytics-db', '  web-platform', '    web-platform', '    fix/invoice-tax'], 'Projects')
  }],

  ['a folder left with one folder is joined with it', shown(FOLDERS, { 'favorites:v1': [WEB, DESIGN, MOBILE] }), async (page) => {
    same((await outline(page)).slice(-3), ['~/work/backend', '  analytics-db', '  api-gateway'], 'the end of Projects')
  }],

  ['Hidden starts folded with the strongest mark below it, and opens to a list by name with its groups', { hidden: [ROUTER, COPILOT], storage: { 'hidden:v1': ['group:team'], 'favorites:v1': [COPILOT], 'groups:v1': [TEAM] } }, async (page) => {
    const header = page.locator('.hidden-section .header')
    same([await outline(page, 'hidden'), await header.locator('.section-count').textContent()], [[], '3'], 'its rows and count')
    same(await header.locator('.hidden-status > *').count(), 1, 'the marks of the folded header')
    same((await outline(page)).filter((name) => /ai-copilot|tiny-router|Team|docs-site|api-gateway/.test(name)), [], 'the hidden ones in Projects')
    same(await outline(page, 'fav'), [], 'a hidden favorite')
    await header.click()
    same([await outline(page, 'hidden'), await header.locator('.hidden-status > *').count()], [['ai-copilot', 'Team', '  api-gateway', '  docs-site', 'tiny-router'], 0], 'its rows and the marks of the open header')
    same(await colour(page, 'hidden:group:team'), RED, 'the colour of the group')
  }],

  ['a project hidden in Orca leaves its group and Favorites at the next timed read, and is back in both once Orca shows it', shown({}, { 'groups:v1': [TEAM], 'favorites:v1': [CLI] }), async (page) => {
    const all = async () => [await outline(page, 'fav'), (await outline(page)).filter((name) => /Team|docs-site|api-gateway/.test(name)), await outline(page, 'hidden')]
    const before = await all()
    same(before, [['cli-tools'], ['Team', '  api-gateway', '  docs-site'], []], 'the sections')
    const inOrca = (hidden) =>
      page.evaluate(([keys, hidden]) => {
        const { replies } = window.panelTest
        const mark = (nodes) => nodes.map(({ hidden: was, ...node }) => ({ ...node, ...((keys.includes(node.key) ? hidden : was) ? { hidden: true } : {}), children: mark(node.children) }))
        // Only what the timer reads: nothing else tells the panel.
        replies['tree.status'] = { nodes: mark(replies['tree.status'].nodes) }
      }, [[DOCS, CLI], hidden])
    await inOrca(true)
    await row(page, `hidden:${DOCS}`).waitFor({ timeout: 8000 })
    same(await all(), [[], ['Team', '  api-gateway'], ['cli-tools', 'docs-site']], 'the sections once Orca hides them')
    await inOrca(false)
    await row(page, `hidden:${DOCS}`).waitFor({ state: 'detached', timeout: 8000 })
    same(await all(), before, 'the sections once Orca shows them')
    same(await saved(page), [], 'what is saved')
  }],

  ['the filter keeps matches with all above and below them, in every section', { hidden: [DOCS], storage: { 'display:v1': FOLDERS, collapsed: ['g/~/work'], 'favorites:v1': [AUTH] } }, async (page) => {
    const search = page.locator('input').first()
    await search.fill(' GATE ')
    same(await outline(page), ['~/work', '  backend', '    api-gateway'], 'a match in a folded folder')
    await search.fill('backend')
    same(await outline(page), ['~/work', '  backend', '    analytics-db', '    api-gateway'], 'a match of a folder')
    await search.fill('web-platform')
    same([await outline(page, 'fav'), await outline(page)], [['feature/oauth-pkce'], ['~/work', '  web-platform', '    web-platform', '    fix/invoice-tax']], 'a match of the project of a favorite worktree')
    await search.fill('docs')
    same([await outline(page, 'hidden'), await outline(page)], [['docs-site'], []], 'a match in the folded Hidden')
    await search.press('Escape')
    same((await outline(page)).slice(-1), ['~/work +'], 'the folds are back')
    same(await saved(page), [], 'what is saved')
  }],

  ['the filter finds a group by its name with all its projects, or a project in it', shown({}, { 'groups:v1': [TEAM] }), async (page) => {
    const search = page.locator('input').first()
    await search.fill('team')
    same(await outline(page), ['Team', '  api-gateway', '  docs-site'], 'a match of the group')
    await search.fill('docs')
    same(await outline(page), ['Team', '  docs-site'], 'a match of a project')
  }],

  ['the arrow keys walk, fold and open the tree', shown({}, { 'groups:v1': [TEAM], 'hidden:v1': [], 'favorites:v1': [] }), async (page) => {
    await page.locator('.projects-section .tree').focus()
    const after = async (...keys) => {
      for (const key of keys) await page.keyboard.press(key)
      return (await chosenByKeys(page))[0]
    }
    same(await after('Home'), COPILOT, 'the first row')
    same(await after('ArrowDown', 'ArrowDown', 'ArrowUp'), ANALYTICS, 'down twice and up')
    same(await after('End'), BILLING, 'the last row')
    same(await after('ArrowDown'), BILLING, 'down from the last row')
    same(await after('ArrowLeft'), WEB, 'left goes to the parent')
    same([await after('ArrowLeft'), (await outline(page)).at(-1)], [WEB, 'web-platform +'], 'left folds an open row')
    same([await after('ArrowRight'), (await outline(page)).at(-1)], [WEB, '  fix/invoice-tax'], 'right opens a folded row')
    same(await after('ArrowRight'), 'demo:web-platform:main', 'right enters an open row')
    same(await after('Enter'), 'demo:web-platform:main', 'Enter stays on the row')
    same(await page.evaluate(() => window.panelTest.calls.filter(([name]) => name === 'workspace.open').map(([, input]) => input.workspaceId)), [WEB], 'the opened workspaces')
  }],

  ['Collapse all and Expand all act on Projects alone, with its tabs', { ...shown(FOLDERS, { 'favorites:v1': [WEB] }), replies: { 'tabs.load': { [ROUTER]: [{ kind: 'chat', id: 'c', worktree: 'w', title: 'Chat', agent: 'claude', sessionId: 's', state: 'done' }] } } }, async (page) => {
    const press = async (name) => {
      await page.locator('.projects-section .header').hover()
      await page.getByRole('button', { name, exact: true }).click()
    }
    await press('Collapse all')
    same([await outline(page), (await outline(page, 'fav')).length], [['~/labs +', '~/oss +', '~/work +'], 4], 'Projects, and the rows of Favorites')
    await press('Expand all')
    same((await outline(page)).slice(0, 8), ['~/labs', '  ai-copilot', '  docs-site', '~/oss', '  cli-tools', '  orca-project-explorer', '  tiny-router', '    Chat'], 'Projects opened')
  }],

  ['the workspace opened in Orca is shown: folds open above it, Favorites first, never in Hidden', { hidden: [DOCS], storage: { 'display:v1': FOLDERS, collapsed: ['g/~/work', 'g/~/work/backend', 'g/~/oss', 'section:hidden', 'section:favorites'], 'favorites:v1': [CLI] } }, async (page) => {
    await focusOn(page, GATEWAY)
    same([await chosenByKeys(page), await outline(page)], [[GATEWAY], ['~/labs', '  ai-copilot', '~/oss +', '~/work', '  backend', '    analytics-db', '    api-gateway', '  clients', '    design-system', '    mobile-app', ...WEB_ROWS.map((name) => `  ${name}`)]], 'a workspace in a folded folder')
    await focusOn(page, CLI)
    same([await chosenByKeys(page), await outline(page, 'fav')], [[`fav:${CLI}`], ['cli-tools']], 'a favorite')
    await focusOn(page, DOCS)
    same([await chosenByKeys(page), await outline(page, 'hidden')], [[`fav:${CLI}`], []], 'a hidden project')
    await page.locator('.hidden-section .header').click()
    await row(page, `hidden:${DOCS}`).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Unhide' }).click()
    same([(await outline(page)).slice(0, 3), await chosenByKeys(page)], [['~/labs', '  ai-copilot', '  docs-site'], []], 'the project once it is unhidden, and no row selected')
    await loadWithout(page, ROUTER)
    same(await chosenByKeys(page), [], 'the selected row after the next read of the tree: the switch from before is forgotten')
  }],

  ['a project absent from the tree returns to its group, Favorites and Hidden', { hidden: [ROUTER], ...shown({ sort: 'manual' }, { 'groups:v1': [TEAM], 'favorites:v1': [CLI, AUTH, MOBILE], 'manualOrder:v1': { folder: [], flat: [DESIGN, 'group:team', COPILOT] } }) }, async (page) => {
    const all = async () => [await outline(page, 'fav'), await outline(page), await outline(page, 'hidden')]
    const before = await all()
    same(before, [['cli-tools', 'feature/oauth-pkce', 'mobile-app'], ['design-system', 'Team', '  api-gateway', '  docs-site', 'ai-copilot', 'analytics-db', 'orca-project-explorer', 'web-platform', '  web-platform', '  fix/invoice-tax'], ['tiny-router']], 'the sections')
    await loadWithout(page, DOCS, GATEWAY, CLI, WEB, ROUTER)
    same(await all(), [['mobile-app'], ['design-system', 'ai-copilot', 'analytics-db', 'orca-project-explorer'], []], 'the sections without them')
    await loadWithout(page)
    same(await all(), before, 'the sections once they are back')
    same(await saved(page), [], 'what is saved')
  }],

  ['Details shows the title or the last reply of the agent, and an event brings a new title', { ...shown({ detail: 'title' }), replies: { 'agents.text': { texts: { [ROUTER]: { title: 'Bench', message: 'All green' } }, agents: [] } } }, async (page) => {
    const detail = (key) => row(page, key).locator('.detail').allTextContents()
    same([await detail(ROUTER), await detail(CLI)], [['Bench'], []], 'the titles')
    await emit(page, 'agent.status.changed', { paneKey: 'p', workspaceListId: CLI, state: 'done', title: ' Fix width ' })
    await row(page, CLI).locator('.detail').waitFor(WAIT)
    same(await detail(CLI), ['Fix width'], 'the title of the event')
  }],

  ['Details can show the last reply', { ...shown({ detail: 'message' }), replies: { 'agents.text': { texts: { [ROUTER]: { title: 'Bench', message: 'All green' } }, agents: [] } } }, async (page) => {
    same(await row(page, ROUTER).locator('.detail').allTextContents(), ['All green'], 'the reply')
  }],

  ['the tabs of a workspace: folded at first, each copy on its own, of the kinds switched on, and unknown to the filter', { replies: { 'tabs.load': TABS }, storage: { 'favorites:v1': [ROUTER], 'display:v1': { browserTabs: 'hide' } } }, async (page) => {
    const search = page.locator('input').first()
    same(await outline(page, 'fav'), ['tiny-router +'], 'the favorite')
    await row(page, `fav:${ROUTER}`).locator('.tabs-fold').click()
    same(await outline(page, 'fav'), ['tiny-router', '  Fix the router', '  Ship it', '  server', '  tests', '  notes.md'], 'its tabs')
    same((await outline(page)).slice(2, 4), ['api-gateway +', 'cli-tools'], 'a workspace with tabs and one with a hidden page only')
    await search.fill('tiny')
    same((await outline(page, 'fav')).length, 6, 'the rows of a match')
    await search.fill('notes')
    same(await outline(page, 'fav'), [], 'the matches of a tab title')
  }],

  ['what the rows of tabs say, and the arrow keys among them', { replies: { 'tabs.load': TABS, 'agents.text': { texts: {}, agents: [{ paneKey: 't2:l', state: 'waiting', updatedAt: 5 }] } }, storage: { collapsed: [`tabs-open:${ROUTER}`] } }, async (page) => {
    const tabs = page.locator('.row.tab')
    await page.locator('.row.tab[aria-label*="permission"]').waitFor(WAIT)
    same(await tabs.evaluateAll((rows) => rows.map((el) => el.getAttribute('aria-label'))), [
      'Fix the router · Pinned · Tab color: Purple · Agent working · Unread', 'Ship it · Forked chat · Unread', 'server · Running: node', 'tests · Waiting for permission', 'Docs', 'notes.md · Modified · Unsaved'
    ], 'the rows')
    await focusOn(page, ROUTER)
    same(await page.locator('.current-tab').evaluateAll((rows) => rows.map((el) => el.querySelector('.label').textContent)), ['Ship it'], 'the active tab')
    same(await page.locator('.in-current').count(), 6, 'the tabs in the card of the open workspace')
    await page.locator('.projects-section .tree').focus()
    await page.keyboard.press('ArrowRight')
    same(await chosenByKeys(page), [`${ROUTER}/tab:c1`], 'right from the workspace')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    same([await chosenByKeys(page), await tabs.count()], [[ROUTER], 0], 'left twice')
  }],

  ['worktrees stand under their parents, also while the tabs of a parent are folded', { replies: { 'tabs.load': { [AUTH]: [{ kind: 'browser', id: 'b', worktree: 'w', title: 'Docs' }] } } }, async (page) => {
    await nestWorktrees(page)
    const folded = NESTED.with(2, `${NESTED[2]} +`)
    same(await webRows(page), folded, 'the project')
    same(await said(page, 'demo:web-platform:main'), 'web-platform · main', 'the main checkout still stands for a workspace')
    same(await said(page, AUTH), 'feature/oauth-pkce · feature/oauth-pkce · Agent working', 'a parent with folded tabs has its own mark')
    await row(page, AUTH).locator('.tabs-fold').click()
    same((await outline(page)).slice(-3), [NESTED[2], '      Docs', NESTED[3]], 'the tabs come before the worktree')
    await page.locator('.projects-section .tree').focus()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowLeft')
    same(await chosenByKeys(page), [AUTH], 'left goes to the parent')
    await row(page, WEB).click()
    same((await outline(page)).at(-1), 'web-platform +', 'the folded project')
    await focusOn(page, BILLING)
    await row(page, BILLING).waitFor(WAIT)
  }],

  ['the filter keeps the parents of a matching worktree, not what is under it', {}, async (page) => {
    await nestWorktrees(page)
    const search = page.locator('input').first()
    await search.fill('invoice')
    same(await outline(page), NESTED, 'a match at the bottom')
    await search.fill('oauth')
    same(await outline(page), NESTED.slice(0, 3), 'a match above it')
  }],

  ['a favorite worktree leaves alone, and the ones under it stay in the project', { storage: { 'favorites:v1': [AUTH] } }, async (page) => {
    await nestWorktrees(page)
    same([await outline(page, 'fav'), (await outline(page)).slice(-3)], [['feature/oauth-pkce'], ['web-platform', '  web-platform', '    fix/invoice-tax']], 'Favorites and the project')
  }],

  ['agent events tell a failed turn and background work from work, and permission outranks both', shown({}), async (page) => {
    const event = (paneKey, workspaceListId, state, main, outcome) => emit(page, 'agent.status.changed', { paneKey, workspaceListId, state, receivedAt: Date.now(), mainAgent: { state: main, outcome } })
    const says = async (key, words) => {
      await page.locator(`.row[data-key="${key}"][aria-label*="${words}"]`).waitFor(WAIT)
    }
    await event('p1', MOBILE, 'working', 'done')
    await says(MOBILE, 'Monitoring background tasks')
    await event('p2', MOBILE, 'working', 'working')
    await says(MOBILE, 'Agent working')
    await event('p3', ROUTER, 'done', 'done', 'failure')
    await says(ROUTER, 'Last turn failed')
    await event('p3', ROUTER, 'working', 'working')
    await page.waitForFunction((key) => !document.querySelector(`.row[data-key="${key}"]`).getAttribute('aria-label').includes('failed'), ROUTER, WAIT)
    await event('p4', COPILOT, 'done', 'done', 'interruption')
    await event('p5', DOCS, 'done', 'done', 'interruption')
    await says(DOCS, 'Last turn failed')
    same(await said(page, COPILOT), 'ai-copilot · exp/tool-streaming · ~/labs · Waiting for permission · Unread', 'a failed turn where another agent asks')
  }]
]

/** Orca answers with a workspace whose cache is gone and with these agents in it: `left` is the time to the end of a cache, none while the agent works. */
const loadTimers = (page, agents) =>
  page.evaluate(([key, agents]) => {
    const { replies, emit } = window.panelTest
    const now = Date.now()
    const tree = structuredClone(replies['tree.load'])
    const find = (nodes) => nodes.flatMap((node) => (node.key === key ? [node] : find(node.children) ?? []))[0]
    find(tree.nodes).cacheEndsAt = now - 1000
    replies['tree.load'] = replies['tree.status'] = tree
    replies['tabs.load'] = {
      [key]: agents.map(({ id, kind = 'chat', left }) => ({ kind, id, worktree: 'w', title: id, agent: 'claude', sessionId: id, activeAt: now, ...(left ? { state: 'done', cacheEndsAt: now + left } : { state: 'working' }) }))
    }
    emit('tree.changed', null)
  }, [ROUTER, agents])
const timers = (page) => page.locator('.row .cache').evaluateAll((all) => all.filter((el) => el.offsetParent).map((el) => `${el.closest('.row').querySelector('.label').textContent}: ${el.className.split(' ')[1]} ${el.textContent}`.trim()))
const openTabs = async (page) => {
  await row(page, ROUTER).locator('.cache.expired').waitFor(WAIT)
  await row(page, ROUTER).locator('.tabs-fold').click()
  await page.locator('.row.tab').first().waitFor(WAIT)
}

CASES.push(
  ['the cache timer shows only in the last minute and after the cache is gone, on the chat or, with tabs folded, on the workspace', {}, async (page) => {
    await loadTimers(page, [{ id: 'soon', left: 40_000 }, { id: 'gone', left: -1000 }, { id: 'fresh', left: 3_000_000 }])
    await row(page, ROUTER).locator('.cache.expired').waitFor(WAIT)
    same(await timers(page), ['tiny-router: expired'], 'folded: the workspace tells of it')
    await openTabs(page)
    const [soon, ...rest] = await timers(page)
    same([/^soon: soon 0:[34]\d$/.test(soon), rest], [true, ['gone: expired']], `open: each chat tells its own, ${soon}`)
    const before = await page.locator('.row.tab .cache.soon').textContent()
    await page.waitForFunction((before) => document.querySelector('.row.tab .cache.soon').textContent !== before, before, WAIT)
    await page.getByRole('button', { name: 'Display options' }).click()
    await page.getByRole('switch', { name: 'Cache timer' }).click()
    same([await timers(page), (await saved(page)).at(-1)[1].cacheTimer], [[], 'hide'], 'switched off in Display options')
  }],

  ['with terminal tabs hidden an open workspace tells of a terminal whose cache runs out before the chats', shown({ terminalTabs: 'hide' }), async (page) => {
    await loadTimers(page, [{ id: 'chat', left: 3_000_000 }, { id: 'terminal', kind: 'terminal', left: -1000 }])
    await openTabs(page)
    same(await timers(page), ['tiny-router: expired'], 'the terminal ends first')
    await loadTimers(page, [{ id: 'chat', left: -1000 }, { id: 'terminal', kind: 'terminal', left: 40_000 }])
    await page.locator('.row.tab .cache.expired').waitFor(WAIT)
    same(await timers(page), ['chat: expired'], 'the chat ends first')
  }],

  ['a chat that works again loses its timer, and the open workspace does not take it over from an older tree', {}, async (page) => {
    await loadTimers(page, [{ id: 'chat', left: -1000 }])
    await openTabs(page)
    same(await timers(page), ['chat: expired'], 'the chat is done')
    await loadTimers(page, [{ id: 'chat' }])
    await page.locator('.row.tab .cache').waitFor({ ...WAIT, state: 'detached' })
    same(await timers(page), [], 'the chat works')
  }],

  ['an open tooltip of the cache timer follows it', {}, async (page) => {
    await loadTimers(page, [{ id: 'chat', left: 40_000 }])
    await openTabs(page)
    const { right, top, height } = await rect(page, '.row.tab .cache')
    await page.mouse.move(right - 6, top + height / 2) // on the icon also once it stands there alone
    await page.locator('.tooltip', { hasText: 'Prompt cache expires in 0:' }).waitFor(WAIT)
    await page.evaluate(() => {
      const { now } = Date
      Date.now = () => now() + 60_000
    })
    await page.locator('.tooltip', { hasText: 'The next message will re-send the full context as uncached tokens' }).waitFor(WAIT)
    const bubble = await rect(page, '.tooltip')
    same(bubble.bottom <= top, true, `the longer text stays above the timer, which starts at ${top}: ${JSON.stringify(bubble)}`)
    await page.mouse.move(0, 0)
    await page.locator('.tooltip').waitFor({ ...WAIT, state: 'detached' })
    await page.mouse.move(right - 6, top + height / 2)
    await page.locator('.tooltip').waitFor(WAIT)
    same(bubble.width, (await rect(page, '.tooltip')).width, 'the longer text is as wide as in a tooltip opened anew')
  }]
)

await runCases(CASES, 4)
