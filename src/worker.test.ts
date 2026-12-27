import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { OrcaRefusal, parseOrcaJsonError, runOrca } from './catalog/run'
import { orcaLink, type OrcaLink } from './orca-link'
import { CHANGED_FILES_NOTE, type AgentLaunch, type ProjectTree } from './types'
import * as main from './worker'

// Nothing here may depend on what the person's own Orca has stored.
process.env.HOME = '/nonexistent-home'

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
async function mountLinked(answer: (args: string[]) => string, h = host(), runtime: OrcaLink['runtime'] = async () => ({})) {
  const calls: [string[], number | undefined][] = []
  const link: OrcaLink = {
    runtime,
    cli: async (args, _fallback, timeoutMs) => {
      calls.push([args, timeoutMs])
      return answer(args)
    }
  }
  const worker = await mountWorker({ default: (orca) => main.activateWith(orca, link) }, { host: h })
  return { worker, calls }
}

/** The answer of an `orca` that is missing or fails. */
function refuse(): string {
  throw new Error('orca said no')
}

test('loads projects and workspaces as one tree', async () => {
  const { worker } = await mountLinked(() => '')
  const tree = await worker.request('tree.load')
  assert.equal(tree.nodes.length, 1)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('a status read follows Orca from unread to working, keeps the icons and does not read them again; no read starts the CLI', async () => {
  let unread = true
  const calls: string[] = []
  const link: OrcaLink = {
    runtime: async (method) => {
      calls.push(method)
      return { projects: [{ id: 'repo:p1', displayName: 'app', badgeColor: '#123456' }] }
    },
    cli: async (args) => {
      calls.push(args.join(' '))
      return ''
    }
  }
  const h = mockHost({
    capabilities: ['workspace:read', 'storage:own'],
    results: {
      'project.list': { projects: [project], truncated: false },
      'workspace.list': () => ({ workspaces: [{ ...workspace, status: { state: unread ? 'done' : 'working', unread, terminalCount: 1, lastActivityAt: 1000 } }], truncated: false })
    }
  })
  const worker = await mountWorker({ default: (orca) => main.activateWith(orca, link) }, { host: h })
  const marks = ({ nodes }: ProjectTree) => {
    const node = nodes[0]!.children[0]!
    return node.kind === 'workspace' ? [node.attention, node.unread, node.color] : []
  }
  assert.deepEqual(marks(await worker.request('tree.load')), ['unread', true, undefined])
  assert.deepEqual(calls, ['project.list'])
  unread = false
  // The first read of the icons must end: while it runs, no other one can start and the check below would see nothing.
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual(marks(await worker.request('tree.status')), ['working', undefined, '#123456'])
  assert.deepEqual(calls, ['project.list'])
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

test('installed agents come from the CLI, and pane keys too when the runtime call gives no list', async () => {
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
  const { worker, calls } = await mountLinked(refuse, h, async () => {
    throw new Error('method_not_found')
  })
  assert.equal((await worker.request('tree.load')).looksPending, true)
  // The icons are read behind the answer: the refused runtime call first, then the CLI.
  await new Promise((done) => setTimeout(done, 0))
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

/** The link's answer for an `orca` command that ended this way; `error` is what Node reports for a bad exit. */
function ended(stdout: string, stderr = '', error: Error | null = null): () => string {
  return () => {
    const failure = parseOrcaJsonError(stdout, stderr, error, 'no reason')
    if (failure) throw failure
    return stdout
  }
}

const cannotList = JSON.stringify({ ok: false, error: { code: 'capability_unsupported', message: 'Agent copilot does not support --model at launch.' } })

test('models of an agent that cannot list them come back empty and unsupported', async () => {
  const { worker, calls } = await mountLinked(ended(cannotList))
  const catalog = await worker.request('models.get', { agent: 'copilot' })
  assert.deepEqual(catalog, { agent: 'copilot', models: [], fetchedAt: 0, supported: false })
  await assert.rejects(() => worker.request('models.get', { agent: 'Bad Agent' }))
  assert.equal(calls.length, 1)
  await worker.deactivate()
})

test('capability_unsupported from a command that exits with an error code is still an agent that cannot list models', async () => {
  const { catalog, stored } = await refreshModels(ended(cannotList, 'exit 1', new Error('Command failed')))
  assert.deepEqual(catalog, { agent: 'claude', models: [], fetchedAt: 0, supported: false })
  assert.equal(stored, undefined)
})

const opus = { id: 'opus', label: 'Opus', efforts: [] }

/** Refreshes the models of `claude`, with a good list of a moment ago in storage when `earlier`; answers the reply and what is stored after it. */
async function refreshModels(answer: () => string, earlier = false) {
  const list = { agent: 'claude', models: [opus], fetchedAt: 1000, supported: true }
  const h = mockHost({ capabilities: ['storage:own'], storage: earlier ? { 'models-v3:claude': list } : {} })
  const { worker, calls } = await mountLinked(answer, h)
  const catalog = await worker.request('models.get', { agent: 'claude', refresh: true })
  assert.equal(calls.length, 1)
  await worker.deactivate()
  return { catalog, stored: h.data().storage['models-v3:claude'], list }
}

const listingTimedOut = 'claude: Timed out waiting for the provider to finish listing models. Try again.'

test('any other ok: false, whatever the exit code, is a failed listing with the message of Orca', async () => {
  for (const code of ['model_catalog_timeout', 'model_catalog_unavailable', 'runtime_unavailable', undefined]) {
    for (const exit of [null, new Error('Command failed')]) {
      const { catalog, stored } = await refreshModels(ended(JSON.stringify({ ok: false, error: { code, message: listingTimedOut } }), '', exit))
      assert.deepEqual(catalog, { agent: 'claude', models: [], fetchedAt: 0, supported: true, error: listingTimedOut }, code)
      assert.equal(stored, undefined)
    }
  }
})

test('model_catalog_timeout after a good list answers the earlier models with the message of Orca', async () => {
  const answer = JSON.stringify({ ok: false, error: { code: 'model_catalog_timeout', message: listingTimedOut } })
  const { catalog, stored, list } = await refreshModels(ended(answer, '', new Error('Command failed')), true)
  assert.deepEqual(catalog, { ...list, error: listingTimedOut })
  assert.deepEqual(stored, list)
})

function missingCommand(): string {
  throw new Error('the orca command was not found')
}

test('without the orca command a model listing answers the reason and stores nothing', async () => {
  const { catalog, stored } = await refreshModels(missingCommand)
  assert.deepEqual(catalog, { agent: 'claude', models: [], fetchedAt: 0, supported: true, error: 'the orca command was not found' })
  assert.equal(stored, undefined)
})

test('a failed listing after a good one answers the earlier models with the reason and leaves them stored', async () => {
  const { catalog, stored, list } = await refreshModels(missingCommand, true)
  assert.deepEqual(catalog, { ...list, error: 'the orca command was not found' })
  assert.deepEqual(stored, list)
})

test('a model listing that times out answers the time limit as the reason', async () => {
  const error = Object.assign(new Error('Command failed: orca agent models\n'), { killed: true, signal: 'SIGTERM', code: null })
  const { catalog, stored } = await refreshModels(ended('', 'still waiting', error))
  assert.deepEqual(catalog, { agent: 'claude', models: [], fetchedAt: 0, supported: true, error: 'timed out after 25 s' })
  assert.equal(stored, undefined)
})

test('a model listing that crashes answers what it printed, else how it ended', async () => {
  const crash = (signal: string | null, code: number | null) => Object.assign(new Error('Command failed: orca agent models\n'), { killed: false, signal, code })
  assert.equal((await refreshModels(ended('', 'out of memory\n', crash('SIGABRT', null)))).catalog.error, 'out of memory')
  assert.equal((await refreshModels(ended('', '', crash('SIGSEGV', null)))).catalog.error, 'the orca command ended with SIGSEGV')
  assert.equal((await refreshModels(ended('', '', crash(null, 3)))).catalog.error, 'the orca command ended with exit code 3')
})

test('a model listing with unreadable output answers that as the reason', async () => {
  const outputs = ['', 'not json', '{}', '{"ok":true}', '{"ok":true,"result":{"models":"opus"}}', '{"ok":true,"result":{"models":[{"name":"Opus"}]}}']
  for (const output of outputs) {
    const { catalog, stored, list } = await refreshModels(ended(output), true)
    assert.deepEqual(catalog, { ...list, error: 'Orca gave an unreadable answer' }, output)
    assert.deepEqual(stored, list)
  }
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

test('a deletion goes to the CLI with 110 seconds, forced only when asked', async () => {
  const { worker, calls } = await mountLinked(() => '')
  assert.deepEqual(await worker.request('workspace.delete', { workspaceId: 'r1::/Users/me/hacks', force: false }), { ok: true })
  assert.deepEqual(await worker.request('workspace.delete', { workspaceId: 'identity:w1', force: true }), { ok: true })
  assert.deepEqual(calls, [
    [['worktree', 'rm', '--worktree', 'id:r1::/Users/me/hacks', '--json'], 110_000],
    [['worktree', 'rm', '--worktree', 'identity:w1', '--force', '--json'], 110_000]
  ])
  await worker.deactivate()
})

/** Why a deletion failed, as the panel gets it, when `orca` ended this way. */
async function deletionError(answer: () => string): Promise<string> {
  const { worker, calls } = await mountLinked(answer)
  const reason = await worker.request('workspace.delete', { workspaceId: 'identity:w1' }).then(() => 'deleted', (error: Error) => error.message)
  assert.equal(calls.length, 1)
  await worker.deactivate()
  return reason
}

test('a deletion that runs out of time answers the time limit, whatever was printed', async () => {
  const error = Object.assign(new Error('Command failed: orca worktree rm\n'), { killed: true, signal: 'SIGTERM', code: null })
  assert.equal(await deletionError(ended('', '', error)), 'Could not delete workspace: timed out after 110 s')
  assert.equal(await deletionError(ended('', 'Failed to delete worktree at /x. M a.ts', error)), 'Could not delete workspace: timed out after 110 s')
})

test('a deletion that crashes without a word answers how it ended', async () => {
  const error = Object.assign(new Error('Command failed: orca worktree rm\n'), { killed: false, signal: 'SIGSEGV', code: null })
  assert.equal(await deletionError(ended('', '', error)), 'Could not delete workspace: the orca command ended with SIGSEGV')
})

/** An `orca` that answers `ok: false` with this message. */
const refusal = (message: string) => ended(JSON.stringify({ ok: false, error: { code: 'runtime_error', message } }), '', new Error('Command failed'))

test('a deletion refused over changed files answers the note that offers Force Delete, with the files', async () => {
  assert.equal(
    await deletionError(refusal('Failed to delete worktree at /Users/me/ws/a. M README.md\n?? new.txt')),
    `${CHANGED_FILES_NOTE}\nM README.md\n?? new.txt`
  )
})

test('the refusal over changed files as Orca 1.4.323 words it offers Force Delete too, but not one that also names submodules', async () => {
  const dirty = 'Worktree has uncommitted or untracked changes.\n/Users/me/ws/a\nM README.md\n?? new.txt'
  assert.equal(await deletionError(refusal(dirty)), `${CHANGED_FILES_NOTE}\nM README.md\n?? new.txt`)
  const submodules = 'Worktree has uncommitted or untracked changes, and it contains submodules.\n/Users/me/ws/a\nM README.md'
  assert.equal(await deletionError(refusal(submodules)), submodules)
})

test('a deletion that fails for another reason answers that reason alone', async () => {
  const locked = 'Failed to delete worktree at /x. fatal: locked'
  assert.equal(await deletionError(refusal(locked)), locked)
  assert.equal(await deletionError(missingCommand), 'the orca command was not found')
})

test('removing a project is one internal call for the project of the workspace', async () => {
  const runtime: unknown[] = []
  const { worker, calls } = await mountLinked(() => '', host(), async (method, params) => void runtime.push([method, params]))
  assert.deepEqual(await worker.request('project.remove', { workspaceId: 'w1' }), { ok: true })
  assert.deepEqual(runtime, [['repo.rm', { repo: 'id:p1' }]])
  await assert.rejects(() => worker.request('project.remove', { workspaceId: 'gone' }), /Orca no longer lists this project/)
  assert.equal(runtime.length, 1)
  assert.equal(calls.length, 0)
  await worker.deactivate()
})

/** Why removing a project failed, as the panel gets it, when Orca answered the one call with this error. */
async function removalError(error: Error): Promise<string> {
  let asked = 0
  const { worker, calls } = await mountLinked(() => '', host(), async () => {
    asked++
    throw error
  })
  const reason = await worker.request('project.remove', { workspaceId: 'w1' }).then(() => 'removed', (failure: Error) => failure.message)
  assert.deepEqual([asked, calls.length], [1, 0])
  await worker.deactivate()
  return reason
}

test('a refused removal of a project answers the reason of Orca', async () => {
  assert.equal(await removalError(Object.assign(new Error('repo_not_found'), { code: 'repo_not_found' })), 'Could not remove the project: repo_not_found')
})

test('a removal of a project that runs out of time is not repeated and says that the tree is read again', async () => {
  const timeout = Object.assign(new Error('Timed out waiting for the Orca runtime to respond.'), { code: 'runtime_timeout' })
  assert.equal(await removalError(timeout), 'Orca did not answer in time and may still remove the project. The tree is read again to show what happened.')
})

test('a removal of a project whose connection is lost midway says that it may still happen; a failure to connect does not', async () => {
  const unavailable = (message: string) => Object.assign(new Error(message), { code: 'runtime_unavailable' })
  for (const message of ['Orca closed the connection before responding.', 'The Orca runtime changed while the request was in flight.']) {
    assert.match(await removalError(unavailable(message)), /may still remove the project\. The tree is read again/)
  }
  assert.equal(await removalError(unavailable('Could not connect to Orca.')), 'Could not remove the project: Could not connect to Orca.')
})

test('marking read or unread is an internal call; a folder workspace goes to the CLI', async () => {
  const runtime: unknown[] = []
  const { worker, calls } = await mountLinked(() => '', host(), async (method, params) => void runtime.push([method, params]))
  await worker.request('workspace.setUnread', { workspaceId: 'identity:w1', unread: true })
  await worker.request('workspace.setUnread', { workspaceId: 'identity:w1', unread: false })
  assert.deepEqual(runtime, [
    ['worktree.set', { worktree: 'identity:w1', isUnread: true, noParent: false }],
    ['worktree.set', { worktree: 'identity:w1', isUnread: false, acknowledgeAttention: true, noParent: false }]
  ])
  assert.equal(calls.length, 0)
  await worker.request('workspace.setUnread', { workspaceId: 'folder:f1', unread: true })
  assert.equal(runtime.length, 2)
  assert.deepEqual(calls, [[['worktree', 'set', '--worktree', 'folder:f1', '--unread', '--json'], undefined]])
  await worker.deactivate()
})

test('marking read or unread goes to the CLI when the internal call is refused', async () => {
  const { worker, calls } = await mountLinked(() => '', host(), async () => {
    throw new Error('method_not_found')
  })
  await worker.request('workspace.setUnread', { workspaceId: 'identity:w1', unread: true })
  await worker.request('workspace.setUnread', { workspaceId: 'identity:w1', unread: false })
  assert.deepEqual(calls, [
    [['worktree', 'set', '--worktree', 'identity:w1', '--unread', '--json'], undefined],
    [['worktree', 'set', '--worktree', 'identity:w1', '--read', '--json'], undefined]
  ])
  await worker.deactivate()
})

/** Orca's own lists: a linked worktree, a main checkout, a folder project's workspace, one without an identity, and folder workspaces. */
const LISTS: Record<string, unknown> = {
  'worktree.list': {
    worktrees: [
      { id: 'r1::/ws/app', identity: { key: 'wt2:local:main' }, isPinned: false, firstAgentMessageRenameError: null },
      { id: 'r1::/ws/fix', identity: { key: 'wt2:local:fix' }, isPinned: true, firstAgentMessageRenameError: 'No model' },
      { id: 'r2::/ws/notes', isPinned: false },
      { id: 'r2::/ws/notes::workspace:u1', isPinned: true }
    ]
  },
  'folderWorkspace.list': { folderWorkspaces: [{ id: 'f1', isPinned: false }, { id: 'f2', isPinned: true, firstAgentMessageRenameError: 'Timed out' }] },
  'ui.get': { ui: { notificationsMutedByWorktree: { 'r1::/ws/app': true, 'r2::/ws/notes::workspace:u1': true, 'folder:f2': true } } }
}

/** A worker on these answers of the internal calls, each refused when it has none; `asked` records them. */
async function mountLists(lists: Record<string, unknown>, cli: (args: string[]) => string = refuse) {
  const asked: [string, unknown][] = []
  const mounted = await mountLinked(cli, host(), async (method, params) => {
    asked.push([method, params])
    if (!(method in lists)) throw new Error(`${method} was refused`)
    return lists[method]
  })
  return { ...mounted, asked }
}

test('the menu state of each kind of workspace is its own', async () => {
  const { worker, asked } = await mountLists(LISTS)
  const workspaceIds = ['identity:wt2:local:main', 'identity:wt2:local:fix', 'r2::/ws/notes', 'r2::/ws/notes::workspace:u1', 'folder:f1', 'folder:f2']
  assert.deepEqual(await worker.request('workspace.menuState', { workspaceIds }), {
    'identity:wt2:local:main': { pinned: false, muted: true },
    'identity:wt2:local:fix': { pinned: true, muted: false, renameError: 'No model' },
    'r2::/ws/notes': { pinned: false, muted: false },
    'r2::/ws/notes::workspace:u1': { pinned: true, muted: true },
    'folder:f1': { pinned: false, muted: false },
    'folder:f2': { pinned: true, muted: true, renameError: 'Timed out' }
  })
  // Without a limit Orca lists 200 worktrees.
  assert.deepEqual(asked.find(([method]) => method === 'worktree.list'), ['worktree.list', { limit: 10_000 }])
  await worker.deactivate()
})

test('a list that cannot be read leaves out only its own part of the menu state', async () => {
  const workspaceIds = ['identity:wt2:local:fix', 'r2::/ws/notes::workspace:u1', 'folder:f2']
  const without = async (method: string, cli?: (args: string[]) => string) => {
    const { worker, calls } = await mountLists(Object.fromEntries(Object.entries(LISTS).filter(([name]) => name !== method)), cli)
    const state = await worker.request('workspace.menuState', { workspaceIds })
    await worker.deactivate()
    return { state: workspaceIds.map((id) => state[id]), calls }
  }
  const [fix, notes, folder] = [{ pinned: true, renameError: 'No model' }, { pinned: true }, { pinned: true, renameError: 'Timed out' }]
  assert.deepEqual((await without('ui.get')).state, [fix, notes, folder])
  const muted = { muted: true }
  assert.deepEqual((await without('folderWorkspace.list')).state, [{ ...fix, muted: false }, { ...notes, ...muted }, muted])
  // Orca's mute is kept under the id of the list, so an `identity:` workspace has none without it.
  assert.deepEqual((await without('worktree.list')).state, [{}, muted, { ...folder, ...muted }])
  const { state, calls } = await without('worktree.list', () => JSON.stringify({ ok: true, result: LISTS['worktree.list'] }))
  assert.deepEqual(state, [{ ...fix, muted: false }, { ...notes, ...muted }, { ...folder, ...muted }])
  assert.deepEqual(calls, [[['worktree', 'list', '--limit', '10000', '--json'], undefined]])
})

test('the menu state has the comment of every workspace, and the links of all but folder workspaces', async () => {
  const [linked, main, notes] = ['r1::/ws/fix', 'r1::/ws/app', 'r2::/ws/notes::workspace:u1']
  const { worker } = await mountLists({
    'worktree.list': {
      worktrees: [
        { id: linked, comment: 'half\ndone', linkedIssue: 12, linkedPR: null },
        { id: main, comment: '', linkedIssue: null, linkedPR: 7 },
        { id: notes, comment: 'ideas', linkedIssue: null, linkedPR: null },
        { id: 'r3::/ws/old' }
      ]
    },
    'folderWorkspace.list': { folderWorkspaces: [{ id: 'f1', comment: 'drafts' }] }
  })
  assert.deepEqual(await worker.request('workspace.menuState', { workspaceIds: [linked, main, notes, 'r3::/ws/old', 'folder:f1'] }), {
    [linked]: { comment: 'half\ndone', issue: 12, pullRequest: null },
    [main]: { comment: '', issue: null, pullRequest: 7 },
    [notes]: { comment: 'ideas' },
    'r3::/ws/old': {},
    'folder:f1': { comment: 'drafts' }
  })
  await worker.deactivate()
})

test('the menu state of folder workspaces does not wait for the list of worktrees', async () => {
  const { worker, calls, asked } = await mountLists({ ...LISTS, 'worktree.lineageList': { workspaceLineage: {} } })
  assert.deepEqual(await worker.request('workspace.menuState', { workspaceIds: ['folder:f1'] }), { 'folder:f1': { pinned: false, muted: false, descendants: [] } })
  assert.deepEqual(asked.map(([method]) => method).sort(), ['folderWorkspace.list', 'settings.get', 'ui.get', 'window.destinations', 'worktree.lineageList'])
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

/** `main` has the child `fix`, under it is the folder workspace `f1`, and under that `notes`; `stale` was linked to `main` when another worktree had its path. */
const FAMILY: Record<string, unknown> = {
  'worktree.list': {
    worktrees: [
      { id: 'r1::/ws/app', instanceId: 'i-main', identity: { key: 'wt2:local:main' }, hostId: 'local', displayName: 'app' },
      { id: 'r1::/ws/fix', instanceId: 'i-fix', identity: { key: 'wt2:local:fix' }, hostId: 'local', displayName: 'fix/tax', parentWorktreeId: 'r1::/ws/app' },
      { id: 'r2::/ws/notes', instanceId: 'i-notes', hostId: 'local', displayName: 'notes', parentWorktreeId: null },
      { id: 'r1::/ws/stale', instanceId: 'i-new', hostId: 'local', displayName: 'stale', parentWorktreeId: null },
      { id: 'r1::/ws/far', instanceId: 'i-far', hostId: 'ssh:box', displayName: 'far', parentWorktreeId: 'r1::/ws/app' }
    ]
  },
  'folderWorkspace.list': { folderWorkspaces: [{ id: 'f1', name: 'drafts', connectionId: null }, { id: 'f2', name: 'remote drafts', connectionId: 'box' }] },
  'worktree.lineageList': {
    lineage: {},
    workspaceLineage: {
      'worktree:r1::/ws/fix': { childWorkspaceKey: 'worktree:r1::/ws/fix', childInstanceId: 'i-fix', parentWorkspaceKey: 'worktree:r1::/ws/app', parentInstanceId: 'i-main' },
      'worktree:r1::/ws/far': { childWorkspaceKey: 'worktree:r1::/ws/far', childInstanceId: 'i-far', parentWorkspaceKey: 'worktree:r1::/ws/app', parentInstanceId: 'i-main' },
      'folder:f1': { childWorkspaceKey: 'folder:f1', parentWorkspaceKey: 'worktree:r1::/ws/fix' },
      'folder:f2': { childWorkspaceKey: 'folder:f2', parentWorkspaceKey: 'worktree:r1::/ws/fix' },
      'worktree:r2::/ws/notes': { childWorkspaceKey: 'worktree:r2::/ws/notes', childInstanceId: 'i-notes', parentWorkspaceKey: 'folder:f1' },
      'worktree:r1::/ws/stale': { childWorkspaceKey: 'worktree:r1::/ws/stale', childInstanceId: 'i-old', parentWorkspaceKey: 'worktree:r1::/ws/app' }
    }
  }
}

test('the menu state names the descendants by both kinds of parent links, by the ids of the panel', async () => {
  const { worker } = await mountLists(FAMILY)
  const descendants = async (...workspaceIds: string[]) => {
    const state = await worker.request('workspace.menuState', { workspaceIds })
    return workspaceIds.map((id) => state[id]!.descendants)
  }
  assert.deepEqual(await descendants('identity:wt2:local:main', 'r2::/ws/notes'), [['identity:wt2:local:fix', 'folder:f1', 'r2::/ws/notes'], []])
  // Alone, so that only the links tell that the other list is needed too.
  assert.deepEqual(await descendants('identity:wt2:local:fix'), [['folder:f1', 'r2::/ws/notes']])
  assert.deepEqual(await descendants('folder:f1'), [['r2::/ws/notes']])
  await worker.deactivate()
})

test('without the parent links or a list they need the menu state has no descendants', async () => {
  for (const missing of ['worktree.lineageList', 'worktree.list', 'folderWorkspace.list']) {
    const { worker } = await mountLists(Object.fromEntries(Object.entries(FAMILY).filter(([name]) => name !== missing)))
    const workspaceIds = ['identity:wt2:local:main', 'folder:f1']
    const state = await worker.request('workspace.menuState', { workspaceIds })
    for (const id of workspaceIds) assert.equal(state[id]!.descendants, undefined, `${id} without ${missing}`)
    await worker.deactivate()
  }
})

/** The `parents` of these workspaces in their menu state. */
async function parentsOf(lists: Record<string, unknown>, ...workspaceIds: string[]) {
  const { worker } = await mountLists(lists)
  const state = await worker.request('workspace.menuState', { workspaceIds })
  await worker.deactivate()
  return workspaceIds.map((id) => state[id]!.parents)
}

test('the menu state has the parent of a git worktree or a main checkout and the workspaces that can be one; other kinds have none', async () => {
  const main = { workspaceId: 'identity:wt2:local:main', name: 'app' }
  const stale = { workspaceId: 'r1::/ws/stale', name: 'stale' }
  assert.deepEqual(await parentsOf(FAMILY, 'identity:wt2:local:main', 'identity:wt2:local:fix', 'folder:f1', 'r2::/ws/notes'), [
    { allowed: [stale] },
    { current: main.workspaceId, allowed: [main, stale] },
    undefined,
    undefined
  ])
})

type WorktreeLink = { worktreeInstanceId: string; parentWorktreeId: string; parentWorktreeInstanceId: string }

/** The copies Orca keeps of the links between worktrees among the ones by workspace key. */
const mirrorOf = (lineage: Record<string, WorktreeLink>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(lineage).map(([id, link]) => [
      `worktree:${id}`,
      { childInstanceId: link.worktreeInstanceId, parentWorkspaceKey: `worktree:${link.parentWorktreeId}`, parentInstanceId: link.parentWorktreeInstanceId }
    ])
  )

/** `a` and `b`, two git worktrees Orca shows without a parent, a folder workspace on each host, and these records of parents. */
const linkedBy = (lineage: Record<string, WorktreeLink>, workspaceLineage = mirrorOf(lineage)): Record<string, unknown> => ({
  'worktree.list': {
    worktrees: ['a', 'b'].map((name) => ({ id: `r1::/${name}`, instanceId: `i-${name}`, identity: { key: name }, hostId: 'local', displayName: name, parentWorktreeId: null }))
  },
  'folderWorkspace.list': FAMILY['folderWorkspace.list'],
  'worktree.lineageList': { lineage, workspaceLineage }
})
const B = { workspaceId: 'identity:b', name: 'b' }
const DRAFTS = { workspaceId: 'folder:f1', name: 'drafts' }
const toFolder = (id: string) => ({ 'worktree:r1::/a': { childInstanceId: 'i-a', parentWorkspaceKey: `folder:${id}`, parentInstanceId: id } })

test('a folder workspace is a parent like any other', async () => {
  assert.deepEqual(await parentsOf(linkedBy({}, toFolder('f1')), 'identity:a'), [{ current: 'folder:f1', allowed: [B, DRAFTS] }])
})

test('a link to a parent that is gone is told from no link, though Orca lists the workspace without a parent in both cases', async () => {
  const record = { worktreeInstanceId: 'i-a', parentWorktreeId: 'r1::/gone', parentWorktreeInstanceId: 'i-gone' }
  const allowed = [B, DRAFTS]
  const by = async (...links: Parameters<typeof linkedBy>) => (await parentsOf(linkedBy(...links), 'identity:a'))[0]
  assert.deepEqual(await by({ 'r1::/a': record }), { current: null, allowed })
  assert.deepEqual(await by({ 'r1::/a': record }, {}), { current: null, allowed }, 'a link without its copy')
  assert.deepEqual(await by({}, toFolder('gone')), { current: null, allowed })
  assert.deepEqual(await by({ 'r1::/a': { ...record, worktreeInstanceId: 'i-earlier' } }), { allowed }, 'the link of an earlier worktree at the path')
})

test('another worktree at the path of a parent that is gone is not the parent', async () => {
  const links = { 'r1::/a': { worktreeInstanceId: 'i-a', parentWorktreeId: 'r1::/b', parentWorktreeInstanceId: 'i-gone' } }
  for (const lists of [linkedBy(links), linkedBy(links, {})]) {
    assert.deepEqual(await parentsOf(lists, 'identity:a', 'identity:b'), [
      { current: null, allowed: [B, DRAFTS] },
      { allowed: [{ workspaceId: 'identity:a', name: 'a' }, DRAFTS] }
    ])
  }
})

test('no workspace of a loop can be the parent of another one in it, though Orca lists them without parents', async () => {
  const link = (child: string, parent: string) => ({ worktreeInstanceId: `i-${child}`, parentWorktreeId: `r1::/${parent}`, parentWorktreeInstanceId: `i-${parent}` })
  assert.deepEqual(await parentsOf(linkedBy({ 'r1::/a': link('a', 'b'), 'r1::/b': link('b', 'a') }), 'identity:a'), [{ current: 'identity:b', allowed: [DRAFTS] }])
})

test('without the folder workspaces only the parents are missing when no link leads to one', async () => {
  const { 'folderWorkspace.list': _, ...lists } = linkedBy({})
  const { worker } = await mountLists(lists)
  assert.deepEqual(await worker.request('workspace.menuState', { workspaceIds: ['identity:a'] }), { 'identity:a': { descendants: [] } })
  await worker.deactivate()
})

test('a pin goes to worktree.set and keeps the parent; a folder workspace has a call of its own', async () => {
  const { worker, calls, asked } = await mountLists({ 'worktree.set': {}, 'folderWorkspace.update': {} })
  assert.deepEqual(await worker.request('workspace.setPinned', { workspaceId: 'identity:wt2:local:fix', pinned: true }), { ok: true })
  await worker.request('workspace.setPinned', { workspaceId: 'r2::/ws/notes::workspace:u1', pinned: false })
  await worker.request('workspace.setPinned', { workspaceId: 'folder:f1', pinned: true })
  assert.deepEqual(asked, [
    ['worktree.set', { worktree: 'identity:wt2:local:fix', isPinned: true, noParent: false }],
    ['worktree.set', { worktree: 'id:r2::/ws/notes::workspace:u1', isPinned: false, noParent: false }],
    ['folderWorkspace.update', { folderWorkspaceId: 'f1', updates: { isPinned: true } }]
  ])
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

test('a pin of a folder workspace that is gone is refused, though Orca answers without an error', async () => {
  const { worker, asked } = await mountLists({ 'folderWorkspace.update': { folderWorkspace: null } })
  await assert.rejects(() => worker.request('workspace.setPinned', { workspaceId: 'folder:gone', pinned: true }), /Orca does not list this workspace/)
  assert.deepEqual(asked, [['folderWorkspace.update', { folderWorkspaceId: 'gone', updates: { isPinned: true } }]])
  await worker.deactivate()
})

test('a mute is set under the id Orca keeps mutes by', async () => {
  const { worker, asked } = await mountLists({ ...LISTS, 'ui.setWorkspaceNotificationMuted': {} })
  const mute = 'ui.setWorkspaceNotificationMuted'
  assert.deepEqual(await worker.request('workspace.setMuted', { workspaceId: 'identity:wt2:local:main', muted: false }), { ok: true })
  await worker.request('workspace.setMuted', { workspaceId: 'r2::/ws/notes::workspace:u1', muted: true })
  await worker.request('workspace.setMuted', { workspaceId: 'folder:f1', muted: true })
  assert.deepEqual(asked, [
    ['worktree.list', { limit: 10_000 }],
    [mute, { worktreeId: 'r1::/ws/app', muted: false }],
    [mute, { worktreeId: 'r2::/ws/notes::workspace:u1', muted: true }],
    [mute, { worktreeId: 'folder:f1', muted: true }]
  ])
  await assert.rejects(() => worker.request('workspace.setMuted', { workspaceId: 'identity:wt2:local:gone', muted: true }), /Orca does not list this workspace/)
  assert.equal(asked.filter(([method]) => method === mute).length, 3)
  await worker.deactivate()
})

test('a refused or timed out pin or mute answers the reason of Orca and is not repeated', async () => {
  for (const error of [new Error('selector_not_found'), Object.assign(new Error('Orca did not answer in time'), { code: 'runtime_timeout' })]) {
    const asked: string[] = []
    const { worker, calls } = await mountLinked(() => '', host(), async (method) => {
      asked.push(method)
      throw error
    })
    const reason = new RegExp(error.message)
    await assert.rejects(() => worker.request('workspace.setPinned', { workspaceId: 'identity:wt2:local:fix', pinned: true }), reason)
    await assert.rejects(() => worker.request('workspace.setPinned', { workspaceId: 'folder:f1', pinned: true }), reason)
    await assert.rejects(() => worker.request('workspace.setMuted', { workspaceId: 'folder:f1', muted: true }), reason)
    assert.deepEqual(asked, ['worktree.set', 'folderWorkspace.update', 'ui.setWorkspaceNotificationMuted'])
    assert.deepEqual(calls, [])
    await worker.deactivate()
  }
})

/** A worker on the family above whose `worktree.sleep` answers by the selector; `slept` has the sleeps asked for with their time limits, `ended` the ones that have ended. */
async function mountSleep(sleep: (worktree: string) => unknown, lists = FAMILY) {
  const slept: [unknown, number | undefined][] = []
  const ended: string[] = []
  const mounted = await mountLinked(refuse, host(), async (method, params, timeoutMs) => {
    if (method !== 'worktree.sleep') {
      if (!(method in lists)) throw new Error(`${method} was refused`)
      return lists[method]
    }
    assert.equal(slept.length, ended.length, 'a sleep began before the one before it ended')
    slept.push([params, timeoutMs])
    await new Promise((done) => setTimeout(done, 0))
    ended.push(String(params.worktree))
    return sleep(String(params.worktree))
  })
  return { ...mounted, slept, ended }
}
const FIX = { workspaceId: 'identity:wt2:local:fix', name: 'fix/tax' }
const quiet = () => ({ chatFailed: false, receipts: [] })

test('sleep is one internal call with the time limit of a deletion', async () => {
  const { worker, calls, slept } = await mountSleep(quiet, {})
  const targets = [{ workspaceId: 'folder:f1', name: 'drafts' }]
  assert.deepEqual(await worker.request('workspace.sleep', { targets: [FIX] }), { failed: [], left: [] })
  await worker.request('workspace.sleep', { targets })
  await worker.request('workspace.sleep', { targets: [{ workspaceId: 'r2::/ws/notes', name: 'notes' }] })
  assert.deepEqual(slept, [
    [{ worktree: 'identity:wt2:local:fix' }, 110_000],
    [{ worktree: 'folder:f1' }, 110_000],
    [{ worktree: 'id:r2::/ws/notes' }, 110_000]
  ])
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

test('the time limit of a sleep reaches the client of Orca', async () => {
  const limits: unknown[] = []
  class RecordedClient {
    async call(method: string, _params: unknown, { timeoutMs }: { timeoutMs: number }) {
      limits.push([method, timeoutMs])
      return { result: {} }
    }
  }
  const { worker } = await mountLinked(refuse, host(), orcaLink(() => RecordedClient).runtime)
  await worker.request('workspace.sleep', { targets: [FIX] })
  await worker.request('workspace.setPinned', { workspaceId: FIX.workspaceId, pinned: true })
  assert.deepEqual(limits, [['worktree.sleep', 110_000], ['worktree.set', 10_000]])
  await worker.deactivate()
})

test('a sleep with descendants finds them anew and takes one workspace after another; a failed one does not stop the rest', async () => {
  const { worker, ended } = await mountSleep((worktree) => {
    if (worktree === 'folder:f1') throw new Error('terminal_still_live')
    return quiet()
  })
  assert.deepEqual(await worker.request('workspace.sleep', { targets: [FIX], withDescendants: true }), { failed: [{ name: 'drafts', reason: 'terminal_still_live' }], left: [] })
  assert.deepEqual(ended, ['identity:wt2:local:fix', 'folder:f1', 'id:r2::/ws/notes'])
  await worker.deactivate()
})

test('a sleep whose chats Orca could not stop is a failure', async () => {
  const { worker } = await mountSleep(() => ({ chatFailed: true, receipts: [] }))
  assert.deepEqual((await worker.request('workspace.sleep', { targets: [FIX] })).failed, [{ name: 'fix/tax', reason: 'Orca could not confirm that its chats stopped' }])
  await worker.deactivate()
})

test('a sleep whose virtual machine Orca could not suspend is a failure with its reason, beside a failed chat too, and does not stop the rest', async () => {
  const { worker, ended } = await mountSleep((worktree) => (worktree === 'folder:f1' ? quiet() : { ...quiet(), chatFailed: worktree !== FIX.workspaceId, vmSuspendFailure: 'the provider is offline' }))
  const suspend = 'Orca could not suspend its virtual machine: the provider is offline'
  assert.deepEqual(await worker.request('workspace.sleep', { targets: [FIX], withDescendants: true }), {
    failed: [{ name: 'fix/tax', reason: suspend }, { name: 'notes', reason: `Orca could not confirm that its chats stopped. ${suspend}` }],
    left: []
  })
  assert.deepEqual(ended, ['identity:wt2:local:fix', 'folder:f1', 'id:r2::/ws/notes'])
  await worker.deactivate()
})

test('a sleep that runs out of time says that it may still happen, is not repeated, and the next workspace has its turn', async () => {
  const { worker, calls, ended } = await mountSleep((worktree) => {
    if (worktree === FIX.workspaceId) throw Object.assign(new Error('Timed out waiting for the Orca runtime to respond.'), { code: 'runtime_timeout' })
    return quiet()
  })
  assert.deepEqual((await worker.request('workspace.sleep', { targets: [FIX], withDescendants: true })).failed, [
    { name: 'fix/tax', reason: 'Orca did not answer in time and may still put it to sleep, so the tree is read again to show what happened' }
  ])
  assert.deepEqual(ended, ['identity:wt2:local:fix', 'folder:f1', 'id:r2::/ws/notes'])
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

test('one request starts no sleep that could outlast it: the rest is left for the next one', async () => {
  const { now } = Date
  let time = 1_000_000
  Date.now = () => time
  try {
    const { worker, ended } = await mountSleep(() => {
      time += 5000
      return quiet()
    })
    const left = [{ workspaceId: 'folder:f1', name: 'drafts' }, { workspaceId: 'r2::/ws/notes', name: 'notes' }]
    assert.deepEqual(await worker.request('workspace.sleep', { targets: [FIX], withDescendants: true }), { failed: [], left })
    assert.deepEqual(ended, ['identity:wt2:local:fix'])
    assert.deepEqual(await worker.request('workspace.sleep', { targets: left }), { failed: [], left: left.slice(1) })
    assert.deepEqual(ended, ['identity:wt2:local:fix', 'folder:f1'])
    await worker.deactivate()
  } finally {
    Date.now = now
  }
})

test('nothing is put to sleep when the descendants cannot be read', async () => {
  const { worker, slept } = await mountSleep(quiet, {})
  await assert.rejects(() => worker.request('workspace.sleep', { targets: [FIX], withDescendants: true }), /Could not read the descendants from Orca/)
  assert.deepEqual(slept, [])
  await worker.deactivate()
})

/**
 * `root` has the child `mid` with the folder workspace `f1` under it, `leaf` under that, the main checkout `lib` with the linked
 * `lib-fix` under it, and `far` on another host with the local `near` under it.
 */
const TREE_TO_DELETE: Record<string, unknown> = {
  'worktree.list': {
    worktrees: [
      { id: 'r::/leaf', hostId: 'local', displayName: 'leaf', isMainWorktree: false },
      { id: 'r::/root', hostId: 'local', displayName: 'root', isMainWorktree: false },
      { id: 'r::/mid', identity: { key: 'wt2:local:mid' }, hostId: 'local', displayName: 'mid', isMainWorktree: false, parentWorktreeId: 'r::/root' },
      { id: 'l::/lib', hostId: 'local', displayName: 'lib', isMainWorktree: true, parentWorktreeId: 'r::/root' },
      { id: 'l::/lib-fix', hostId: 'local', displayName: 'lib-fix', isMainWorktree: false, parentWorktreeId: 'l::/lib' },
      { id: 'r::/far', hostId: 'ssh:box', displayName: 'far', isMainWorktree: false, parentWorktreeId: 'r::/root' },
      { id: 'r::/near', hostId: 'local', displayName: 'near', isMainWorktree: false, parentWorktreeId: 'r::/far' }
    ]
  },
  'folderWorkspace.list': { folderWorkspaces: [{ id: 'f1', name: 'drafts', connectionId: null }] },
  'worktree.lineageList': {
    workspaceLineage: {
      'folder:f1': { parentWorkspaceKey: 'worktree:r::/mid' },
      'worktree:r::/leaf': { parentWorkspaceKey: 'folder:f1' }
    }
  }
}
const DELETION = {
  goes: [
    { workspaceId: 'r::/leaf', name: 'leaf' },
    { workspaceId: 'folder:f1', name: 'drafts' },
    { workspaceId: 'l::/lib-fix', name: 'lib-fix' },
    { workspaceId: 'identity:wt2:local:mid', name: 'mid' },
    { workspaceId: 'r::/root', name: 'root' }
  ],
  stays: [
    { workspaceId: 'l::/lib', name: 'lib' },
    { workspaceId: 'r::/far', name: 'far' },
    { workspaceId: 'r::/near', name: 'near' }
  ]
}

test('the menu state tells what a deletion with descendants takes, the deepest first, and what stays', async () => {
  const { worker } = await mountLists(TREE_TO_DELETE)
  const workspaceIds = ['r::/root', 'r::/leaf', 'l::/lib', 'r::/far']
  const state = await worker.request('workspace.menuState', { workspaceIds })
  assert.deepEqual(state['r::/root']!.deletion, DELETION)
  assert.equal(state['r::/leaf']!.deletion, undefined, 'a workspace without descendants')
  assert.equal(state['l::/lib']!.deletion, undefined, 'a main checkout is never deleted')
  assert.deepEqual(state['r::/far']!.deletion, { goes: [{ workspaceId: 'r::/far', name: 'far' }], stays: [{ workspaceId: 'r::/near', name: 'near' }] }, 'only a descendant on another host')
  await worker.deactivate()
})

test('a deletion marks the entries whose own Git checkouts Orca deletes from disk, and asks again when one was not marked', async () => {
  const { worktrees } = TREE_TO_DELETE['worktree.list'] as { worktrees: { id: string }[] }
  const members: Record<string, unknown[]> = { 'r::/leaf': [{ kind: 'folder', checkoutPath: '/leaf/notes' }, { kind: 'git', checkoutPath: '/leaf/app' }], 'l::/lib-fix': [{ kind: 'folder', checkoutPath: '/lib-fix' }] }
  const lists = { ...TREE_TO_DELETE, 'worktree.list': { worktrees: worktrees.map((entry) => ({ ...entry, ...(members[entry.id] ? { taskFolderMembers: members[entry.id] } : {}) })) } }
  const { worker, calls } = await mountLists(lists, deletes())
  const deletion = { ...DELETION, goes: [{ workspaceId: 'r::/leaf', name: 'leaf', hasCheckouts: true as const }, ...DELETION.goes.slice(1)] }
  assert.deepEqual((await worker.request('workspace.menuState', { workspaceIds: ['r::/root'] }))['r::/root']!.deletion, deletion)
  assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: 'r::/leaf', confirmed: DELETION }), { state: 'changed', deletion })
  assert.deepEqual(calls, [])
  assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: 'r::/leaf', confirmed: deletion }), { state: 'deleted' })
  await worker.deactivate()
})

test('the menu state marks a workspace with Git checkouts of its own, also one without descendants', async () => {
  const { worktrees } = TREE_TO_DELETE['worktree.list'] as { worktrees: { id: string }[] }
  const withCheckout = worktrees.map((entry) => (entry.id === 'r::/leaf' ? { ...entry, taskFolderMembers: [{ kind: 'git', checkoutPath: '/leaf/app' }] } : entry))
  const { worker } = await mountLists({ ...TREE_TO_DELETE, 'worktree.list': { worktrees: withCheckout } })
  const state = await worker.request('workspace.menuState', { workspaceIds: ['r::/leaf', 'r::/root'] })
  assert.deepEqual([state['r::/leaf']!.hasCheckouts, state['r::/root']!.hasCheckouts], [true, undefined])
  await worker.deactivate()
})

/** An `orca` that deletes; it ends in this way for the workspace with this selector. */
const deletes = (selector?: string, end: () => string = refuse) => (args: string[]) => (args[3] === selector ? end() : '')

test('a deletion with descendants takes one workspace per request in the order of the plan, each with its own time limit and unforced', async () => {
  const { worker, calls } = await mountLists(TREE_TO_DELETE, deletes())
  for (const [index, { workspaceId }] of DELETION.goes.entries()) {
    assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId, ...(index === 0 ? { confirmed: DELETION } : {}) }), { state: 'deleted' })
    assert.equal(calls.length, index + 1, 'one deletion in each request')
  }
  assert.deepEqual(
    calls,
    ['id:r::/leaf', 'folder:f1', 'id:l::/lib-fix', 'identity:wt2:local:mid', 'id:r::/root'].map((selector) => [['worktree', 'rm', '--worktree', selector, '--json'], 110_000])
  )
  await worker.deactivate()
})

test('a refusal halfway through a deletion with descendants answers the reason of Orca, and force goes only to the workspace it is asked for', async () => {
  const dirty = refusal('Failed to delete worktree at /ws/lib-fix. M README.md\n?? new.txt')
  const { worker, calls } = await mountLists(TREE_TO_DELETE, deletes('id:l::/lib-fix', () => (calls.at(-1)![0].includes('--force') ? '' : dirty())))
  const step = (workspaceId: string, rest = {}) => worker.request('workspace.deleteStep', { workspaceId, ...rest })
  assert.deepEqual(await step('r::/leaf', { confirmed: DELETION }), { state: 'deleted' })
  assert.deepEqual(await step('folder:f1'), { state: 'deleted' })
  assert.deepEqual(await step('l::/lib-fix'), { state: 'refused', reason: `${CHANGED_FILES_NOTE}\nM README.md\n?? new.txt` })
  assert.deepEqual(await step('l::/lib-fix', { force: true }), { state: 'deleted' })
  assert.deepEqual(await step('identity:wt2:local:mid'), { state: 'deleted' })
  assert.deepEqual(calls.map(([[, , , selector, ...options]]) => [selector, options.includes('--force')]), [
    ['id:r::/leaf', false],
    ['folder:f1', false],
    ['id:l::/lib-fix', false],
    ['id:l::/lib-fix', true],
    ['identity:wt2:local:mid', false]
  ])
  await worker.deactivate()
})

test('a step of a deletion that did not end in time or broke off is unknown, not refused, and is not repeated', async () => {
  const failed = new Error('Command failed: orca worktree rm\n')
  const cases: [() => string, string][] = [
    [ended('', '', Object.assign(failed, { killed: true, signal: 'SIGTERM', code: null })), 'Could not delete workspace: timed out after 110 s'],
    [ended(JSON.stringify({ ok: false, error: { code: 'runtime_timeout', message: 'Timed out waiting for the Orca runtime to respond.' } }), '', failed), 'Timed out waiting for the Orca runtime to respond.']
  ]
  for (const [end, reason] of cases) {
    const { worker, calls } = await mountLists(TREE_TO_DELETE, deletes('folder:f1', end))
    assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: 'folder:f1' }), { state: 'unknown', reason })
    assert.equal(calls.length, 1)
    await worker.deactivate()
  }
})

/** The answer of a deletion step when this shell script, or another program, stands in for `orca`. */
async function stepOf(script: string, cli = '/bin/sh') {
  const link: OrcaLink = { runtime: async () => ({}), cli: (_args, fallback, timeoutMs) => runOrca(['-c', script], fallback, timeoutMs, cli) }
  const worker = await mountWorker({ default: (orca) => main.activateWith(orca, link) }, { host: host() })
  const outcome = await worker.request('workspace.deleteStep', { workspaceId: 'folder:f1' })
  await worker.deactivate()
  return outcome
}

test('a workspace that Orca kept because of a checkout at its path is refused with that reason', async () => {
  const kept = (fields: object) => stepOf(`echo '${JSON.stringify({ ok: true, result: { removed: false, replacementCheckoutAtPath: true, ...fields } })}'; exit 1`)
  assert.deepEqual(await kept({}), { state: 'refused', reason: 'Orca kept the workspace: Git lists a checkout at this path' })
  assert.deepEqual(await kept({ replacementCheckoutUnconfirmed: true }), { state: 'refused', reason: 'Orca kept the workspace: it could not check the path with Git' })
})

test('a step that Orca still finishes in the background is unknown, while Delete of one workspace ends without an error', async () => {
  const removing = () => JSON.stringify({ ok: true, result: { removed: false, removing: true } })
  const { worker, calls } = await mountLinked(removing)
  assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: 'folder:f1' }), { state: 'unknown', reason: 'Orca is still deleting it in the background' })
  assert.deepEqual(await worker.request('workspace.delete', { workspaceId: 'folder:f1', force: false }), { ok: true })
  assert.equal(calls.length, 2)
  await worker.deactivate()
})

test('a deletion whose command ended without an answer of Orca is unknown, whatever it printed; one that did not start is refused', async () => {
  const warning = '(node:1) Warning: something is old'
  assert.deepEqual(await stepOf(`echo '${warning}' >&2; kill -9 $$`), { state: 'unknown', reason: warning })
  assert.deepEqual(await stepOf(`echo '${warning}' >&2; exit 1`), { state: 'unknown', reason: warning })
  assert.deepEqual(await stepOf('', '/nonexistent/orca'), { state: 'refused', reason: 'spawn /nonexistent/orca ENOENT' })
})

test('nothing is deleted when the descendants differ from the confirmed ones: the answer is the new plan', async () => {
  const { goes, stays } = DELETION
  const confirmed = {
    'one more': { goes: goes.slice(1), stays },
    'one fewer': { goes: [{ workspaceId: 'r::/gone', name: 'gone' }, ...goes], stays },
    'another that stays': { goes, stays: stays.slice(1) }
  }
  for (const [what, plan] of Object.entries(confirmed)) {
    const { worker, calls } = await mountLists(TREE_TO_DELETE, deletes())
    assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: plan.goes[0]!.workspaceId, confirmed: plan }), { state: 'changed', deletion: DELETION }, what)
    assert.deepEqual(calls, [], what)
    await worker.deactivate()
  }
})

