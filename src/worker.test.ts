import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import type { OrcaLink } from './orca-link'
import type { AgentLaunch, ProjectTree } from './types'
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

/** Mounts the worker with its link to Orca replaced; `calls` records each `orca` command with its time limit (none: the runner's own). */
async function mountLinked(answer: (args: string[]) => string, h = host()) {
  const calls: [string[], number | undefined][] = []
  const link: OrcaLink = {
    runtime: async () => ({}),
    cli: async (args, _fallback, timeoutMs) => {
      calls.push([args, timeoutMs])
      return answer(args)
    }
  }
  const worker = await mountWorker({ default: (orca) => main.activateWith(orca, link, () => null) }, { host: h })
  return { worker, calls }
}

/** The answer of an `orca` that is missing or fails. */
function refuse(): string {
  throw new Error('orca said no')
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
    cli: async (args) => {
      calls.push(args.join(' '))
      return JSON.stringify({ result: { projects: [{ id: 'repo:p1', displayName: 'app', badgeColor: '#123456' }] } })
    }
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
  assert.deepEqual(calls, ['project list --json'])
  unread = false
  assert.deepEqual(marks(await worker.request('tree.status')), ['working', undefined, '#123456'])
  assert.deepEqual(calls, ['project list --json'])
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

test('installed agents and pane keys come from the CLI', async () => {
  const { worker, calls } = await mountLinked(() => JSON.stringify({ ok: true, result: { agents: [{ id: 'pi', name: 'Pi', paneKey: 't1:l1' }] } }))
  assert.deepEqual(await worker.request('agents.installed'), [{ id: 'pi', name: 'Pi' }])
  assert.deepEqual(await worker.request('agents.panes'), ['t1:l1'])
  assert.deepEqual(calls, [
    [['agent', 'installed', '--json'], 10_000],
    [['agent', 'list', '--json'], undefined]
  ])
  await worker.deactivate()
})

test('without the CLI the icons, agent texts, installed agents and pane keys fall back with no error', async () => {
  const h = mockHost({
    capabilities: ['workspace:read', 'agent:read', 'storage:own'],
    results: {
      'project.list': { projects: [project], truncated: false },
      'workspace.list': { workspaces: [workspace], truncated: false },
      'agents.list': { agents: [{ terminalId: 't1', title: 'Review PR', agent: 'pi', state: 'done', stateStartedAt: 1 }], truncated: false }
    }
  })
  const { worker, calls } = await mountLinked(refuse, h)
  assert.equal((await worker.request('tree.load')).looksPending, true)
  const tree = await worker.request('tree.status')
  assert.deepEqual([tree.looksPending, tree.nodes.length], [undefined, 1])
  assert.deepEqual(await worker.request('agents.text'), { texts: { w1: { title: 'Review PR' } }, agents: [] })
  assert.equal(await worker.request('agents.installed'), null)
  assert.equal(await worker.request('agents.panes'), null)
  assert.deepEqual(calls.map(([args]) => args.slice(0, 2).join(' ')), ['project list', 'agent list', 'agent installed', 'agent list'])
  await worker.deactivate()
})

test('a model listing asks the CLI for the agent and answers its models', async () => {
  const { worker, calls } = await mountLinked(() => JSON.stringify({ ok: true, result: { models: [{ id: 'opus', label: 'Opus' }] } }))
  const catalog = await worker.request('models.get', { agent: 'claude' })
  assert.deepEqual(calls, [[['agent', 'models', '--agent', 'claude', '--json'], 25_000]])
  assert.deepEqual(catalog.models, [{ id: 'opus', label: 'Opus', efforts: [] }])
  await worker.deactivate()
})

test('models of an agent that cannot list them come back empty and unsupported', async () => {
  const { worker, calls } = await mountLinked(refuse)
  const catalog = await worker.request('models.get', { agent: 'copilot' })
  assert.deepEqual(catalog, { agent: 'copilot', models: [], fetchedAt: 0, supported: false })
  await assert.rejects(() => worker.request('models.get', { agent: 'Bad Agent' }))
  assert.equal(calls.length, 1)
  await worker.deactivate()
})

test('an agent launch goes to the CLI with its options', async () => {
  const { worker, calls } = await mountLinked(() => '')
  await worker.request('agent.launch', { workspaceId: 'identity:w1', agent: 'codex', surface: 'chat', model: 'gpt-6-luna', effort: 'high', prompt: 'Fix it' })
  assert.deepEqual(calls, [[[
    'agent', 'launch', '--agent', 'codex', '--worktree', 'identity:w1', '--focus', '--json', '--surface', 'chat',
    '--model=gpt-6-luna', '--effort', 'high', '--prompt=Fix it'
  ], 60_000]])
  await worker.deactivate()
})

/** The arguments a launch of `pi` in `w1` adds to those every launch has. */
async function launchOptions(options: Partial<AgentLaunch>): Promise<string[]> {
  const { worker, calls } = await mountLinked(() => '')
  await worker.request('agent.launch', { workspaceId: 'identity:w1', agent: 'pi', ...options })
  await worker.deactivate()
  assert.equal(calls.length, 1)
  const [args] = calls[0]!
  const always = ['agent', 'launch', '--agent', 'pi', '--worktree', 'identity:w1', '--focus', '--json']
  assert.deepEqual(args.slice(0, always.length), always)
  return args.slice(always.length)
}

test('a prompt that starts with -- goes whole in one argument', async () => {
  assert.deepEqual(await launchOptions({ prompt: '--help me' }), ['--prompt=--help me'])
})

test('a prompt with line breaks, a list with dashes and = arrives unchanged', async () => {
  const prompt = 'Fix these:\n- a=b\n-- c\n\n--json\n'
  assert.deepEqual(await launchOptions({ prompt }), [`--prompt=${prompt}`])
})

test('a model id that starts with -- goes whole in one argument', async () => {
  assert.deepEqual(await launchOptions({ model: '--my-model' }), ['--model=--my-model'])
})

test('an empty prompt is left out of a launch', async () => {
  assert.deepEqual(await launchOptions({ prompt: '' }), [])
  assert.deepEqual(await launchOptions({ prompt: ' \n' }), [])
})

test('an effort is sent only together with a model', async () => {
  assert.deepEqual(await launchOptions({ effort: 'high' }), [])
  assert.deepEqual(await launchOptions({ model: 'opus', effort: 'high' }), ['--model=opus', '--effort', 'high'])
})

test('a deletion goes to the CLI, forced only when asked', async () => {
  const { worker, calls } = await mountLinked(() => '')
  await worker.request('workspace.delete', { workspaceId: 'r1::/Users/me/hacks', force: false })
  await worker.request('workspace.delete', { workspaceId: 'identity:w1', force: true })
  assert.deepEqual(calls, [
    [['worktree', 'rm', '--worktree', 'id:r1::/Users/me/hacks', '--json'], undefined],
    [['worktree', 'rm', '--worktree', 'identity:w1', '--force', '--json'], undefined]
  ])
  await worker.deactivate()
})

test('marking read or unread goes to the CLI', async () => {
  const { worker, calls } = await mountLinked(() => '')
  await worker.request('workspace.setUnread', { workspaceId: 'identity:w1', unread: true })
  await worker.request('workspace.setUnread', { workspaceId: 'identity:w1', unread: false })
  assert.deepEqual(calls, [
    [['worktree', 'set', '--worktree', 'identity:w1', '--unread', '--json'], undefined],
    [['worktree', 'set', '--worktree', 'identity:w1', '--read', '--json'], undefined]
  ])
  await worker.deactivate()
})

/** Runs `body` in an empty home folder, so the person's own Orca shortcuts are not read. */
async function withEmptyHome(body: () => Promise<void>) {
  const before = process.env.HOME
  const home = await mkdtemp(join(tmpdir(), 'home-'))
  process.env.HOME = home
  try {
    await body()
  } finally {
    if (before === undefined) delete process.env.HOME
    else process.env.HOME = before
    await rm(home, { recursive: true, force: true })
  }
}

test('the create-worktree shortcut goes to the CLI', () => withEmptyHome(async () => {
  const { worker, calls } = await mountLinked(() => '')
  await worker.request('worktree.new', {})
  assert.deepEqual(calls, [[['computer', 'hotkey', '--app', 'com.stablyai.orca', '--key', 'CmdOrCtrl+N', '--no-screenshot', '--json'], 20_000]])
  await worker.deactivate()
}))

test('what the person asked for rejects with the reason when the CLI fails', () => withEmptyHome(async () => {
  const { worker, calls } = await mountLinked(refuse)
  const terminal = { kind: 'terminal' as const, id: 't1', worktree: 'r1::/a', title: 'zsh', terminal: 'term_1' }
  await assert.rejects(() => worker.request('agent.launch', { workspaceId: 'w1', agent: 'pi' }), /orca said no/)
  await assert.rejects(() => worker.request('tab.rename', { tab: terminal, name: 'build' }), /orca said no/)
  await assert.rejects(() => worker.request('workspace.setUnread', { workspaceId: 'w1', unread: true }), /orca said no/)
  await assert.rejects(() => worker.request('workspace.delete', { workspaceId: 'w1' }), /orca said no/)
  await assert.rejects(() => worker.request('worktree.new', {}), /orca said no/)
  assert.equal(calls.length, 5)
  await worker.deactivate()
}))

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
