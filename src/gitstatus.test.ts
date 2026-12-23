import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { createGitStatus, parseStatus, type GitStatus } from './gitstatus'

test('each path gets one mark, the strongest; a rename skips its old name', () => {
  const out = ['MM m', 'A  a', '?? u', 'R  new', 'README.md', 'AD d', 'UU c', 'AM am', ''].join('\0')
  assert.deepEqual([...parseStatus(out)], [['m', 'M'], ['a', 'A'], ['u', 'U'], ['new', 'R'], ['d', 'D'], ['c', 'M'], ['am', 'M']])
})

test('a conflict counts as modified, unless both sides deleted the file', () => {
  const out = ['AU au', 'UA ua', 'AA aa', 'DU du', 'UD ud', 'DD dd', 'UU uu', ''].join('\0')
  assert.deepEqual([...parseStatus(out)], [['au', 'M'], ['ua', 'M'], ['aa', 'M'], ['du', 'M'], ['ud', 'M'], ['dd', 'D'], ['uu', 'M']])
})

test('git is asked once, about the open files only; without any it is not asked', async () => {
  const asked: (readonly string[])[] = []
  const status = createGitStatus(async (_root, paths) => (asked.push(paths), ' M a\0?? b\0'))
  assert.deepEqual([...(await status('w', '/r', ['a', 'b', 'x', '../out', '/abs']))], [['a', 'M'], ['b', 'U']])
  assert.deepEqual(asked, [['a', 'b', 'x']])
  assert.equal((await status('w', '/r', [])).size, 0)
  assert.equal((await status('w', '/r', ['../out'])).size, 0)
  assert.equal(asked.length, 1)
})

test('a name in NFD finds the NFC name git reports', async () => {
  const status = createGitStatus(async () => ' M caf\u00e9.ts\0')
  assert.equal((await status('w', '/r', ['cafe\u0301.ts'])).get('cafe\u0301.ts'), 'M')
})

test('a slow git does not hold up the read; its marks come with a later one, and it is not started twice', async () => {
  let runs = 0
  let answer = (_out: string): void => {}
  const status = createGitStatus(() => (runs++, new Promise((done) => (answer = done))))
  assert.equal((await status('w', '/r', ['a'])).size, 0)
  assert.equal((await status('w', '/r', ['a'])).size, 0)
  assert.equal(runs, 1)
  const next = status('w', '/r', ['a'])
  answer(' M a\0')
  assert.equal((await next).get('a'), 'M')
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
    // Git may need longer than one read waits.
    const settled = async (read: GitStatus, folder: string) => {
      const ask = () => read(folder, folder, ['README.md', 'pkg/README.md'])
      for (let i = 0; i < 20 && (await ask()).size === 0 && folder === root; i++);
      return ask()
    }
    assert.deepEqual([...(await settled(status, root))], [['README.md', 'U'], ['pkg/README.md', 'U']])
    // The second path would be `pkg/pkg/README.md` of the repository.
    assert.equal((await settled(status, pkg)).size, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the slower git was, the longer the pause; a file just opened skips it, but not after the time limit', async () => {
  const { now } = Date
  const { warn } = console
  const warnings: unknown[] = []
  let time = 1_000_000
  Date.now = () => time
  console.warn = (message: unknown) => void warnings.push(message)
  try {
    let runs = 0
    let takes = 250
    let error: object | null = null
    const status = createGitStatus(async () => {
      runs++
      time += takes
      if (error) throw Object.assign(new Error('failed'), error)
      return ' M a\0'
    })
    const runsAfter = async (wait: number, paths: string[]) => {
      time += wait
      const before = runs
      await status('w', '/r', paths)
      return runs - before
    }
    assert.equal(await runsAfter(0, ['a']), 1)
    assert.equal(await runsAfter(9_999, ['a']), 0)
    assert.equal(await runsAfter(1, ['a']), 1)
    assert.equal(await runsAfter(0, ['a', 'b']), 1)

    takes = 10_000
    error = { killed: true }
    assert.equal(await runsAfter(10_000, ['a']), 1)
    assert.equal((await status('w', '/r', ['a'])).size, 0)
    assert.equal(await runsAfter(299_999, ['a', 'c']), 0)
    assert.equal(await runsAfter(1, ['a']), 1)
    assert.equal(warnings.length, 1)

    takes = 10
    error = { killed: false, code: 128 }
    assert.equal(await runsAfter(300_000, ['a']), 1)
    assert.equal(await runsAfter(3_000, ['a']), 1)
    assert.equal(warnings.length, 1)
  } finally {
    Date.now = now
    console.warn = warn
  }
})
