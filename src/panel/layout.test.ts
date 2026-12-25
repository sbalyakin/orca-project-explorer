import { assert, test } from 'orca/testing'
import { glintTicks, rowLayout } from './layout'

test('padding grows by one indent per level', () => {
  assert.deepEqual([0, 1, 2, 3].map((depth) => rowLayout(depth).pad), [8, 28, 48, 68])
})

test('a row has one guide per ancestor, each one indent apart', () => {
  assert.deepEqual(rowLayout(0).guides, [])
  assert.deepEqual(rowLayout(3).guides, [16, 36, 56])
})

test('the glint pauses for the same time on a short name and a long one', () => {
  const pause = (width: number) => glintTicks(width) * 8.33 - width - 56
  assert.deepEqual([40, 118, 280].map((width) => Math.abs(pause(width) - 127) < 8.33), [true, true, true])
})
