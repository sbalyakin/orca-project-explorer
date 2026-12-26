import { assert, test } from 'orca/testing'
import type { TabKind, TreeNode, WorkspaceNode, WorkspaceTabs } from '../types'
import { hasOpen, tabReader, terminalCloseNote } from './tab-rows'

const tabs = (title: string): WorkspaceTabs => ({ w1: [{ kind: 'terminal', id: 't1', worktree: 'r1::/w1', title }] })

/** A panel with `Tabs` on, whose reads end only when the test answers them. */
function mount(onScreen: WorkspaceTabs = {}) {
  const panel = { shown: true, tabs: onScreen, recorded: [] as WorkspaceTabs[], draws: 0, footerTaken: false, told: [] as string[], cleared: [] as number[] }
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
    tell: (error) => {
      const message = panel.told.push((error as Error).message)
      return panel.footerTaken ? null : message
    },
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

test('a reason that could not be shown is told again at the next failed read, then no more', async () => {
  const { panel, reads, reader } = mount(tabs('one'))
  panel.footerTaken = true
  const first = reader.request()
  reads[0]!.fail(new Error('first'))
  await first
  assert.deepEqual(panel.told, ['first'])
  panel.footerTaken = false
  const second = reader.request()
  reads[1]!.fail(new Error('second'))
  await second
  assert.deepEqual(panel.told, ['first', 'second'])
  const third = reader.request()
  reads[2]!.fail(new Error('third'))
  await third
  assert.deepEqual(panel.told, ['first', 'second'])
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

const pair = (active: string): WorkspaceTabs => ({
  w1: ['a', 'b'].map((id) => ({ kind: 'file', id, worktree: 'r1::/w1', title: id, ...(id === active ? { active: true as const } : {}) }))
})
const activeIds = (tabs: WorkspaceTabs) => tabs.w1!.filter((tab) => tab.active).map((tab) => tab.id)

test('a pressed tab is active at once, and an older list does not take that back', async () => {
  const { panel, reads, reader } = mount(pair('a'))
  const stale = reader.request()
  let opened = (): void => {}
  const now = performance.now
  const base = performance.now()
  const opening = reader.open('w1', 'b', () => new Promise<void>((done) => (opened = done)))
  assert.deepEqual(activeIds(panel.tabs), ['b'])
  try {
    // Orca is slow to open the tab; the hold counts from its answer, not from the press.
    performance.now = () => base + 3000
    opened()
    await opening
    reads[0]!.answer(pair('a'))
    await stale
    assert.deepEqual(activeIds(panel.tabs), ['b'])
    // Orca's list may lag behind the open for a while.
    performance.now = () => base + 4500
    const lagging = reader.request()
    reads[1]!.answer(pair('a'))
    await lagging
    assert.deepEqual(activeIds(panel.tabs), ['b'])
    // Later, a tab switched in Orca itself shows again.
    performance.now = () => base + 5500
    const later = reader.request()
    reads[2]!.answer(pair('a'))
    await later
    assert.deepEqual(activeIds(panel.tabs), ['a'])
  } finally {
    performance.now = now
  }
})

test('a list read from before the open does not take the mark back, however late it ends', async () => {
  const { panel, reads, reader } = mount(pair('a'))
  const stale = reader.request()
  await reader.open('w1', 'b', () => Promise.resolve())
  const now = performance.now
  const late = performance.now() + 2500
  performance.now = () => late
  try {
    reads[0]!.answer(pair('a'))
    await stale
  } finally {
    performance.now = now
  }
  assert.deepEqual(activeIds(panel.tabs), ['b'])
})

test('a tab Orca could not open loses its mark at the next read', async () => {
  const { panel, reads, reader } = mount(pair('a'))
  await assert.rejects(reader.open('w1', 'b', () => Promise.reject(new Error('tab_not_found'))))
  const read = reader.request()
  reads[0]!.answer(pair('a'))
  await read
  assert.deepEqual(activeIds(panel.tabs), ['a'])
})

test('a workspace has something open with a live terminal, a chat or a page, not with a file or a terminal already asleep', () => {
  const node = (workspaceId: string, rest: Partial<WorkspaceNode> = {}): WorkspaceNode => ({ kind: 'workspace', key: workspaceId, workspaceId, label: workspaceId, linked: true, attention: 'none', children: [], ...rest })
  // The row of a project that only folds has the id of its main checkout, but not always its terminals.
  const nodes: TreeNode[] = [{ kind: 'group', key: 'g', label: 'g', children: [node('main', { linked: false, children: [node('main', { terminals: 1 }), node('quiet')] })] }]
  const tab = (kind: TabKind) => ({ quiet: [{ kind, id: 't', worktree: 'w', title: 't', ...(kind === 'terminal' ? { terminal: 'term_1' } : {}) }] })
  assert.equal(hasOpen('main', nodes, {}), true)
  assert.equal(hasOpen('quiet', nodes, {}), false)
  assert.deepEqual((['chat', 'browser', 'file', 'terminal'] as const).map((kind) => hasOpen('quiet', nodes, tab(kind))), [true, true, false, false])
  // What the panel cannot see may be open.
  assert.equal(hasOpen('quiet', nodes, null), true)
  assert.equal(hasOpen('not in the tree', nodes, {}), true)
})

test('the question before closing a terminal names what runs, when Orca can', () => {
  assert.match(terminalCloseNote(['Python', 'sleep']), /^Running: Python, sleep\. /)
  assert.match(terminalCloseNote([]), /^Stops everything running/)
})
