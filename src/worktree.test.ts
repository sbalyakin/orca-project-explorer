import { assert, test } from 'orca/testing'
import { deleteFailureText, deleteWorktreeArgs, parseOrcaJsonError, setUnreadArgs, worktreeSelector } from './worktree'

test('worktreeSelector keeps identity: and folder: ids and prefixes raw ids with id:', () => {
  assert.equal(worktreeSelector('identity:wt2:local:abc'), 'identity:wt2:local:abc')
  assert.equal(worktreeSelector('folder:f1'), 'folder:f1')
  assert.equal(worktreeSelector('r1::/Users/me/hacks'), 'id:r1::/Users/me/hacks')
  assert.equal(worktreeSelector('r1::/Users/me/hacks::workspace:w1'), 'id:r1::/Users/me/hacks::workspace:w1')
})

test('setUnreadArgs builds the CLI flags for --read and --unread', () => {
  assert.deepEqual(setUnreadArgs('identity:wt2:local:abc', false), [
    'worktree', 'set', '--worktree', 'identity:wt2:local:abc', '--read', '--json'
  ])
  assert.deepEqual(setUnreadArgs('r1::/Users/me/app', true), [
    'worktree', 'set', '--worktree', 'id:r1::/Users/me/app', '--unread', '--json'
  ])
})

test('deleteWorktreeArgs builds the CLI flags for worktree rm', () => {
  assert.deepEqual(deleteWorktreeArgs('identity:wt2:local:abc'), [
    'worktree', 'rm', '--worktree', 'identity:wt2:local:abc', '--json'
  ])
  assert.deepEqual(deleteWorktreeArgs('r1::/Users/me/hacks::workspace:w1'), [
    'worktree', 'rm', '--worktree', 'id:r1::/Users/me/hacks::workspace:w1', '--json'
  ])
  assert.deepEqual(deleteWorktreeArgs('identity:x', true), ['worktree', 'rm', '--worktree', 'identity:x', '--force', '--json'])
})

test('deleteFailureText rewords the changed-files refusal and passes other errors through', () => {
  // Exact text of `orca worktree rm --json` on a worktree with one edit and one new file (2026-12-09).
  const dirty = 'Failed to delete worktree at /Users/me/ws/a.b. M README.md\n?? new.txt'
  assert.equal(deleteFailureText(dirty), 'It has changed files. Use Force Delete to delete it anyway.\nM README.md\n?? new.txt')
  assert.equal(deleteFailureText('Failed to delete worktree at /x. fatal: locked'), 'Failed to delete worktree at /x. fatal: locked')
  assert.match(deleteFailureText('Failed to delete worktree at /x. M  staged.ts\nMM both.ts\n T link.ts'), /^It has changed files/)
  assert.equal(deleteFailureText('boom'), 'boom')
})

test('parseOrcaJsonError extracts error.message from stdout even on exit 0 or empty stderr', () => {
  const jsonErr = JSON.stringify({ ok: false, error: { message: 'Worktree has uncommitted changes' } })
  assert.equal(parseOrcaJsonError(jsonErr, '', new Error('Command failed'), 'fallback'), 'Worktree has uncommitted changes')
  assert.equal(parseOrcaJsonError(jsonErr, '', null, 'fallback'), 'Worktree has uncommitted changes')
  assert.equal(parseOrcaJsonError('{"ok":true}', '', null, 'fallback'), null)
  assert.equal(parseOrcaJsonError('', 'some stderr', new Error('Command failed'), 'fallback'), 'some stderr')
})
