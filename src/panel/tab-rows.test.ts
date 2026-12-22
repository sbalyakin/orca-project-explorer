import { assert, test } from 'orca/testing'
import type { WorkspaceTabs } from '../types'
import { tabReader, terminalCloseNote } from './tab-rows'

const tabs = (title: string): WorkspaceTabs => ({ w1: [{ kind: 'terminal', id: 't1', worktree: 'r1::/w1', title }] })

/** A panel with `Tabs` on, whose reads end only when the test answers them. */
function mount(onScreen: WorkspaceTabs = {}) {
  const panel = { shown: true, tabs: onScreen, recorded: [] as WorkspaceTabs[], draws: 0, told: [] as string[], cleared: [] as number[] }
  const reads: { answer: (found: WorkspaceTabs) => void; fail: (error: Error) => void }[] = []
  const reader = tabReader({
    canRead: () => panel.shown,
    shown: () => panel.shown,
    read: () => new Promise((answer, fail) => reads.push({ answer, fail })),
    current: () => panel.tabs,
    record: (found) => void panel.recorded.push(found),
    draw: (found) => {
      panel.tabs = found
      panel.draws++
    },
    tell: (error) => panel.told.push((error as Error).message),
    clear: (message) => void panel.cleared.push(message)
  })
  return { panel, reads, reader }
}

test('requests during a read start no second one, and one read follows it', async () => {
  const { reads, reader } = mount()
  const first = reader.request()
  void reader.request()
  void reader.request()
  assert.equal(reads.length, 1)
  reads[0]!.answer({})
  await first
  assert.equal(reads.length, 2)
  reads[1]!.answer({})
  // A timer runs only after everything the answer set off.
  await new Promise((done) => setTimeout(done))
  assert.equal(reads.length, 2)
})

test('an unchanged answer redraws nothing, a changed one redraws once', async () => {
  const { panel, reads, reader } = mount(tabs('one'))
  const same = reader.request()
  reads[0]!.answer(tabs('one'))
  await same
  assert.equal(panel.draws, 0)
  const changed = reader.request()
  reads[1]!.answer(tabs('two'))
  await changed
  assert.equal(panel.draws, 1)
  assert.deepEqual(panel.tabs, tabs('two'))
})

test('a failed read clears the tabs and says why once, until a read succeeds', async () => {
  const { panel, reads, reader } = mount(tabs('one'))
  const first = reader.request()
  reads[0]!.fail(new Error('Orca refused'))
  await first
  assert.deepEqual(panel.tabs, {})
  assert.deepEqual(panel.told, ['Orca refused'])
  const second = reader.request()
  reads[1]!.fail(new Error('Orca refused again'))
  await second
  assert.deepEqual(panel.told, ['Orca refused'])
  assert.deepEqual(panel.cleared, [])
  const good = reader.request()
  reads[2]!.answer(tabs('one'))
  await good
  assert.deepEqual(panel.cleared, [1])
  assert.deepEqual(panel.tabs, tabs('one'))
  const later = reader.request()
  reads[3]!.fail(new Error('Orca broke'))
  await later
  assert.deepEqual(panel.told, ['Orca refused', 'Orca broke'])
})

test('every list is recorded, also an unchanged one, but a failed read records nothing', async () => {
  const { panel, reads, reader } = mount(tabs('one'))
  const same = reader.request()
  reads[0]!.answer(tabs('one'))
  await same
  assert.deepEqual(panel.recorded, [tabs('one')])
  const bad = reader.request()
  reads[1]!.fail(new Error('Orca refused'))
  await bad
  assert.deepEqual(panel.told, ['Orca refused'])
  assert.deepEqual(panel.recorded, [tabs('one')])
})

test('a rate_limited refusal keeps the tabs and says nothing', async () => {
  const { panel, reads, reader } = mount(tabs('one'))
  const refused = reader.request()
  reads[0]!.fail(Object.assign(new Error('too many panel requests'), { code: 'rate_limited' }))
  await refused
  assert.equal(panel.draws, 0)
  assert.deepEqual(panel.tabs, tabs('one'))
  assert.deepEqual(panel.told, [])
})

test('a read that ends after the switch went off changes nothing on screen', async () => {
  const { panel, reads, reader } = mount()
  const good = reader.request()
  panel.shown = false
  reads[0]!.answer(tabs('one'))
  await good
  assert.equal(panel.draws, 0)
  assert.deepEqual(panel.recorded, [])
  panel.shown = true
  const bad = reader.request()
  panel.shown = false
  reads[1]!.fail(new Error('Orca refused'))
  await bad
  assert.deepEqual(panel.told, [])
})

test('a poll reads when nothing is running, and queues nothing behind a slow read', async () => {
  const { reads, reader } = mount()
  const slow = reader.request()
  reader.poll()
  reads[0]!.answer({})
  await slow
  assert.equal(reads.length, 1)
  reader.poll()
  assert.equal(reads.length, 2)
})

test('the question before closing a terminal names what runs, when Orca can', () => {
  assert.match(terminalCloseNote(['Python', 'sleep']), /^Running: Python, sleep\. /)
  assert.match(terminalCloseNote([]), /^Stops everything running/)
})
