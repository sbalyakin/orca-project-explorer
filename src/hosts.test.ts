import { assert, test } from 'orca/testing'
import { parseHosts } from './hosts'
import { createPairedCache } from './paired'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

test('host names come keyed by their --host selector, the machine name first', () => {
  const stdout = JSON.stringify({
    ok: true,
    result: {
      hosts: [
        { kind: 'local', name: 'this machine', id: 'local', selector: '--host local', machineName: 'Mac' },
        { kind: 'ssh', name: 'orb', id: 'ssh-1', selector: '--host ssh:ssh-1' },
        { kind: 'ssh', name: '', id: 'ssh-2', selector: '--host ssh:ssh-2' },
        { kind: 'ssh', name: ' beta ', machineName: '', id: 'ssh-3', selector: '--host ssh:ssh-3' },
        { kind: 'ssh', name: 'x' },
        { kind: 'environment', name: 'Windows 11', id: 'win', selector: "--environment 'Windows 11'" },
        { kind: 'environment', name: 'invalid', selector: '--environment invalid' }
      ]
    }
  })
  assert.deepEqual(parseHosts(stdout), { local: 'Mac', 'ssh:ssh-1': 'orb', 'ssh:ssh-3': 'beta', 'runtime:win': 'Windows 11' })
  assert.equal(parseHosts('not json'), null)
  assert.equal(parseHosts('{"result":{}}'), null)
})

test('within the refresh interval only a previously unseen host starts another discovery', async () => {
  let calls = 0
  const read = createPairedCache(() => {}, async () => {
    calls++
    return { local: 'Mac' }
  }, undefined, () => 0)
  read(['local', 'ssh:x'])
  await tick()
  assert.deepEqual(read(['local', 'ssh:x']).names, { local: 'Mac' })
  assert.equal(calls, 1)
  read(['ssh:y'])
  assert.equal(calls, 2)
})

test('a failed CLI run is not remembered, but the CLI waits a minute before the next try', async () => {
  let calls = 0
  let clock = 0
  const read = createPairedCache(() => {}, async () => (++calls === 1 ? null : { 'ssh:x': 'orb' }), undefined, () => clock)
  read(['ssh:x'])
  await tick()
  clock = 59_999
  assert.equal(read(['ssh:x']).incomplete, true)
  assert.equal(calls, 1)
  clock = 60_000
  read(['ssh:x'])
  await tick()
  assert.deepEqual(read(['ssh:x']).names, { 'ssh:x': 'orb' })
  assert.equal(calls, 2)
})

test('loads at the same time share one CLI run', async () => {
  let calls = 0
  const read = createPairedCache(() => {}, async () => {
    calls++
    return null
  }, undefined, () => 0)
  read(['ssh:x'])
  read(['ssh:x'])
  read(['ssh:x'])
  await tick()
  read(['ssh:x'])
  assert.equal(calls, 1)
})
