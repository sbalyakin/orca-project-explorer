import { assert, test } from 'orca/testing'
import type { ProjectTree } from '../types'
import { signatureOf, treeReader } from './tree-reader'

const tree = (label: string): ProjectTree => ({ nodes: [{ kind: 'group', key: 'g', label, children: [] }] })

/** A visible panel whose reads end only when the test answers them. */
function mount(onScreen: ProjectTree) {
  const panel = { visible: true, tree: onScreen, draws: 0, withAgents: [] as boolean[], failures: [] as string[] }
  const reads: { timed: boolean; answer: (found: ProjectTree) => void; fail: (error: Error) => void }[] = []
  const reader = treeReader({
    canPoll: () => panel.visible,
    read: (timed) => new Promise((answer, fail) => reads.push({ timed, answer, fail })),
    prepare: (found, withAgents) => {
      panel.withAgents.push(withAgents)
      return found
    },
    current: () => signatureOf(panel.tree),
    draw: (found) => {
      panel.tree = found
      panel.draws++
    },
    fail: (error) => void panel.failures.push((error as Error).message)
  })
  return { panel, reads, reader }
}

test('a timed read starts only on a visible panel with no other read running', async () => {
  const { panel, reads, reader } = mount(tree('one'))
  // A read starts inside the call, so a poll that must not read is not awaited.
  panel.visible = false
  void reader.poll()
  assert.equal(reads.length, 0)
  panel.visible = true
  const first = reader.request()
  const second = reader.request()
  void reader.poll()
  assert.deepEqual(reads.map(({ timed }) => timed), [false, false])
  reads[1]!.answer(tree('one'))
  await second
  // The first read is still on its way.
  void reader.poll()
  assert.equal(reads.length, 2)
  reads[0]!.answer(tree('one'))
  await first
  const timed = reader.poll()
  assert.equal(reads.length, 3)
  assert.equal(reads[2]!.timed, true)
  void reader.poll()
  assert.equal(reads.length, 3)
  reads[2]!.answer(tree('one'))
  await timed
})

test('an older answer never replaces a newer one', async () => {
  const { panel, reads, reader } = mount(tree('one'))
  const timed = reader.poll()
  const full = reader.request()
  assert.equal(reads.length, 2)
  reads[1]!.answer(tree('newer'))
  await full
  reads[0]!.answer(tree('older'))
  await timed
  assert.deepEqual(panel.tree, tree('newer'))
  assert.equal(panel.draws, 1)
})

test('an early request leaves a running read alone, a request after the quiet time replaces it', async () => {
  const { panel, reads, reader } = mount(tree('one'))
  const first = reader.request(true)
  void reader.request(true)
  assert.equal(reads.length, 1)
  reads[0]!.answer(tree('two'))
  await first
  assert.deepEqual(panel.tree, tree('two'))
  const replaced = reader.request(true)
  const quiet = reader.request(false)
  assert.equal(reads.length, 3)
  reads[1]!.answer(tree('older'))
  await replaced
  assert.deepEqual(panel.tree, tree('two'))
  reads[2]!.answer(tree('three'))
  await quiet
  assert.deepEqual(panel.tree, tree('three'))
})

test('a timed and an early read leave the agent lists alone', async () => {
  const { panel, reads, reader } = mount(tree('one'))
  for (const start of [() => reader.poll(), () => reader.request(true), () => reader.request()]) {
    const read = start()
    reads.at(-1)!.answer(tree('one'))
    await read
  }
  assert.deepEqual(panel.withAgents, [false, false, true])
})

test('a timed read draws a changed answer once and an unchanged one not at all', async () => {
  const { panel, reads, reader } = mount(tree('one'))
  const same = reader.poll()
  reads[0]!.answer(tree('one'))
  await same
  assert.equal(panel.draws, 0)
  const changed = reader.poll()
  reads[1]!.answer(tree('two'))
  await changed
  assert.equal(panel.draws, 1)
  assert.deepEqual(panel.tree, tree('two'))
})

test('a failed timed read keeps the tree and says nothing, and the next tick asks again', async () => {
  const { panel, reads, reader } = mount(tree('one'))
  for (const error of [new Error('Orca broke'), Object.assign(new Error('too many panel requests'), { code: 'rate_limited' })]) {
    const failed = reader.poll()
    reads.at(-1)!.fail(error)
    await failed
  }
  assert.equal(reads.length, 2)
  assert.deepEqual(panel.failures, [])
  assert.equal(panel.draws, 0)
  const next = reader.poll()
  assert.equal(reads.length, 3)
  reads[2]!.answer(tree('two'))
  await next
  assert.deepEqual(panel.tree, tree('two'))
  const full = reader.request()
  reads[3]!.fail(new Error('Orca broke'))
  await full
  assert.deepEqual(panel.failures, ['Orca broke'])
})
