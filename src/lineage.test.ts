import { assert, test } from 'orca/testing'
import { descendantsOf, type LinkedWorkspace } from './lineage'

const at = (key: string, parentKey: string | null = null, hostId = 'local'): LinkedWorkspace => ({ key, parentKey, hostId })
const keysUnder = (root: LinkedWorkspace, others: LinkedWorkspace[]): string[] => descendantsOf(root, [root, ...others]).map(({ key }) => key)

test('descendants of any depth are found, a parent before its children, and nothing beside them', () => {
  const others = [at('grandchild', 'child'), at('child', 'root'), at('deepest', 'grandchild'), at('second', 'root'), at('stranger'), at('strange child', 'stranger')]
  assert.deepEqual(keysUnder(at('root'), others), ['child', 'second', 'grandchild', 'deepest'])
  assert.deepEqual(keysUnder(at('root', 'above'), [at('above')]), [])
})

test('a loop in the parent links ends, each workspace is found once and never the first one itself', () => {
  assert.deepEqual(keysUnder(at('a', 'c'), [at('b', 'a'), at('c', 'b')]), ['b', 'c'])
  assert.deepEqual(keysUnder(at('a'), [at('b', 'a'), at('b', 'a')]), ['b'])
  assert.deepEqual(keysUnder(at('a', 'a'), []), [])
})

test('a workspace on another host is left out, with what hangs under it', () => {
  const others = [at('near', 'root'), at('far', 'root', 'ssh:box'), at('under far', 'far')]
  assert.deepEqual(keysUnder(at('root'), others), ['near'])
  assert.deepEqual(keysUnder(at('root', null, 'ssh:box'), others), ['far'])
})