test('another order of the lists of Orca is not a change of the descendants', async () => {
  const { worktrees } = TREE_TO_DELETE['worktree.list'] as { worktrees: unknown[] }
  const { worker, calls } = await mountLists({ ...TREE_TO_DELETE, 'worktree.list': { worktrees: [...worktrees].reverse() } }, deletes())
  assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: 'r::/leaf', confirmed: DELETION }), { state: 'deleted' })
  assert.equal(calls.length, 1)
  await worker.deactivate()
})

test('nothing is deleted when the descendants cannot be read again', async () => {
  const { worker, calls } = await mountLists({}, (args) => (args[1] === 'rm' ? '' : refuse()))
  assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: 'r::/leaf', confirmed: DELETION }), { state: 'refused', reason: 'Could not read the descendants from Orca' })
  assert.equal(calls.some(([args]) => args[1] === 'rm'), false)
  await worker.deactivate()
})

test('nothing is deleted when the chosen workspace itself is gone, and the reason names it', async () => {
  const { worktrees } = TREE_TO_DELETE['worktree.list'] as { worktrees: { id: string }[] }
  const { worker, calls } = await mountLists({ ...TREE_TO_DELETE, 'worktree.list': { worktrees: worktrees.filter(({ id }) => id !== 'r::/root') } }, deletes())
  assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: 'r::/leaf', confirmed: DELETION }), { state: 'refused', reason: 'Orca does not list “root”, so nothing was deleted' })
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

