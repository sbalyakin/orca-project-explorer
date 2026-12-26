import { assert, test } from 'orca/testing'
import { descendantsOf, parentsFor, type LinkedWorkspace } from './lineage'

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

const parentKeys = (child: LinkedWorkspace, others: LinkedWorkspace[]): string[] => parentsFor(child, [child, ...others]).map(({ key }) => key)

test('a parent can be any workspace but the child itself and its descendants, its present parent and folder workspaces too', () => {
  const others = [at('above'), at('beside', 'above'), at('below', 'child'), at('deeper', 'below'), at('folder:f1')]
  assert.deepEqual(parentKeys(at('child', 'above'), others), ['above', 'beside', 'folder:f1'])
  assert.deepEqual(parentKeys(at('child'), []), [])
})

test('no workspace of a loop the child is in can be its parent', () => {
  assert.deepEqual(parentKeys(at('a', 'c'), [at('b', 'a'), at('c', 'b'), at('free')]), ['free'])
})

test('a workspace on another host cannot be a parent, nor can what hangs under the child through one', () => {
  const others = [at('far', 'child', 'ssh:box'), at('under far', 'far'), at('stranger', null, 'ssh:box'), at('near')]
  assert.deepEqual(parentKeys(at('child'), others), ['near'])
})

test('an archived workspace cannot be a parent', () => {
  assert.deepEqual(parentKeys(at('child'), [{ ...at('old'), archived: true }, at('near')]), ['near'])
})
