import { assert, test } from 'orca/testing'
import { retry } from './retry'

const refused = (message: string) => Object.assign(new Error(message), { code: 'rate_limited' })

test('retry returns the first success and waits only between failures', async () => {
  const waits: number[] = []
  let calls = 0
  const value = await retry(
    async () => {
      calls++
      if (calls < 3) throw refused('too many panel requests')
      return 'ok'
    },
    [10, 20, 30],
    async (ms) => void waits.push(ms)
  )
  assert.equal(value, 'ok')
  assert.equal(calls, 3)
  assert.deepEqual(waits, [10, 20])
})

test('retry rethrows the last error after every delay is used', async () => {
  let calls = 0
  await assert.rejects(
    retry(
      async () => {
        calls++
        throw refused(`fail ${calls}`)
      },
      [1, 1],
      async () => {}
    ),
    /fail 3/
  )
  assert.equal(calls, 3)
})

test('retry rethrows an error that is not a refusal after one call', async () => {
  let calls = 0
  let waits = 0
  await assert.rejects(
    retry(
      async () => {
        calls++
        throw new Error('storage broken')
      },
      [1, 1],
      async () => void waits++
    ),
    /storage broken/
  )
  assert.equal(calls, 1)
  assert.equal(waits, 0)
})
