import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { revealFile } from './reveal'
import type { WorkspaceTab } from './types'

test('only an existing file on this Mac is shown in Finder', async () => {
  const calls: unknown[] = []
  const reveal = (rest: Partial<WorkspaceTab>) =>
    revealFile({ kind: 'file', id: 'f', worktree: 'r::/x', title: 'a', ...rest }, async (...call) => void calls.push(call))
  await assert.rejects(() => reveal({ local: true }), /on this Mac/)
  await assert.rejects(() => reveal({ local: true, filePath: '-a' }), /on this Mac/)
  await assert.rejects(() => reveal({ filePath: tmpdir() }), /on this Mac/)
  await assert.rejects(() => reveal({ local: true, filePath: join(tmpdir(), 'no-such-file-here') }), /File not found/)
  assert.deepEqual(calls, [])
  await reveal({ local: true, filePath: tmpdir() })
  assert.deepEqual(calls, [['/usr/bin/open', ['-R', tmpdir()]]])
})