test('nothing is deleted when reading the descendants again leaves too little of the request for a deletion', async () => {
  const { now } = Date
  let time = 1_000_000
  Date.now = () => time
  try {
    const calls: string[][] = []
    const link: OrcaLink = {
      runtime: async (method) => {
        if (method === 'worktree.list') time += 5000
        return TREE_TO_DELETE[method]
      },
      cli: async (args) => {
        calls.push(args)
        return ''
      }
    }
    const worker = await mountWorker({ default: (orca) => main.activateWith(orca, link) }, { host: host() })
    assert.deepEqual(await worker.request('workspace.deleteStep', { workspaceId: 'r::/leaf', confirmed: DELETION }), {
      state: 'refused',
      reason: 'Orca took too long to list the descendants'
    })
    assert.deepEqual(calls, [])
    await worker.deactivate()
  } finally {
    Date.now = now
  }
})

/** A board as `ui.get` answers it, with a column of the person's own. */
const BOARD = [
  { id: 'todo', label: 'Todo', color: 'neutral', icon: 'circle' },
  { id: 'blocked', label: 'Waiting for Bob', color: 'rose', icon: 'ban' },
  { id: 'in-progress', label: 'In progress', color: 'conductor-progress', icon: 'conductor-progress' }
]

test('the menu state has the board in its order and the status Orca shows the workspace under', async () => {
  const statusesOn = async (board: unknown) => {
    const { worker } = await mountLists({
      'worktree.list': { worktrees: [{ id: 'r1::/a', workspaceStatus: 'blocked' }, { id: 'r1::/b', workspaceStatus: 'removed-column' }, { id: 'r1::/c' }] },
      'folderWorkspace.list': { folderWorkspaces: [{ id: 'f1' }, { id: 'f2', workspaceStatus: 'todo' }] },
      'ui.get': { ui: { workspaceStatuses: board } }
    })
    const state = await worker.request('workspace.menuState', { workspaceIds: ['r1::/a', 'r1::/b', 'r1::/c', 'folder:f1', 'folder:f2', 'r1::/gone'] })
    await worker.deactivate()
    return Object.values(state).map(({ status }) => status)
  }
  const board = [{ id: 'todo', label: 'Todo' }, { id: 'blocked', label: 'Waiting for Bob' }, { id: 'in-progress', label: 'In progress' }]
  const under = (columns: object[], ...ids: string[]) => ids.map((current) => ({ board: columns, current }))
  assert.deepEqual(await statusesOn(BOARD), [...under(board, 'blocked', 'in-progress', 'in-progress', 'in-progress', 'todo'), undefined])
  // A board without `in-progress`: its first column.
  assert.deepEqual(await statusesOn(BOARD.slice(0, 2)), [...under(board.slice(0, 2), 'blocked', 'todo', 'todo', 'todo', 'todo'), undefined])
  for (const missing of [undefined, []]) assert.deepEqual(await statusesOn(missing), Array(6).fill(undefined))
})

