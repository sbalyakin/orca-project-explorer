import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import type { OrcaLink } from './orca-link'
import type { ProjectTree } from './types'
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

test('a status read follows Orca from unread to working, keeps the icons and starts no CLI', async () => {
  let unread = true
  const calls: string[] = []
  const link: OrcaLink = {
    runtime: async (method) => void calls.push(method),
    cli: async (args) => void calls.push(args.join(' ')),
    agentList: async () => (calls.push('agent list'), null),
    projectLooks: async () => (calls.push('project list'), new Map([['p1', { color: '#123456' }]]))
  }
  const h = mockHost({
    capabilities: ['workspace:read', 'storage:own'],
    results: {
      'project.list': { projects: [project], truncated: false },
      'workspace.list': () => ({ workspaces: [{ ...workspace, status: { state: unread ? 'done' : 'working', unread, terminalCount: 1, lastActivityAt: 1000 } }], truncated: false })
    }
  })
  const worker = await mountWorker({ default: (orca) => main.activateWith(orca, link, () => null) }, { host: h })
  const marks = ({ nodes }: ProjectTree) => {
    const node = nodes[0]!.children[0]!
    return node.kind === 'workspace' ? [node.attention, node.unread, node.color] : []
  }
  assert.deepEqual(marks(await worker.request('tree.load')), ['unread', true, undefined])
  assert.deepEqual(calls, ['project list'])
  unread = false
  assert.deepEqual(marks(await worker.request('tree.status')), ['working', undefined, '#123456'])
  assert.deepEqual(calls, ['project list'])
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
