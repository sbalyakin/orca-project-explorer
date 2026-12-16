import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import * as main from './worker'

const project = { id: 'p1', name: 'app', kind: 'git', hostId: 'local', path: '/Users/me/Space/app' }
const workspace = { id: 'w1', kind: 'worktree', name: 'main', project: 'app', projectId: 'p1', path: project.path, branch: 'main', hostId: 'local' }

function host() {
  return mockHost({
    capabilities: ['workspace:read', 'workspace:write', 'terminal:send', 'storage:own'],
    results: {
      'project.list': { projects: [project], truncated: false },
      'workspace.list': { workspaces: [workspace], truncated: false },
      'terminal.create': { terminalId: 't1' },
      'terminal.focus': { focused: true },
      'workspace.open': { opened: true }
    }
  })
}

test('loads projects and workspaces as one tree', async () => {
  const worker = await mountWorker(main, { host: host() })
  const tree = await worker.request('tree.load')
  assert.equal(tree.nodes.length, 1)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('a terminal starts in the workspace and is brought to the front', async () => {
  const h = host()
  const worker = await mountWorker(main, { host: h })
  await worker.request('terminal.launch', { workspaceId: 'w1' })
  assert.deepEqual(h.callsOf('terminal.create'), [{ workspaceId: 'w1' }])
  assert.deepEqual(h.callsOf('terminal.focus'), [{ terminalId: 't1' }])
  await worker.deactivate()
})

test('a rename passes the trimmed name to the host and refuses a blank one', async () => {
  const h = mockHost({ capabilities: ['workspace:write'], results: { 'workspace.rename': { name: 'docs' } } })
  const worker = await mountWorker(main, { host: h })
  assert.deepEqual(await worker.request('workspace.rename', { workspaceId: 'w1', name: '  docs ' }), { name: 'docs' })
  assert.deepEqual(h.callsOf('workspace.rename'), [{ workspaceId: 'w1', name: 'docs' }])
  await assert.rejects(() => worker.request('workspace.rename', { workspaceId: 'w1', name: '   ' }))
  await assert.rejects(() => worker.request('workspace.rename', { workspaceId: '', name: 'docs' }))
  await worker.deactivate()
})

test('models of an agent that cannot list them come back empty and unsupported', async () => {
  const worker = await mountWorker(main, { host: host() })
  const catalog = await worker.request('models.get', { agent: 'copilot' })
  assert.deepEqual(catalog, { agent: 'copilot', models: [], fetchedAt: 0, supported: false })
  await assert.rejects(() => worker.request('models.get', { agent: 'Bad Agent' }))
  await worker.deactivate()
})

test('refuses a request without a workspace id', async () => {
  const worker = await mountWorker(main, { host: host() })
  await assert.rejects(() => worker.request('workspace.open', { workspaceId: '' }))
  await worker.deactivate()
})

function titlesHost(agentLists: Record<string, unknown> = {}, firstPath = '/Users/me/app/') {
  const calls: unknown[] = []
  const api = {
    host: {
      call: async (method: string, params: { workspaceId?: string }) => {
        if (method === 'workspace.list') {
          return { workspaces: [{ id: 'w1', path: firstPath }, { id: 'w2', path: '/Users/me/other' }] }
        }
        calls.push(params)
        return agentLists[params.workspaceId ?? ''] ?? { agents: [] }
      }
    }
  }
  return { orca: api as unknown as OrcaWorkerApi, calls }
}

test('titles come from the CLI by folder path, with a trailing slash ignored', async () => {
  const { orca, calls } = titlesHost()
  const agents = [{ path: '/Users/me/app', title: 'Fix tests', message: 'Done.', updatedAt: 1 }]
  assert.deepEqual(await main.loadTitles(orca, async () => agents), { w1: { title: 'Fix tests', message: 'Done.', messageAt: 1 } })
  assert.deepEqual(calls, [])
})

test('without the CLI, titles come from agents.list per workspace', async () => {
  const { orca } = titlesHost({ w2: { agents: [{ title: 'Review PR', task: null }] } })
  assert.deepEqual(await main.loadTitles(orca, async () => null), { w2: { title: 'Review PR' } })
})

test('a workspace path through a symlink matches the real folder the CLI reports', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'titles-'))
  try {
    const real = join(dir, 'real')
    const link = join(dir, 'link')
    await mkdir(real)
    await symlink(real, link)
    const { orca } = titlesHost({}, link)
    const agents = [{ path: await realpath(real), title: 'Fix tests', updatedAt: 1 }]
    assert.deepEqual(await main.loadTitles(orca, async () => agents), { w1: { title: 'Fix tests' } })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('two folder workspaces on one folder keep their own agents, told apart by the ::workspace: suffix', async () => {
  const api = {
    host: {
      call: async () => ({
        workspaces: [
          { id: 'r1::/Users/me/hacks', path: '/Users/me/hacks' },
          { id: 'r1::/Users/me/hacks::workspace:abc', path: '/Users/me/hacks' }
        ]
      })
    }
  }
  const agents = [
    { path: '/Users/me/hacks::workspace:abc', title: 'MMM chat', message: 'Hi', updatedAt: 2 },
    { path: '/Users/me/hacks', title: 'main chat', updatedAt: 1 }
  ]
  assert.deepEqual(await main.loadTitles(api as unknown as OrcaWorkerApi, async () => agents), {
    'r1::/Users/me/hacks': { title: 'main chat' },
    'r1::/Users/me/hacks::workspace:abc': { title: 'MMM chat', message: 'Hi', messageAt: 2 }
  })
})

test('a project on another host carries its host, and the tree names the hosts', async () => {
  const remote = { id: 'p2', name: 'api', kind: 'git', hostId: 'ssh:s1', path: '/home/me/api' }
  const remoteWs = { ...workspace, id: 'w2', project: 'api', projectId: 'p2', path: remote.path, hostId: 'ssh:s1' }
  const api = {
    host: {
      call: async (method: string) =>
        method === 'project.list' ? { projects: [project, remote] } : { workspaces: [workspace, remoteWs] }
    }
  }
  const orca = api as unknown as OrcaWorkerApi
  const tree = await main.loadTree(orca, () => new Map(), (ids = []) => ({
    names: Object.fromEntries(ids.map((id) => [id, `name of ${id}`])), servers: new Map(), incomplete: false
  }))
  assert.deepEqual(tree.hosts, { local: 'name of local', 'ssh:s1': 'name of ssh:s1' })
  const hosts = tree.nodes.flatMap(function walk(node): (string | undefined)[] {
    return node.kind === 'workspace' ? [node.host] : node.children.flatMap(walk)
  })
  assert.deepEqual(hosts.sort(), ['ssh:s1', undefined])
})

test('hidden projects do not introduce hosts when discovering paired servers', async () => {
  const api = {
    host: {
      call: async (method: string) =>
        method === 'project.list'
          ? { projects: [project, { ...project, id: 'p2', hostId: undefined }, { ...project, id: 'p3', hostId: 'ssh:s1', hidden: true }] }
          : { workspaces: [workspace] }
    }
  }
  const tree = await main.loadTree(api as unknown as OrcaWorkerApi, () => new Map(), (ids) => {
    assert.deepEqual(ids, ['local'])
    return { names: {}, servers: new Map(), incomplete: false }
  })
  assert.equal(tree.hosts, undefined)
})