test('a workspace moves to a status by the orca command, a folder workspace too', async () => {
  const { worker, calls } = await mountLists({ 'ui.get': { ui: { workspaceStatuses: BOARD } } }, () => '')
  assert.deepEqual(await worker.request('workspace.setStatus', { workspaceId: 'identity:wt2:local:fix', status: 'blocked' }), { ok: true })
  await worker.request('workspace.setStatus', { workspaceId: 'r2::/ws/notes::workspace:u1', status: 'todo' })
  await worker.request('workspace.setStatus', { workspaceId: 'folder:f1', status: 'in-progress' })
  const command = (selector: string, status: string) => ['worktree', 'set', '--worktree', selector, '--workspace-status', status, '--json']
  assert.deepEqual(calls.map(([args]) => args), [
    command('identity:wt2:local:fix', 'blocked'),
    command('id:r2::/ws/notes::workspace:u1', 'todo'),
    command('folder:f1', 'in-progress')
  ])
  await worker.deactivate()
})

test('a status that is not on the board is refused without a command, and so is any when the board cannot be read', async () => {
  const onBoard = await mountLists({ 'ui.get': { ui: { workspaceStatuses: BOARD } } }, () => '')
  await assert.rejects(() => onBoard.worker.request('workspace.setStatus', { workspaceId: 'folder:f1', status: 'completed' }), /status is not on the Orca board/)
  const unread = await mountLists({}, () => '')
  await assert.rejects(() => unread.worker.request('workspace.setStatus', { workspaceId: 'folder:f1', status: 'todo' }), /ui\.get was refused/)
  assert.deepEqual([onBoard.calls, unread.calls], [[], []])
  await onBoard.worker.deactivate()
  await unread.worker.deactivate()
})

