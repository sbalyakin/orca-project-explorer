import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { createPairedCache, createPairedWorkspace, pairedCreateArgs, pairedProjects, pairedTarget } from './paired'
import { launchArgs } from './launch'
import { loadTree } from './worker'
import { projectsOf } from './panel/rows'
import { splitByHost } from './panel/hosts'
import { buildHiddenSection, hasRowActions } from './panel/hidden'
import { isPairedWorkspace } from './types'

const repo = { id: 'p', path: 'C:\\Users\\me', displayName: '~', kind: 'folder' }
const ws = { id: 'w', repoId: 'p', hostId: 'local', path: repo.path, displayName: '~', branch: '', isMainWorktree: true }
const names = { local: 'Mac', 'ssh:a': 'SSH', 'runtime:win': 'Windows 11', 'runtime:slow': 'Slow' }
const local = {
  host: {
    call: async (method: string) => method === 'project.list'
      ? { projects: [{ id: 'p', name: 'App', path: '/app', hostId: 'local' }] }
      : { workspaces: [{ id: 'w', projectId: 'p', name: 'App', path: '/app', branch: null }] }
  }
} as unknown as OrcaWorkerApi
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

test('a paired folder appears beside the local tree before a slow server answers, even with identical ids', async () => {
  const queried: string[] = []
  let changes = 0
  let fail!: (error: Error) => void
  const slow = new Promise<ReturnType<typeof pairedProjects>>((_, reject) => { fail = reject })
  const paired = createPairedCache(() => { changes++ }, async () => names, async (id) => {
    queried.push(id)
    return id === 'slow' ? slow : pairedProjects(id, { repos: [repo] }, { worktrees: [ws] })
  })
  const load = () => loadTree(local, () => new Map(), paired)
  const first = await load()
  assert.equal(projectsOf(first.nodes).length, 1)
  assert.equal(first.remoteIncomplete, true)
  await tick()
  assert.equal(changes > 0, true)
  const tree = await load()
  assert.deepEqual(queried.sort(), ['slow', 'win'])
  assert.deepEqual(tree.hosts, { local: 'Mac', 'runtime:win': 'Windows 11' })
  const sections = splitByHost(tree.nodes, { names: tree.hosts!, hidden: [] })
  assert.deepEqual(sections.map((s) => s.label), ['Mac', 'Windows 11'])
  assert.equal(sections[1].children[0].label, 'C:/Users')
  const [app, home] = projectsOf(sections)
  assert.equal(app.workspaceId, 'w')
  assert.equal(isPairedWorkspace(app), false)
  assert.equal(home.label, '~')
  assert.equal(isPairedWorkspace(home), true)
  assert.equal(home.pairedGit, undefined)
  assert.throws(() => pairedCreateArgs(pairedTarget(paired(), home.workspaceId), 'topic'))
  fail(new Error('offline'))
  await tick()
  assert.equal((await load()).remoteIncomplete, true)
  assert.equal(queried.length, 2)
})

test('failed refresh keeps the last tree; recovery and unpairing update it without a reload loop', async () => {
  let now = 0
  let changes = 0
  let runs = 0
  const paired = createPairedCache(() => { changes++ }, async (): Promise<Record<string, string>> => now < 180_000 ? { 'runtime:win': 'Windows' } : {}, async (id) => {
    runs++
    if (now === 60_000) throw new Error('timeout')
    return pairedProjects(id, { repos: [repo] }, { worktrees: [ws] })
  }, () => now)
  const load = () => loadTree(local, () => new Map(), paired)
  await load()
  await tick()
  const complete = await load()
  assert.equal(complete.remoteIncomplete, undefined)
  assert.equal(projectsOf(complete.nodes).length, 2)
  const before = changes
  await tick()
  assert.equal(runs, 1)
  assert.equal(changes, before)
  now = 60_000
  await load()
  await tick()
  assert.deepEqual((await load()).nodes, complete.nodes)
  now = 120_000
  await load()
  await tick()
  assert.deepEqual(await load(), complete)
  now = 180_000
  await load()
  await tick()
  assert.equal(projectsOf((await load()).nodes).length, 1)
})

