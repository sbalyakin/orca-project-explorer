#!/usr/bin/env node
// Sends host events to the real panel in headless Chromium and checks what it reads and when. Not part of check.sh: it needs a browser.
//   node scripts/reload-scenario.mjs     exits 1 on a difference or a page error, naming each failed case
import { demo, runCases, same, WAIT } from './scenario.mjs'

const ROUTER = demo('tiny-router')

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
  }]
]

await runCases(CASES)