test('a refused status answers the reason of Orca, a timed out one says so, and neither is repeated', async () => {
  const command = 'Command failed: orca worktree set'
  const timeout = new Error(command, { cause: Object.assign(new Error(command), { killed: true }) })
  for (const [error, message] of [[new Error('Orca is read-only'), 'Orca is read-only'], [timeout, 'Could not move the workspace: timed out after 15 s. Orca may still have made the change.']] as const) {
    const { worker, calls, asked } = await mountLists({ 'ui.get': { ui: { workspaceStatuses: BOARD } } }, () => {
      throw error
    })
    await assert.rejects(() => worker.request('workspace.setStatus', { workspaceId: 'folder:f1', status: 'todo' }), (error) => error instanceof Error && error.message === message)
    assert.deepEqual([calls.length, asked.map(([method]) => method)], [1, ['ui.get']])
    await worker.deactivate()
  }
})

test('changed details go to one orca command, each as it was typed; an empty one clears', async () => {
  const { worker, calls, asked } = await mountLists({}, () => '')
  const save = (details: object, workspaceId = 'identity:wt2:local:fix') => worker.request('workspace.setDetails', { workspaceId, ...details })
  const text = '--force "a" $HOME\n\n  second line \n'
  assert.deepEqual(await save({ comment: text }), { ok: true })
  await save({ issue: 12 })
  await save({ pullRequest: 7 })
  await save({ comment: '', issue: null, pullRequest: null })
  await save({ comment: 'ideas' }, 'folder:f1')
  await save({ comment: 'ideas' }, 'r2::/ws/notes::workspace:u1')
  const command = (worktree: string, ...flags: string[]) => ['worktree', 'set', '--worktree', worktree, ...flags, '--json']
  assert.deepEqual(calls.map(([args]) => args), [
    command('identity:wt2:local:fix', `--comment=${text}`),
    command('identity:wt2:local:fix', '--issue', '12'),
    command('identity:wt2:local:fix', '--pr', '7'),
    command('identity:wt2:local:fix', '--comment=', '--issue', 'null', '--pr', 'null'),
    command('folder:f1', '--comment=ideas'),
    command('id:r2::/ws/notes::workspace:u1', '--comment=ideas')
  ])
  assert.deepEqual(asked, [])
  await worker.deactivate()
})