test('server commands preserve Windows selectors, scope launches and create by repo, not workspace', async () => {
  const raw = `p::${repo.path}`
  const workspaceId = `paired:win:${raw}`
  let loads = 0
  const cache = createPairedCache(() => {}, async () => ({ 'runtime:win': 'Windows' }), async (id) => {
    loads++
    return pairedProjects(id, { repos: [{ ...repo, kind: 'git' }] }, { worktrees: [{ ...ws, id: raw }] })
  })
  const target = await cache.target(workspaceId)
  assert.deepEqual(target.workspace, ['--environment', 'win', '--worktree', `id:${raw}`])
  const launch = { workspaceId, agent: 'pi', model: 'm' }
  assert.deepEqual(launchArgs(launch, target.workspace), ['agent', 'launch', '--agent', 'pi', ...target.workspace, '--focus', '--json', '--model', 'm'])
  assert.deepEqual(pairedCreateArgs(target, ' topic '), ['worktree', 'create', '--environment', 'win', '--repo', 'id:p', '--name', 'topic', '--no-parent', '--json'])
  assert.throws(() => launchArgs(launch))
  assert.throws(() => pairedTarget(cache(), `paired:other:${raw}`))
  assert.throws(() => pairedCreateArgs(target, '  '))
  cache([], true)
  await tick()
  assert.equal(loads, 2)
})

test('failed create during refresh queues another read and accounts for cold startup', async () => {
  let loads = 0
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  const cache = createPairedCache(() => {}, async () => ({ 'runtime:win': 'Windows' }), async (id) => {
    if (++loads === 2) await pending
    return pairedProjects(id, { repos: [{ ...repo, kind: 'git' }] }, { worktrees: [ws] })
  })
  await cache.target('paired:win:w')
  cache([], true)
  await tick()
  let timeout: number | undefined
  const signal = new AbortController().signal
  await assert.rejects(() => createPairedWorkspace(cache, 'paired:win:w', 'topic', signal, async (_, options) => {
    timeout = options.timeoutMs
    throw new Error('lost connection')
  }, Date.now() - 10_000), /lost connection/)
  assert.equal(timeout !== undefined && timeout > 0 && timeout <= 105_000, true)
  assert.equal(loads, 2)
  release()
  await tick()
  assert.equal(loads, 3)
  let started = false
  await assert.rejects(() => createPairedWorkspace(cache, 'paired:win:w', 'topic', signal, async () => {
    started = true
  }, Date.now() - 120_000))
  assert.equal(started, false)
})

test('paired git worktrees keep their names, branches and server scope; hidden and archived rows stay out', async () => {
  const paired = createPairedCache(() => {}, async () => ({ 'runtime:win': 'Windows' }), async (id) => pairedProjects(id,
    { repos: [{ ...repo, kind: 'git' }, { ...repo, id: 'other', hiddenAt: 10 }] },
    { worktrees: [ws, { ...ws, id: 'hidden', repoId: 'other' }, { ...ws, id: 'old', isArchived: true },
      { ...ws, id: 'linked', displayName: 'Fix', path: '/other', branch: 'refs/heads/topic', isMainWorktree: false, isUnread: true }] }
  ))
  paired()
  await tick()
  const tree = await loadTree(local, () => new Map(), paired)
  const projects = projectsOf(tree.nodes).filter((node) => node.host)
  assert.equal(projects.length, 1)
  assert.equal(projects[0].pairedGit, true)
  assert.deepEqual(projects[0].children.map((node) => node.kind === 'workspace' && [node.label, node.detail, isPairedWorkspace(node)]),
    [['~', undefined, true], ['Fix', 'topic', true]])
  const hidden = buildHiddenSection(tree.nodes, [projects[0].key])!
  assert.equal(hasRowActions(hidden.children[0]), true)
  assert.deepEqual(hidden.children[0].children.map(hasRowActions), [true, true])
  assert.deepEqual(projects[0].children.map(hasRowActions), [true, true])
  assert.throws(() => pairedProjects('win', { repos: [repo] }, { worktrees: [], truncated: true }))
  assert.throws(() => pairedProjects('win', {}, {}))
})
