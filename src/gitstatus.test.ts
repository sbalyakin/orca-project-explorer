import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { createGitStatus, parseStatus } from './gitstatus'

test('each path gets one mark, the strongest; a rename skips its old name', () => {
  const out = ['MM m', 'A  a', '?? u', 'R  new', 'README.md', 'AD d', 'UU c', 'AM am', ''].join('\0')
  assert.deepEqual([...parseStatus(out)], [['m', 'M'], ['a', 'A'], ['u', 'U'], ['new', 'R'], ['d', 'D'], ['c', 'M'], ['am', 'M']])
})

test('a conflict counts as modified, unless both sides deleted the file', () => {
  const out = ['AU au', 'UA ua', 'AA aa', 'DU du', 'UD ud', 'DD dd', 'UU uu', ''].join('\0')
  assert.deepEqual([...parseStatus(out)], [['au', 'M'], ['ua', 'M'], ['aa', 'M'], ['du', 'M'], ['ud', 'M'], ['dd', 'D'], ['uu', 'M']])
})

test('a workspace is asked once for all its files', async () => {
  let runs = 0
  const status = createGitStatus(async () => (runs++, ' M a\0?? b\0'))
  assert.deepEqual(await Promise.all([status('/r', 'a'), status('/r', 'b'), status('/r', 'x')]), ['M', 'U', undefined])
  assert.equal(runs, 1)
})

test('a name in NFD finds the NFC name git reports', async () => {
  const status = createGitStatus(async () => ' M caf\u00e9.ts\0')
  assert.equal(await status('/r', 'cafe\u0301.ts'), 'M')
})

test('a folder inside a repository gets no marks, not those of the repository\'s files', async () => {
  // A commit hook may run the tests with these set, and git would then read another repository.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete process.env[name]
  const root = await mkdtemp(join(tmpdir(), 'gitstatus-'))
  try {
    await new Promise<void>((done, fail) => execFile('git', ['init', '-q', root], {}, (error) => (error ? fail(error) : done())))
    const pkg = join(root, 'pkg')
    await mkdir(pkg)
    await writeFile(join(root, 'README.md'), '')
    await writeFile(join(pkg, 'README.md'), '')
    const status = createGitStatus()
    assert.deepEqual([await status(root, 'README.md'), await status(root, 'pkg/README.md')], ['U', 'U'])
    // The second path would be `pkg/pkg/README.md` of the repository.
    assert.deepEqual([await status(pkg, 'README.md'), await status(pkg, 'pkg/README.md')], [undefined, undefined])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a repository too large to read is logged once and left alone for a minute; another failure is silent and asked again', async () => {
  const { now } = Date
  const { warn } = console
  const warnings: unknown[] = []
  let time = 1_000_000
  Date.now = () => time
  console.warn = (message: unknown) => void warnings.push(message)
  try {
    const cases: [string, object, number, number][] = [
      ['/slow', { killed: true }, 1, 1],
      ['/huge', { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }, 1, 1],
      ['/broken', { killed: false, code: 128 }, 2, 0]
    ]
    for (const [root, error, runsInMinute, logged] of cases) {
      let runs = 0
      // Each tab read has its own reader.
      const read = () => createGitStatus(async () => {
        runs++
        throw Object.assign(new Error('failed'), error)
      })(root, 'a')
      warnings.length = 0
      assert.equal(await read(), undefined)
      time += 59_000
      assert.equal(await read(), undefined)
      assert.equal(runs, runsInMinute, root)
      time += 1_000
      await read()
      assert.equal(runs, runsInMinute + 1, root)
      assert.equal(warnings.length, logged, root)
    }
  } finally {
    Date.now = now
    console.warn = warn
  }
})
