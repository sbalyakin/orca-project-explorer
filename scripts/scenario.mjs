// What `tree-scenario.mjs`, `drag-scenario.mjs`, `menu-scenario.mjs` and `reload-scenario.mjs` share: running cases on the real panel in headless Chromium, and reading it.
import { deepStrictEqual } from 'node:assert'
import { openPanel } from './panel.mjs'

export const WAIT = { timeout: 5000 }

export function demo(name) {
  return `demo:${name}`
}

export function same(actual, expected, what) {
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
    panel.page.setDefaultTimeout(WAIT.timeout)
    await panel.page.waitForFunction(() => window.panelTest.storage['tree:v3'] && window.panelTest.storage['texts:v1'], null, WAIT)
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

export const saved = (page) => page.evaluate(() => window.panelTest.saved)
export const rowKeys = (page, section) => page.locator(`.${section}-section .row`).evaluateAll((rows) => rows.map((row) => row.dataset.key))

/** From now on Orca hides or shows a project at once but answers only on `answerHidden`, the oldest request first; hiding the project `refused` fails at once, but only after Orca has done it, as when time runs out. */
export const holdHidden = (page, refused) =>
  page.evaluate((refused) => {
    const { plugin } = window.orca
    const { request } = plugin
    const held = []
    window.answerHidden = () => held.shift()()
    plugin.request = async (name, input, options) => {
      const answer = await request(name, input, options)
      if (name === 'project.setHidden' && input.hidden && input.workspaceId === refused) throw new Error('Orca is away')
      if (name === 'project.setHidden') await new Promise((done) => held.push(done))
      return answer
    }
  }, refused)
/** Fails when no request waits. */
export const answerHidden = (page) => page.evaluate(() => window.answerHidden())

const GROUP_REQUESTS = ['project.setGroup', 'group.create', 'group.update', 'group.ungroup']
/** What the panel asked Orca to change in its groups. */
export const regrouped = (page) => page.evaluate((names) => window.panelTest.calls.filter(([name]) => names.includes(name)), GROUP_REQUESTS)
/** From now on Orca changes its groups at once but answers only on `answerGroup`, the oldest request first. */
export const holdGroups = (page) =>
  page.evaluate((names) => {
    const { plugin } = window.orca
    const { request } = plugin
    const held = []
    window.answerGroup = () => held.shift()()
    plugin.request = async (name, input, options) => {
      const answer = await request(name, input, options)
      if (names.includes(name)) await new Promise((done) => held.push(done))
      return answer
    }
  }, GROUP_REQUESTS)
/** Fails when no request waits. */
export const answerGroup = (page) => page.evaluate(() => window.answerGroup())

export async function rect(page, selector) {
  return page.locator(selector).evaluate((el) => {
    const { left, right, top, bottom, width, height } = el.getBoundingClientRect()
    return { left, right, top, bottom, width, height }
  })
}
export const rowRect = (page, key) => rect(page, `.row[data-key="${key}"]`)

/** Lets the panel draw `count` frames. */
export const frames = (page, count) =>
  page.evaluate(async (left) => {
    while (left-- > 0) await new Promise(requestAnimationFrame)
  }, count)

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

/** Runs every case ([name, options of `openPanel`, steps]) in a panel of its own, `atOnce` at a time; the process then exits 1 if any failed. */
export async function runCases(cases, atOnce = 1) {
  const left = [...cases]
  const work = async () => {
    while (left.length > 0) {
      const [name, options, steps] = left.shift()
      try {
        await runCase(options, steps)
        console.log(`ok   ${name}`)
      } catch (error) {
        console.error(`FAIL ${name}\n${error.message}`)
        process.exitCode = 1
      }
    }
  }
  await Promise.all(Array.from({ length: atOnce }, work))
}
