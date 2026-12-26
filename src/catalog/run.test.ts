import { assert, test } from 'orca/testing'
import { endedError, OrcaRefusal, parseOrcaJsonError, runOrca } from './run'

/** Runs a shell script in place of `orca`; answers its output or the error it rejects with. */
function runScript(script: string, timeoutMs?: number): Promise<string | Error> {
  return runOrca(['-c', script], 'fallback', timeoutMs, '/bin/sh').catch((error: Error) => error)
}

test('runOrca answers an output over 1 MB whole', async () => {
  const output = await runScript("head -c 2000000 /dev/zero | tr '\\0' x")
  assert.equal(typeof output === 'string' ? output.length : output.message, 2_000_000)
})

test('runOrca stops a command at the time limit it is given', async () => {
  // Without the limit the script ends by itself, which is no error.
  const error = await runScript('exec sleep 3', 200)
  assert.ok(error instanceof Error, String(error))
  assert.equal(endedError(error, 200).message, 'timed out after 0.2 s')
})

test('a long command that fails without a word ends with its exit code, not with its own arguments', async () => {
  const error = await runScript(`exit 3 # ${'comment '.repeat(80)}`)
  assert.ok(error instanceof Error, String(error))
  assert.equal(endedError(error, 200).message, 'the orca command ended with exit code 3')
})

test('runOrca rejects with the message and code of ok: false from a command that exits with 1', async () => {
  const error = await runScript(`echo '{"ok":false,"error":{"code":"model_catalog_timeout","message":"Try again."}}'; exit 1`)
  assert.ok(error instanceof OrcaRefusal, String(error))
  assert.deepEqual([error.message, error.code], ['Try again.', 'model_catalog_timeout'])
})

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