test('details that are no text or no positive whole number, or none at all, are refused before Orca is asked', async () => {
  const { worker, calls } = await mountLists({}, () => '')
  const wrong: [object, RegExp][] = [
    [{ comment: 5 }, /comment/],
    [{ issue: 0 }, /issue/],
    [{ comment: 'a', issue: 1.5 }, /issue/],
    [{ issue: '12' }, /issue/],
    [{ pullRequest: -3 }, /pullRequest/],
    [{}, /nothing to change/]
  ]
  for (const [details, reason] of wrong) await assert.rejects(() => worker.request('workspace.setDetails', { workspaceId: 'identity:wt2:local:fix', ...details }), reason)
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

test('a refused save of details answers the reason of Orca, one that ran out of time that it may be done; neither is repeated', async () => {
  const killed = new Error('Command failed: orca worktree set', { cause: Object.assign(new Error('Command failed'), { killed: true }) })
  const unanswered = new OrcaRefusal('Orca did not answer.', 'runtime_timeout')
  const outcomes: [Error, RegExp][] = [
    [new OrcaRefusal('--issue does not apply to a folder workspace.', 'invalid_argument'), /^(Error: )?--issue does not apply to a folder workspace\.$/],
    [killed, /timed out after 15 s\. Orca may still have saved/],
    [unanswered, /Orca did not answer\. Orca may still have saved/]
  ]
  for (const [error, reason] of outcomes) {
    const { worker, calls } = await mountLists({}, () => {
      throw error
    })
    await assert.rejects(() => worker.request('workspace.setDetails', { workspaceId: 'folder:f1', issue: 3 }), reason)
    assert.equal(calls.length, 1)
    await worker.deactivate()
  }
})

test('a parent is set and removed by the orca command', async () => {
  const { worker, calls, asked } = await mountLists({}, () => '')
  const workspaceId = 'identity:wt2:local:fix'
  assert.deepEqual(await worker.request('workspace.setParent', { workspaceId, parentId: 'identity:wt2:local:main' }), { ok: true })
  await worker.request('workspace.setParent', { workspaceId, parentId: 'r2::/ws/notes::workspace:u1' })
  await worker.request('workspace.setParent', { workspaceId, parentId: 'folder:f1' })
  assert.deepEqual(await worker.request('workspace.setParent', { workspaceId, parentId: null }), { ok: true })
  const command = (...parent: string[]) => ['worktree', 'set', '--worktree', workspaceId, ...parent, '--json']
  assert.deepEqual(calls.map(([args]) => args), [
    command('--parent-worktree', 'identity:wt2:local:main'),
    command('--parent-worktree', 'id:r2::/ws/notes::workspace:u1'),
    command('--parent-worktree', 'folder:f1'),
    command('--no-parent')
  ])
  assert.deepEqual(asked, [])
  await worker.deactivate()
})

test('a refused parent answers the reason of Orca, a timed out one says so, and neither is repeated', async () => {
  const command = 'Command failed: orca worktree set'
  const timeout = new Error(command, { cause: Object.assign(new Error(command), { killed: true }) })
  const loop = 'Parent selector would create a lineage cycle.'
  for (const [error, parentId, message] of [
    [new Error(loop), 'folder:f1', loop],
    [timeout, 'folder:f1', 'Could not set the parent: timed out after 15 s. Orca may still have made the change.'],
    [timeout, null, 'Could not remove the workspace from its parent: timed out after 15 s. Orca may still have made the change.'],
    [new OrcaRefusal('Orca did not answer.', 'runtime_timeout'), 'folder:f1', 'Could not set the parent: Orca did not answer. Orca may still have made the change.']
  ] as const) {
    const { worker, calls } = await mountLists({}, () => {
      throw error
    })
    await assert.rejects(() => worker.request('workspace.setParent', { workspaceId: 'identity:wt2:local:fix', parentId }), (error) => error instanceof Error && error.message === message)
    assert.equal(calls.length, 1)
    await worker.deactivate()
  }
})

const HEAD = '372c144348513db139030fcf161ee76a3f319e33'
const branched = (key: string, branch: string, head = HEAD) => ({ id: `r1::/ws/${key}`, repoId: 'r1', identity: { key: `wt2:local:${key}` }, branch, head })
const BRANCHES = {
  'worktree.list': { worktrees: [branched('main', 'refs/heads/main'), branched('fix', 'refs/heads/feature/tax'), branched('detached', ''), branched('unborn', 'refs/heads/main', '0'.repeat(40)), { id: 'r2::/ws/notes', repoId: 'r2', branch: '', head: '' }] }
}
const CREATED = JSON.stringify({ ok: true, result: { worktree: branched('child', 'refs/heads/me/child') } })
const childCommand = (parent: string, name: string, ...base: string[]) => [
  ['worktree', 'create', '--repo', 'id:r1', `--name=${name}`, '--parent-worktree', `id:r1::/ws/${parent}`, ...base, '--json'],
  120_000
]

test('a child worktree starts from the branch of its parent, and its name reaches the command as it was typed', async () => {
  const { worker, calls } = await mountLists(BRANCHES, () => CREATED)
  const create = (key: string, name: string) => worker.request('worktree.createChild', { workspaceId: `identity:wt2:local:${key}`, name })
  assert.deepEqual(await create('fix', ' tax tests '), { workspaceId: 'identity:wt2:local:child' })
  await create('main', '--force')
  assert.deepEqual(calls, [childCommand('fix', 'tax tests', '--base-branch', 'feature/tax'), childCommand('main', '--force', '--base-branch', 'main')])
  await worker.deactivate()
})

test('a parent without a branch or without a commit gives no base, so Orca takes the default one of the project', async () => {
  const { worker, calls } = await mountLists(BRANCHES, () => CREATED)
  for (const key of ['detached', 'unborn']) await worker.request('worktree.createChild', { workspaceId: `identity:wt2:local:${key}`, name: 'child' })
  assert.deepEqual(calls, [childCommand('detached', 'child'), childCommand('unborn', 'child')])
  await worker.deactivate()
})

test('a child worktree Orca created without its parent is answered as created, with the warning of Orca', async () => {
  const message = 'Worktree created, but its lineage is held by a workspace at the same path on another host.'
  const answer = JSON.stringify({ ok: true, result: { worktree: branched('child', 'refs/heads/me/child'), warnings: [{ code: 'LINEAGE_PARENT_CONTEXT_CONFLICT', message }] } })
  const { worker, calls } = await mountLists(BRANCHES, () => answer)
  assert.deepEqual(await worker.request('worktree.createChild', { workspaceId: 'identity:wt2:local:fix', name: 'child' }), { workspaceId: 'identity:wt2:local:child', warning: message })
  assert.equal(calls.length, 1)
  await worker.deactivate()
})

test('a child worktree Orca created without running the setup is answered with the reason of Orca', async () => {
  const warning = 'orca.yaml setup skipped because it was not approved'
  const { worker } = await mountLists(BRANCHES, () => JSON.stringify({ ok: true, result: { worktree: branched('child', 'refs/heads/me/child'), warning } }))
  assert.deepEqual(await worker.request('worktree.createChild', { workspaceId: 'identity:wt2:local:fix', name: 'child' }), { workspaceId: 'identity:wt2:local:child', warning })
  await worker.deactivate()
})

test('a setup skipped because it changed since its approval is told beside the other warnings of Orca', async () => {
  const result = {
    worktree: branched('child', 'refs/heads/me/child'),
    warning: 'The base is stale.',
    setupTrustMismatch: { contentHash: 'c0ffee', scriptContent: 'npm ci' },
    warnings: [{ code: 'LINEAGE_PARENT_CONTEXT_CONFLICT', message: 'The parent was not recorded.' }]
  }
  const { worker } = await mountLists(BRANCHES, () => JSON.stringify({ ok: true, result }))
  assert.deepEqual(await worker.request('worktree.createChild', { workspaceId: 'identity:wt2:local:fix', name: 'child' }), {
    workspaceId: 'identity:wt2:local:child',
    warning: 'The base is stale. The project setup in orca.yaml was skipped because it changed since it was approved in Orca. The parent was not recorded.'
  })
  await worker.deactivate()
})

test('a refused child worktree answers the reason of Orca, a timed out one that it may still appear, and neither is repeated', async () => {
  const command = 'Command failed: orca worktree create'
  const late = 'Orca closed the connection before responding. Worktree "child" may still finish being created on the host; check worktree ps or retry with --retry-request 1.'
  for (const [error, message] of [
    [new OrcaRefusal('Setup decision required for this repository', 'runtime_error'), 'Setup decision required for this repository'],
    [new Error(command, { cause: Object.assign(new Error(command), { killed: true }) }), 'Could not create the worktree: timed out after 120 s. The worktree may still appear in the tree.'],
    [new OrcaRefusal(late, 'runtime_unavailable'), 'Orca did not answer in time. The worktree may still appear in the tree.']
  ] as const) {
    const { worker, calls } = await mountLists(BRANCHES, () => {
      throw error
    })
    await assert.rejects(() => worker.request('worktree.createChild', { workspaceId: 'identity:wt2:local:fix', name: 'child' }), (error) => error instanceof Error && error.message === message)
    assert.equal(calls.length, 1)
    await worker.deactivate()
  }
})

test('no child worktree is created without a name or under a workspace Orca does not list', async () => {
  const { worker, calls } = await mountLists(BRANCHES, () => CREATED)
  for (const [key, name, reason] of [['fix', '  ', /name is required/], ['gone', 'child', /Orca does not list this workspace/]] as const) {
    await assert.rejects(() => worker.request('worktree.createChild', { workspaceId: `identity:wt2:local:${key}`, name }), reason)
  }
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

const MAIN_WINDOW = { label: 'Main Window', windowKey: 'main', action: 'release', releaseWindowKey: 'win-1' } as const
const DOCS_WINDOW = { label: 'docs · drafts', windowKey: 'win-2', action: 'claim' } as const

/** `window.destinations` as Orca answers it, with the parts the menu does not need. */
const DESTINATIONS = { currentOwnerWindowKey: 'win-1', canOpenInNewWindow: false, destinations: [{ kind: 'main', ...MAIN_WINDOW }, { kind: 'workspace', ...DOCS_WINDOW, disabled: true }] }

test('the menu state has the windows as Orca allows them, asked by the id Orca knows the workspace by', async () => {
  const { worker, asked } = await mountLists({ ...LISTS, 'window.destinations': DESTINATIONS })
  const workspaceIds = ['identity:wt2:local:main', 'r2::/ws/notes::workspace:u1', 'folder:f1', 'identity:wt2:local:gone']
  const state = await worker.request('workspace.menuState', { workspaceIds })
  const windows = { owner: 'win-1', canOpenNew: false, destinations: [MAIN_WINDOW, { ...DOCS_WINDOW, disabled: true }] }
  assert.deepEqual(workspaceIds.map((id) => state[id]!.windows), [windows, windows, windows, undefined])
  assert.deepEqual(asked.filter(([method]) => method === 'window.destinations').map(([, params]) => params), [
    { item: { kind: 'workspace', hostId: 'local', workspaceKey: 'r1::/ws/app' } },
    { item: { kind: 'workspace', hostId: 'local', workspaceKey: 'r2::/ws/notes::workspace:u1' } },
    { item: { kind: 'workspace', hostId: 'local', workspaceKey: 'folder:f1' } }
  ])
  await worker.deactivate()
  const free = await mountLists({ ...LISTS, 'window.destinations': { ...DESTINATIONS, canOpenInNewWindow: true } })
  const answer = await free.worker.request('workspace.menuState', { workspaceIds: ['folder:f1'] })
  assert.equal(answer['folder:f1']!.windows?.canOpenNew, true)
  await free.worker.deactivate()
})

test('a late answer about windows is given up before the menu stops waiting, and leaves out only the windows', async () => {
  const limits: unknown[] = []
  const lists: Record<string, unknown> = { ...LISTS, 'worktree.lineageList': { workspaceLineage: {} } }
  const { now } = Date
  let clock = now()
  let listMs = 0
  const { worker } = await mountLinked(refuse, host(), async (method, _params, timeoutMs) => {
    if (method === 'folderWorkspace.list') clock += listMs
    if (method !== 'window.destinations') return lists[method]
    limits.push(timeoutMs)
    throw Object.assign(new Error('Timed out waiting for the Orca runtime to respond.'), { code: 'runtime_timeout' })
  })
  Date.now = () => clock
  try {
    for (listMs of [0, 70, 130, 140]) {
      assert.deepEqual(await worker.request('workspace.menuState', { workspaceIds: ['folder:f1'] }), { 'folder:f1': { pinned: false, muted: false, descendants: [] } })
    }
  } finally {
    Date.now = now
  }
  // With the time of the lists below the 150 ms the panel waits for the whole answer; not asked at all when nothing is left.
  assert.deepEqual(limits, [130, 60])
  await worker.deactivate()
})

test('a workspace moves to a new window or an open one by a claim, and out of its window by a release', async () => {
  const { worker, calls, asked } = await mountLists({ ...LISTS, 'window.claim': { ok: true, windowKey: 'win-9' }, 'window.release': { ok: true, windowKey: 'main' } })
  assert.deepEqual(await worker.request('workspace.moveToWindow', { workspaceId: 'identity:wt2:local:fix', to: 'new-window' }), { ok: true })
  await worker.request('workspace.moveToWindow', { workspaceId: 'folder:f1', to: DOCS_WINDOW })
  await worker.request('workspace.moveToWindow', { workspaceId: 'r2::/ws/notes::workspace:u1', to: MAIN_WINDOW })
  const item = (workspaceKey: string) => ({ kind: 'workspace', hostId: 'local', workspaceKey })
  assert.deepEqual(asked, [
    ['worktree.list', { limit: 10_000 }],
    ['window.claim', { item: item('r1::/ws/fix'), target: 'new-window', cause: 'user', select: true }],
    ['window.claim', { item: item('folder:f1'), target: { windowKey: 'win-2' }, cause: 'user', select: true }],
    ['window.release', { windowKey: 'win-1', item: item('r2::/ws/notes::workspace:u1'), select: true }]
  ])
  await assert.rejects(() => worker.request('workspace.moveToWindow', { workspaceId: 'identity:wt2:local:gone', to: 'new-window' }), /Orca does not list this workspace/)
  assert.equal(asked.filter(([method]) => method === 'window.claim').length, 2)
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

const reasonOf = (request: Promise<unknown>): Promise<string> => request.then(() => 'no refusal', (error: Error) => error.message)

test('a refused move to a window is told in words, never as a code', async () => {
  const general = 'Orca could not move the workspace to the window'
  const refusals: [unknown, string][] = [
    [{ ok: false, code: 'busy' }, 'The workspace is already moving between windows'],
    [{ ok: false, code: 'item_not_found' }, 'Orca no longer has this workspace'],
    [{ ok: false, code: 'invalid_target' }, 'That window is closed or cannot hold this workspace'],
    [{ ok: false, code: 'brand_new_code' }, general],
    [{ ok: false, code: 'brand_new_code', message: 'The window is on another display.' }, 'The window is on another display.'],
    [{}, general]
  ]
  for (const [answer, reason] of refusals) {
    const { worker, calls } = await mountLists({ 'window.claim': answer, 'window.release': answer })
    for (const to of ['new-window', DOCS_WINDOW, MAIN_WINDOW] as const) assert.equal(await reasonOf(worker.request('workspace.moveToWindow', { workspaceId: 'folder:f1', to })), reason)
    assert.deepEqual(calls, [])
    await worker.deactivate()
  }
})

test('a move to a window has 20 s, and one that runs out of time says so and is not repeated', async () => {
  const limits: unknown[] = []
  const { worker, calls } = await mountLinked(() => '', host(), async (method, _params, timeoutMs) => {
    limits.push([method, timeoutMs])
    throw Object.assign(new Error('Timed out waiting for the Orca runtime to respond.'), { code: 'runtime_timeout' })
  })
  for (const to of ['new-window', DOCS_WINDOW, MAIN_WINDOW] as const) {
    assert.equal(await reasonOf(worker.request('workspace.moveToWindow', { workspaceId: 'folder:f1', to })), 'Orca did not answer in time and may still move the workspace to the window')
  }
  assert.deepEqual(limits, [['window.claim', 20_000], ['window.claim', 20_000], ['window.release', 20_000]])
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

test('without the internal call a new window is opened by the orca command, and the other moves are refused', async () => {
  let answer = () => ''
  const { worker, calls } = await mountLists(LISTS, () => answer())
  const move = (workspaceId: string, to: 'new-window' | typeof DOCS_WINDOW | typeof MAIN_WINDOW) => worker.request('workspace.moveToWindow', { workspaceId, to })
  assert.deepEqual(await move('identity:wt2:local:fix', 'new-window'), { ok: true })
  await move('folder:f1', 'new-window')
  const command = (selector: string) => [['open', '--new-window', '--worktree', selector, '--json'], 20_000]
  assert.deepEqual(calls, [command('identity:wt2:local:fix'), command('folder:f1')])
  const failures: [Error, string][] = [
    [new OrcaRefusal('Could not open workspace "fix" in a new window (busy).', 'busy'), 'The workspace is already moving between windows'],
    [new OrcaRefusal('Could not open workspace "fix" in a new window (target_failed).', 'target_failed'), 'Orca could not move the workspace to the window'],
    [new Error('Command failed: orca open', { cause: Object.assign(new Error('Command failed: orca open'), { killed: true }) }), 'Orca could not move the workspace to the window: timed out after 20 s']
  ]
  for (const [error, reason] of failures) {
    answer = () => {
      throw error
    }
    assert.equal(await reasonOf(move('folder:f1', 'new-window')), reason)
  }
  assert.equal(calls.length, 5)
  assert.equal(await reasonOf(move('folder:f1', DOCS_WINDOW)), 'window.claim was refused')
  assert.equal(await reasonOf(move('folder:f1', MAIN_WINDOW)), 'window.release was refused')
  assert.equal(calls.length, 5)
  await worker.deactivate()
})

test('several workspaces move to one new window by one claim', async () => {
  const { worker, calls, asked } = await mountLists({ ...LISTS, 'window.claim': { ok: true, windowKey: 'win-9' } })
  const workspaceIds = ['identity:wt2:local:fix', 'folder:f1', 'identity:wt2:local:main', 'r2::/ws/notes::workspace:u1']
  assert.deepEqual(await worker.request('workspaces.openInNewWindow', { workspaceIds }), { ok: true })
  const items = ['r1::/ws/fix', 'folder:f1', 'r1::/ws/app', 'r2::/ws/notes::workspace:u1'].map((workspaceKey) => ({ kind: 'workspace', hostId: 'local', workspaceKey }))
  assert.deepEqual(asked, [
    ['worktree.list', { limit: 10_000 }],
    ['window.claim', { items, target: 'new-window', cause: 'user', select: true }]
  ])
  await assert.rejects(() => worker.request('workspaces.openInNewWindow', { workspaceIds: ['folder:f1', 'identity:wt2:local:gone'] }), /Orca no longer has one of these workspaces/)
  assert.equal(asked.filter(([method]) => method === 'window.claim').length, 1, 'no claim without the workspace that is gone')
  assert.deepEqual(calls, [])
  await worker.deactivate()
})

test('a refused window for several workspaces is told in words, one that runs out of time says so, and neither is repeated', async () => {
  const open = async (claim: () => unknown) => {
    const limits: unknown[] = []
    const { worker, calls } = await mountLinked(() => '', host(), async (_method, _params, timeoutMs) => {
      limits.push(timeoutMs)
      return claim()
    })
    const reason = await reasonOf(worker.request('workspaces.openInNewWindow', { workspaceIds: ['folder:f1', 'folder:f2'] }))
    assert.deepEqual([limits, calls], [[20_000], []])
    await worker.deactivate()
    return reason
  }
  const general = 'Orca could not move the workspaces to a new window'
  assert.equal(await open(() => ({ ok: false, code: 'busy' })), 'One of the workspaces is already moving between windows')
  assert.equal(await open(() => ({ ok: false, code: 'item_not_found' })), 'Orca no longer has one of these workspaces')
  assert.equal(await open(() => ({ ok: false, code: 'invalid_target' })), 'One of these workspaces cannot have a window')
  assert.equal(await open(() => ({ ok: false, code: 'workspace_archived' })), 'An archived workspace cannot move to another window')
  assert.equal(await open(() => ({ ok: false, code: 'brand_new_code' })), general)
  const late = Object.assign(new Error('Timed out waiting for the Orca runtime to respond.'), { code: 'runtime_timeout' })
  assert.equal(await open(() => Promise.reject(late)), 'Orca did not answer in time and may still move the workspaces to a new window')
})

/**
 * A worker on an Orca with windows: `claims` has the window each workspace is in by itself, `parents` whose window it is in otherwise, as Orca
 * decides it. `refused` answers a release in place of Orca; `released` has the ones asked for.
 */
async function mountWindows(claims: Record<string, string>, parents: Record<string, string> = {}, refused: (key: string) => unknown = () => undefined) {
  const ownerOf = (key: string | undefined): string => (key === undefined ? 'main' : (claims[key] ?? ownerOf(parents[key])))
  const released: [string, unknown][] = []
  const mounted = await mountLinked(refuse, host(), async (method, params) => {
    if (method === 'worktree.list') return LISTS[method]
    const key = (params.item as { workspaceKey: string }).workspaceKey
    if (method === 'window.destinations') {
      const canLeave = claims[key] !== undefined && ownerOf(parents[key]) !== claims[key]
      return { currentOwnerWindowKey: ownerOf(key), canOpenInNewWindow: true, destinations: canLeave ? [{ kind: 'main', ...MAIN_WINDOW, releaseWindowKey: claims[key] }, DOCS_WINDOW] : [DOCS_WINDOW] }
    }
    assert.equal(method, 'window.release')
    released.push([key, params.windowKey])
    const answer = await refused(key)
    if (answer !== undefined) return answer
    delete claims[key]
    return { ok: true, windowKey: 'main' }
  })
  return { ...mounted, claims, released }
}
const DRAFTS_AND_FIX = [{ workspaceId: 'folder:f1', name: 'drafts' }, FIX]

test('a child without a window of its own follows its parent to the main window, whichever is named first', async () => {
  for (const targets of [DRAFTS_AND_FIX, [...DRAFTS_AND_FIX].reverse()]) {
    const { worker, released, claims } = await mountWindows({ 'r1::/ws/fix': 'win-1' }, { 'folder:f1': 'r1::/ws/fix' })
    assert.deepEqual(await worker.request('workspaces.moveToMainWindow', { targets }), { failed: [] })
    assert.deepEqual([released, claims], [[['r1::/ws/fix', 'win-1']], {}])
    await worker.deactivate()
  }
})

test('a child with a window claim of its own is released after its parent', async () => {
  const { worker, released, claims } = await mountWindows({ 'folder:f1': 'win-1', 'r1::/ws/fix': 'win-1' }, { 'folder:f1': 'r1::/ws/fix' })
  assert.deepEqual(await worker.request('workspaces.moveToMainWindow', { targets: DRAFTS_AND_FIX }), { failed: [] })
  assert.deepEqual([released, claims], [[['r1::/ws/fix', 'win-1'], ['folder:f1', 'win-1']], {}])
  await worker.deactivate()
})

test('a workspace that cannot leave for the main window does not stop the others, and each is told with its reason', async () => {
  const timeout = Object.assign(new Error('Timed out waiting for the Orca runtime to respond.'), { code: 'runtime_timeout' })
  const claims = { 'folder:busy': 'win-1', 'folder:late': 'win-1', 'folder:parent': 'win-1', 'r1::/ws/fix': 'win-1' }
  const refused = (key: string) => (key === 'folder:busy' ? { ok: false, code: 'busy' } : key === 'folder:late' ? Promise.reject(timeout) : undefined)
  const mounted = await mountWindows(claims, { 'folder:child': 'folder:parent' }, refused)
  const targets = [
    { workspaceId: 'folder:busy', name: 'busy' },
    { workspaceId: 'folder:late', name: 'late' },
    { workspaceId: 'folder:child', name: 'child' },
    { workspaceId: 'identity:wt2:local:gone', name: 'gone' },
    FIX
  ]
  assert.deepEqual(await mounted.worker.request('workspaces.moveToMainWindow', { targets }), {
    failed: [
      { name: 'gone', reason: 'Orca does not list this workspace' },
      { name: 'busy', reason: 'The workspace is already moving between windows' },
      { name: 'late', reason: 'Orca did not answer in time and may still move the workspace to the window' },
      { name: 'child', reason: 'Orca keeps it in the window of its parent or project' }
    ]
  })
  assert.deepEqual(mounted.released.map(([key]) => key), ['folder:busy', 'folder:late', 'r1::/ws/fix'], 'the releases, none repeated')
  await mounted.worker.deactivate()
})

test('a workspace is not released when Orca does not say which window holds it', async () => {
  const { worker, asked } = await mountLists({})
  assert.deepEqual(await worker.request('workspaces.moveToMainWindow', { targets: DRAFTS_AND_FIX.slice(0, 1) }), { failed: [{ name: 'drafts', reason: 'Orca did not say which window holds it' }] })
  assert.deepEqual(asked.map(([method]) => method), ['window.destinations'])
  await worker.deactivate()
})

test('no move to the main window begins that could outlast the request', async () => {
  const { now } = Date
  let clock = now()
  Date.now = () => clock
  try {
    const { worker, released } = await mountWindows({ 'folder:f1': 'win-1', 'folder:f2': 'win-1' }, {}, () => void (clock += 80_000))
    const targets = [{ workspaceId: 'folder:f1', name: 'drafts' }, { workspaceId: 'folder:f2', name: 'later' }]
    assert.deepEqual(await worker.request('workspaces.moveToMainWindow', { targets }), { failed: [{ name: 'later', reason: 'Orca took too long to move the others, so it was not moved' }] })
    assert.deepEqual(released, [['folder:f1', 'win-1']])
    await worker.deactivate()
  } finally {
    Date.now = now
  }
})

test('a window is shown by its key: a refusal is told in words, the orca command stands in for a missing call, a timeout is not repeated', async () => {
  const shown = await mountLists({ 'window.focus': { focused: true } })
  assert.deepEqual(await shown.worker.request('window.focus', { windowKey: 'win-1' }), { ok: true })
  assert.deepEqual([shown.asked, shown.calls], [[['window.focus', { windowKey: 'win-1' }]], []])
  const general = 'Orca could not show the window'
  const gone = await mountLists({ 'window.focus': { focused: false } })
  assert.equal(await reasonOf(gone.worker.request('window.focus', { windowKey: 'win-1' })), general)
  const missing = await mountLists({}, () => '')
  assert.deepEqual(await missing.worker.request('window.focus', { windowKey: 'win-1' }), { ok: true })
  assert.deepEqual(missing.calls.map(([args]) => args), [['window', 'focus', '--window', 'win-1', '--json']])
  const late = await mountLinked(() => '', host(), async () => {
    throw Object.assign(new Error('Timed out waiting for the Orca runtime to respond.'), { code: 'runtime_timeout' })
  })
  assert.equal(await reasonOf(late.worker.request('window.focus', { windowKey: 'win-1' })), 'Orca did not answer in time and may still show the window')
  assert.deepEqual([gone.calls, late.calls], [[], []])
  for (const { worker } of [shown, gone, missing, late]) await worker.deactivate()
})

test('no other change of a workspace removes its parent', async () => {
  const { worker, calls, asked } = await mountLists({ ...LISTS, 'ui.get': { ui: { workspaceStatuses: BOARD } }, 'worktree.set': {}, 'worktree.sleep': {}, 'ui.setWorkspaceNotificationMuted': {} }, () => '')
  const workspaceId = 'identity:wt2:local:fix'
  for (const on of [true, false]) {
    await worker.request('workspace.setUnread', { workspaceId, unread: on })
    await worker.request('workspace.setPinned', { workspaceId, pinned: on })
    await worker.request('workspace.setMuted', { workspaceId, muted: on })
  }
  await worker.request('workspace.sleep', { targets: [FIX] })
  await worker.request('workspace.setStatus', { workspaceId, status: 'todo' })
  await worker.request('workspace.setDetails', { workspaceId, comment: '', issue: null, pullRequest: null })
  const sets = asked.filter(([method]) => method === 'worktree.set').map(([, params]) => (params as { noParent?: unknown }).noParent)
  assert.deepEqual(sets, [false, false, false, false])
  assert.deepEqual(calls.map(([args]) => args.filter((arg) => arg.includes('parent'))), [[], []])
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

/** Stores Orca's settings in the home folder of `withEmptyHome` as Orca leaves them between its writes: in WAL mode, without a `-wal` file. */
async function storeSettings(settings: Record<string, unknown>) {
  const profile = join(homedir(), 'Library', 'Application Support', 'orca', 'profiles', 'local-default')
  await mkdir(profile, { recursive: true })
  const database = join(profile, 'profile-state.db')
  const sql = `pragma journal_mode = wal; create table profile_state_documents (domain text, payload text); insert into profile_state_documents values ('settings', '${JSON.stringify(settings)}')`
  await new Promise<void>((done, fail) => execFile('/usr/bin/sqlite3', [database, sql], { timeout: 10_000 }, (error) => (error ? fail(error) : done())))
  // Closed by its last user, the database holds everything itself; Apple's `sqlite3` leaves the two files there all the same.
  for (const rest of ['-wal', '-shm']) await rm(database + rest, { force: true })
  return database
}

const APPS = [
  { id: 'zed', label: 'Zed', command: 'zed' },
  { id: 'a1', label: 'Nimble Commander', command: 'open -a "Nimble Commander"' }
]
const LISTED_APPS = [{ id: 'zed', label: 'Zed' }, { id: 'a1', label: 'Nimble Commander' }]

/** The applications in the menu state of a workspace, however long a busy machine takes to read them: the worker's time limit never fires. */
async function openInOf(answers: Record<string, unknown>) {
  const { worker } = await mountLists({ ...LISTS, ...answers })
  const { setTimeout } = globalThis
  globalThis.setTimeout = (() => undefined) as unknown as typeof setTimeout
  const state = await worker.request('workspace.menuState', { workspaceIds: ['folder:f1'] }).finally(() => (globalThis.setTimeout = setTimeout))
  await worker.deactivate()
  assert.equal(state['folder:f1']!.pinned, false, 'the rest of the state')
  return state['folder:f1']!.openIn
}

test('the menu state lists the applications of Orca in their order, from settings.get when it has them, without their commands', () => withEmptyHome(async () => {
  await storeSettings({ openInApplications: [{ id: 'old', label: 'Old', command: 'old' }] })
  assert.deepEqual(await openInOf({ 'settings.get': { settings: { openInApplications: APPS } } }), LISTED_APPS)
  assert.equal(await openInOf({ 'settings.get': { settings: { openInApplications: [] } } }), undefined)
}))

test('without a list in settings.get the applications come from the stored settings', () => withEmptyHome(async () => {
  await storeSettings({ openInApplications: [...APPS, { id: 'bad', label: 'No command' }, null] })
  assert.deepEqual(await openInOf({ 'settings.get': { settings: {} } }), LISTED_APPS)
  assert.deepEqual(await openInOf({}), LISTED_APPS)
}))

test('the stored applications are read again when Orca starts writing during a read that fails', () => withEmptyHome(async () => {
  const database = await storeSettings({ openInApplications: APPS })
  const { XDG_CONFIG_HOME } = process.env
  const config = join(homedir(), 'config')
  const startFile = join(config, 'sqlite3', 'sqliterc')
  const writer = join(homedir(), 'writer')
  await mkdir(dirname(startFile), { recursive: true })
  // `sqlite3` runs its start file before the query: the first read ends with an error after a writer has left a `-wal` file; the next has no start file.
  await writeFile(startFile, `.shell /bin/sh ${writer}\n.exit 1\n`)
  // Without a checkpoint the new list is only in the `-wal` file, so a read that passes it over gets the old one.
  await writeFile(writer, `rm '${startFile}'\n/usr/bin/sqlite3 '${database}' '.dbconfig no_ckpt_on_close on' "update profile_state_documents set payload = replace(payload, 'Zed', 'Zed Preview')"\n`)
  process.env.XDG_CONFIG_HOME = config
  try {
    const listed = await openInOf({})
    assert.deepEqual([existsSync(startFile), existsSync(`${database}-wal`)], [false, true], 'the writer did not run during the first read')
    assert.deepEqual(listed, [{ id: 'zed', label: 'Zed Preview' }, LISTED_APPS[1]])
  } finally {
    if (XDG_CONFIG_HOME === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = XDG_CONFIG_HOME
  }
}))

test('without a readable list of applications the menu state has none, and the log says why it could not be read', () => withEmptyHome(async () => {
  const { warn } = console
  const warnings: string[] = []
  console.warn = (message: unknown) => void warnings.push(String(message))
  try {
    assert.equal(await openInOf({}), undefined)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0]!, /applications of Open in.*unable to open database/s)
    await storeSettings({})
    assert.equal(await openInOf({}), undefined)
    assert.equal(warnings.length, 1, 'settings without a list are not a failure')
  } finally {
    console.warn = warn
  }
}))

test('a list of applications that does not come leaves out only itself, does not hold the menu state and is told in the log', async () => {
  const { warn } = console
  const warnings: string[] = []
  let wasAsked = false
  const { worker } = await mountLinked(refuse, host(), (method) => {
    if (method !== 'settings.get') return Promise.resolve(LISTS[method])
    wasAsked = true
    return new Promise(() => {})
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error('the menu state waited for the applications')), 1000)))
  console.warn = (message: unknown) => void warnings.push(String(message))
  const state = await Promise.race([worker.request('workspace.menuState', { workspaceIds: ['folder:f2'] }), late]).finally(() => {
    clearTimeout(timer)
    console.warn = warn
  })
  assert.ok(wasAsked, 'the applications were not asked for')
  assert.deepEqual(state, { 'folder:f2': { pinned: true, muted: true, renameError: 'Timed out' } })
  assert.deepEqual(warnings, ['The applications of Open in came too late for the menu'])
  await worker.deactivate()
})

test('the windows are asked for while the applications are still being read, so their waits do not add up', async () => {
  const answers: Record<string, unknown> = { ...LISTS, 'window.destinations': DESTINATIONS }
  let windowsAsked = () => {}
  const asked = new Promise<void>((done) => (windowsAsked = done))
  const { worker } = await mountLinked(refuse, host(), async (method) => {
    if (method === 'window.destinations') windowsAsked()
    if (method !== 'settings.get') return answers[method]
    // Comes only after the windows were asked for, or not at all.
    await asked
    return { settings: { openInApplications: APPS } }
  })
  const state = await worker.request('workspace.menuState', { workspaceIds: ['folder:f1'] })
  assert.equal(state['folder:f1']!.windows?.owner, 'win-1')
  assert.deepEqual(state['folder:f1']!.openIn, LISTED_APPS)
  await worker.deactivate()
})

/** A folder whose name a shell would take apart. */
const AWKWARD = `it's "my" $HOME $(id) \`id\` folder`

/**
 * Stub programs in a folder of their own that is first on PATH, and a workspace on an existing folder with an awkward name.
 * `open` asks for the application whose command it is given; `received` has the arguments of the last stub that `write` made to record them.
 */
async function withStubs(
  body: (stubs: {
    bin: string
    folder: string
    write: (path: string, script?: string) => Promise<void>
    received: () => Promise<string[]>
    open: (command: string, request?: { applicationId?: string; workspaceId?: string }, listed?: Partial<typeof workspace>) => Promise<unknown>
  }) => Promise<void>
) {
  const { PATH } = process.env
  const root = await mkdtemp(join(tmpdir(), 'open-in-'))
  const bin = join(root, 'bin')
  const folder = join(root, AWKWARD)
  const output = join(root, 'received')
  process.env.PATH = `${bin}:${PATH}`
  try {
    await mkdir(bin)
    await mkdir(folder)
    await body({
      bin,
      folder,
      write: async (path, script = `printf '%s\\n' "$@" > '${output}'`) => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, `#!/bin/sh\n${script}\n`)
        await new Promise<void>((done, fail) => execFile('/bin/chmod', ['+x', path], {}, (error) => (error ? fail(error) : done())))
      },
      received: async () => {
        assert.ok(existsSync(output), 'no stub was started')
        const lines = (await readFile(output, 'utf8')).split('\n').slice(0, -1)
        await rm(output)
        return lines
      },
      open: async (command, request = {}, listed = {}) => {
        const h = mockHost({ capabilities: ['workspace:read'], results: { 'workspace.list': { workspaces: [{ ...workspace, path: folder, ...listed }], truncated: false } } })
        const { worker } = await mountLinked(refuse, h, async () => ({ settings: { openInApplications: [{ id: 'app', label: 'My Editor', command }] } }))
        return worker.request('workspace.openIn', { workspaceId: 'w1', applicationId: 'app', ...request }).finally(() => worker.deactivate())
      }
    })
  } finally {
    process.env.PATH = PATH
    await rm(root, { recursive: true, force: true })
  }
}

test('an application gets the folder as one unchanged argument, from a program, a name on PATH and a command with arguments', () => withStubs(async ({ bin, folder, write, received, open }) => {
  await write(join(bin, 'stub-editor'))
  assert.deepEqual(await open(join(bin, 'stub-editor')), { ok: true })
  assert.deepEqual(await received(), [folder])
  await open('stub-editor')
  assert.deepEqual(await received(), [folder])
  await open('stub-editor -a "Nimble Commander"')
  assert.deepEqual(await received(), ['-a', 'Nimble Commander', folder])
}))

test('a path of a program with spaces is run as a program when it is quoted or exists', () => withStubs(async ({ bin, folder, write, received, open }) => {
  // A shell would replace `$HOME`, also inside the double quotes.
  const program = join(bin, 'My $HOME Editor.app', 'editor')
  await write(program)
  for (const command of [program, `"${program}"`]) {
    await open(command)
    assert.deepEqual(await received(), [folder], command)
  }
}))

test('a name is looked up past a folder and a file that is not a program, as a shell does', () => withStubs(async ({ bin, folder, write, received, open }) => {
  await mkdir(join(bin, 'editor-a'))
  await writeFile(join(bin, 'editor-b'), '')
  process.env.PATH = `${bin}:${join(bin, 'later')}:${process.env.PATH}`
  for (const name of ['editor-a', 'editor-b']) {
    await write(join(bin, 'later', name))
    await open(name)
    assert.deepEqual(await received(), [folder], name)
  }
}))

test('an application does not get the variables Orca set for the plugin host', () => withStubs(async ({ bin, write, open }) => {
  const names = [
    'GIT_TERMINAL_PROMPT', 'BUN_OPTIONS', 'BUN_BE_BUN', 'ELECTRON_RUN_AS_NODE', 'NODE_CHANNEL_FD', 'NODE_CHANNEL_SERIALIZATION_MODE',
    'ORCA_APP_RESOURCES_PATH', 'ORCA_PLUGIN_HOST_STRUCTURED_IPC', 'ORCA_USER_DATA_PATH'
  ]
  const before = names.map((name) => [name, process.env[name]] as const)
  const output = join(bin, 'environment')
  await write(join(bin, 'stub-editor'), `/usr/bin/env > '${output}'`)
  try {
    for (const name of [...names, 'OPEN_IN_KEPT']) process.env[name] = '0'
    await open('stub-editor')
    const given = (await readFile(output, 'utf8')).split('\n').map((line) => line.split('=')[0]!)
    assert.ok(given.includes('OPEN_IN_KEPT'), 'the rest of the environment')
    assert.deepEqual(names.filter((name) => given.includes(name)), [])
  } finally {
    delete process.env.OPEN_IN_KEPT
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}))

test('Cursor opens a new window, as from Orca; VS Code gets the folder alone', () => withStubs(async ({ bin, folder, write, received, open }) => {
  const inside = join(bin, 'Cursor.app/Contents/Resources/app/bin/code')
  for (const path of [join(bin, 'cursor'), join(bin, 'code'), inside]) await write(path)
  await open('cursor')
  assert.deepEqual(await received(), ['--new-window', folder])
  await open(inside)
  assert.deepEqual(await received(), ['--new-window', folder])
  await open('code')
  assert.deepEqual(await received(), [folder])
}))

test('an editor that is not on PATH is started from its bundle', () => withEmptyHome(() => withStubs(async ({ folder, write, received, open }) => {
  await write(join(homedir(), 'Applications/Grok Build.app/Contents/Resources/app/bin/cursor'))
  await open('grok-build')
  assert.deepEqual(await received(), ['--new-window', folder])
})))

test('an unknown application or workspace, another host and a folder that is gone are refused, and nothing is started', () => withStubs(async ({ bin, folder, write, received, open }) => {
  const command = join(bin, 'stub-editor')
  await write(command)
  await assert.rejects(() => open(command, { applicationId: command }), /no longer has this application/)
  await assert.rejects(() => open(command, { workspaceId: 'gone' }), /no longer lists this workspace/)
  await assert.rejects(() => open(command, {}, { hostId: 'ssh:box' }), /on this Mac/)
  await assert.rejects(() => open(command, {}, { path: `${folder}-gone` }), /folder was not found/)
  await assert.rejects(received, /no stub was started/)
}))

test('a command that is missing or fails at once is told by the name of its application', () => withStubs(async ({ bin, write, open }) => {
  await write(join(bin, 'failing'), 'exit 3')
  await writeFile(join(bin, 'plain-file'), '')
  for (const command of ['no-such-editor', join(bin, 'no-such-editor'), 'no-such-editor --wait']) {
    await assert.rejects(() => open(command), /Could not open My Editor: its command “.*no-such-editor.*” was not found/)
  }
  for (const command of [join(bin, 'plain-file'), `${join(bin, 'plain-file')} --wait`]) {
    await assert.rejects(() => open(command), /Could not open My Editor: its command “.*plain-file.*” cannot be run/)
  }
  for (const command of ['failing', 'failing --wait']) {
    await assert.rejects(() => open(command), /Could not open My Editor: its command “failing.*” ended with exit code 3/)
  }
}))

test('an editor that keeps running does not hold the request', () => withStubs(async ({ bin, write, open }) => {
  const [started, ended] = [join(bin, 'started'), join(bin, 'ended')]
  // It ends by itself after about 6 s, or with its folder.
  await write(join(bin, 'editor'), `: > '${started}'; n=0; while [ -d '${bin}' ] && [ $n -lt 60 ]; do sleep 0.1; n=$((n + 1)); done; : > '${ended}'`)
  for (const command of ['editor', 'editor --wait']) {
    const startedAt = Date.now()
    assert.deepEqual(await open(command), { ok: true })
    assert.ok(existsSync(started), 'the editor was not started')
    assert.ok(!existsSync(ended), 'the request waited for the editor to end')
    assert.ok(Date.now() - startedAt < 2500, 'the request took too long')
    await rm(started)
  }
}))

test('tab reads keep the icon theme for a minute, then load it again', () => withEmptyHome(async () => {
  const orcaDir = join(homedir(), 'Library', 'Application Support', 'orca')
  const pack = join(orcaDir, 'plugins', 'a.pack', 'abc')
  await mkdir(pack, { recursive: true })
  await storeSettings({ pluginIconTheme: 'plugin:a.pack/t' })
  await writeFile(join(orcaDir, 'plugins', 'plugins.lock.json'), JSON.stringify({ plugins: { 'a.pack': { contentHash: 'abc' } } }))
  await writeFile(join(pack, 'orca-plugin.json'), JSON.stringify({ contributes: { iconThemes: [{ id: 't', path: 'theme.json' }] } }))
  await writeFile(join(pack, 'old.svg'), 'old')
  await writeFile(join(pack, 'new.svg'), 'new')
  const useIcon = (file: string) => writeFile(join(pack, 'theme.json'), JSON.stringify({ icons: { file } }))

  const { now } = Date
  let time = 1_000_000
  Date.now = () => time
  try {
    const snapshots = [{ worktree: `r1::${project.path}`, tabs: [{ type: 'file', id: 'f', title: 'a.ts', filePath: `${project.path}/a.ts` }] }]
    const { worker } = await mountLinked(() => '', host(), async () => ({ snapshots }))
    const icon = async () => {
      const data = (await worker.request('tabs.load')).w1?.[0]?.fileIcon
      return data && atob(data.slice(data.indexOf(',') + 1))
    }
    await useIcon('old.svg')
    assert.equal(await icon(), 'old')
    await useIcon('new.svg')
    time += 59_999
    assert.equal(await icon(), 'old')
    time += 1
    assert.equal(await icon(), 'new')
    // The new theme has its own minute.
    await useIcon('old.svg')
    time += 59_999
    assert.equal(await icon(), 'new')
    // A look at the panel does not wait for that minute.
    await worker.request('theme.get')
    assert.equal(await icon(), 'old')
    await worker.deactivate()
  } finally {
    Date.now = now
  }
}))

test('the create-worktree shortcut goes to the CLI', () => withEmptyHome(async () => {
  const { worker, calls } = await mountLinked(() => '')
  await worker.request('worktree.new', {})
  assert.deepEqual(calls, [[['computer', 'hotkey', '--app', 'com.stablyai.orca', '--key', 'CmdOrCtrl+N', '--no-screenshot', '--json'], 20_000]])
  await worker.deactivate()
}))

test('what the person asked for rejects with the reason when the CLI fails', () => withEmptyHome(async () => {
  const { worker, calls } = await mountLinked(refuse, host(), async () => refuse())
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
