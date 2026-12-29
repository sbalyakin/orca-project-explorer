#!/usr/bin/env node
// Sends host events to the real panel in headless Chromium and checks what it reads and when.
//   node scripts/reload-scenario.mjs     exits 1 on a difference or a page error, naming each failed case
import { openPanel } from './panel.mjs'
import { demo, runCases, same, WAIT } from './scenario.mjs'

const [ROUTER, DOCS] = ['tiny-router', 'docs-site'].map(demo)

/** [name, options of `openPanel`, steps] */
const CASES = [
  ['an agent event reads the tree at once and the agent lists after the quiet time', { replies: { 'agents.panes': ['p1'] } }, async (page) => {
    // The panel's clock stands still from here, past the pause after its first read of the texts.
    await page.clock.install()
    await page.clock.pauseAt(Date.now() + 4000)
    const agentReads = () => page.evaluate(() => window.panelTest.calls.map(([name]) => name).filter((name) => name === 'agents.text' || name === 'agents.panes'))
    await page.evaluate((workspaceListId) => {
      const { panelTest } = window
      panelTest.calls.length = 0
      panelTest.replies['tree.load'] = JSON.parse(JSON.stringify(panelTest.replies['tree.load']).replace('"label":"tiny-router"', '"label":"renamed"'))
      // A failed turn: only then the panel asks for the live panes.
      panelTest.emit('agent.status.changed', { paneKey: 'p1', workspaceListId, state: 'done', receivedAt: Date.now(), mainAgent: { state: 'done', outcome: 'failure' } })
    }, ROUTER)
    await page.locator(`.row[data-key="${ROUTER}"]`, { hasText: 'renamed' }).waitFor(WAIT)
    same(await agentReads(), [], 'the agent lists read with the early tree')
    await page.clock.runFor(300)
    await page.waitForFunction(() => window.panelTest.calls.some(([name]) => name === 'agents.panes'), null, WAIT)
    same(await agentReads(), ['agents.text', 'agents.panes'], 'the agent lists read after the quiet time')
    await page.clock.resume()
  }],

  ['the panel reopened after a read without groups starts with the last groups', { groups: [{ id: 'team', name: 'Team', projects: [ROUTER], color: '#ef4444' }, { id: 'dark', name: 'Dark', projects: [DOCS] }], storage: { 'hidden:v1': ['group:dark'], collapsed: [] } }, async (page) => {
    await page.evaluate(() => {
      const { replies, emit } = window.panelTest
      const plain = (nodes) => nodes.map(({ groupId, ...node }) => ({ ...node, children: plain(node.children) }))
      replies['tree.load'] = replies['tree.status'] = { nodes: JSON.parse(JSON.stringify(plain(replies['tree.load'].nodes)).replace('"label":"cli-tools"', '"label":"renamed"')) }
      emit('tree.changed', null)
    })
    await page.waitForFunction(() => JSON.stringify(window.panelTest.storage['tree:v3']).includes('"renamed"'), null, WAIT)
    const storage = await page.evaluate(() => window.panelTest.storage)
    // The worker has not answered with a tree yet: the rows are of the stored one.
    const again = await openPanel({ storage, groups: null, replies: { 'tree.load': null, 'tree.status': null } })
    try {
      const inGroup = (section) => again.page.locator(`.${section}-section .row`).evaluateAll((rows) => rows.map((el) => [el.dataset.key, el.getAttribute('aria-level')]))
      same((await inGroup('projects')).filter(([key]) => [ROUTER, DOCS, 'group:team'].includes(key)), [['group:team', '1'], [ROUTER, '2']], 'the rows of Projects')
      same(await inGroup('hidden'), [['hidden:group:dark', '1'], [`hidden:${DOCS}`, '2']], 'the rows of Hidden')
    } finally {
      await again.close()
    }
  }]
]

await runCases(CASES)
