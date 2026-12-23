import { assert, test } from 'orca/testing'
import { parseOrcaJsonError } from './run'

test('parseOrcaJsonError extracts error.message from stdout even on exit 0 or empty stderr', () => {
  const jsonErr = JSON.stringify({ ok: false, error: { message: 'Worktree has uncommitted changes' } })
  assert.equal(parseOrcaJsonError(jsonErr, '', new Error('Command failed'), 'fallback')?.message, 'Worktree has uncommitted changes')
  assert.equal(parseOrcaJsonError(jsonErr, '', null, 'fallback')?.message, 'Worktree has uncommitted changes')
  assert.equal(parseOrcaJsonError('{"ok":true}', '', null, 'fallback'), null)
  assert.equal(parseOrcaJsonError('', 'some stderr', new Error('Command failed'), 'fallback')?.message, 'some stderr')
})

test('parseOrcaJsonError skips a blank stderr, so a failure never has an empty reason', () => {
  assert.equal(parseOrcaJsonError('', '\n', new Error('Command failed'), 'fallback')?.message, 'Command failed')
})
