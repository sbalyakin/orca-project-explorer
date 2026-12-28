// The worker's tab requests, with the link to Orca replaced by recorded answers (shapes from Orca 1.4.317).
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { orcaLink, type OrcaLink } from './orca-link'
import { loadTabs } from './tabs'
import type { WorkspaceTab } from './types'
import { activateWith } from './worker'

const workspaces = [
  { id: 'identity:wt2:local:app', kind: 'worktree', projectId: 'p1', path: '/Users/me/app' },
  { id: 'r2::/Users/me/hacks', kind: 'folder', projectId: 'r2', path: '/Users/me/hacks' },
  { id: 'r2::/Users/me/hacks::workspace:abc', kind: 'folder', projectId: 'r2', path: '/Users/me/hacks' }
].map((row) => ({ ...row, name: row.id, project: 'app', branch: null, hostId: 'local' }))

const chat = (sessionId: string, rest: object = {}) => ({ type: 'agent-session', id: `agent-session:${sessionId}`, sessionId, title: sessionId, agent: 'claude', isActive: false, ...rest })
const pane = (tab: string, leaf: string, activeLeafId: string, rest: object = {}) => ({
  type: 'terminal', id: `${tab}::${leaf}`, parentTabId: tab, leafId: leaf, title: `${tab} ${leaf}`, customTitle: null, parentLayout: { activeLeafId }, isActive: false, status: 'ready', terminal: `term_${leaf}`, ...rest
})
const browser = (id: string, rest: object = {}) => ({ type: 'browser', id, title: id, url: 'https://example.com', isPinned: false, isActive: false, ...rest })
/** One snapshot of `session.tabs.listAll`; without `orders` its one group lists the tabs as given. */
function snapshot(worktree: string, tabs: { type: string; id: string; parentTabId?: string }[], rest: object = {}, orders = [tabs.map((tab) => tab.parentTabId ?? tab.id)]) {
  return { worktree, activeTabId: null, tabGroups: orders.map((tabOrder, index) => ({ id: `g${index}`, tabOrder })), tabs, ...rest }
}

/** Mounts the worker on a fake Orca; `order` records host, runtime and CLI calls as one list. */
async function mount(answers: { snapshots?: unknown; runtime?: Record<string, unknown>; cliError?: string; link?: OrcaLink }) {
  const order: unknown[][] = []
  const link: OrcaLink = answers.link ?? {
    runtime: async (method, params) => {
      order.push(['runtime', method, params])
      const answer = answers.runtime?.[method] ?? { snapshots: answers.snapshots }
      if (answer instanceof Error) throw answer
      return answer
    },
    cli: async (args) => {
      order.push(['cli', ...args])
      if (answers.cliError) throw new Error(answers.cliError)
      return ''
    }
  }
  const host = mockHost({
    capabilities: ['workspace:read', 'workspace:write', 'agent:read', 'storage:own'],
    results: {
      'workspace.list': { workspaces, truncated: false },
      'workspace.open': (params: unknown) => {
        order.push(['workspace.open', params])
        return { opened: true }
      }
    }
  })
  const worker = await mountWorker({ default: (orca) => activateWith(orca, link, async () => 0) }, { host })
  return { worker, order }
}

/** The tabs of the plain worktree `app`, from one snapshot. */
async function appTabs(tabs: Parameters<typeof snapshot>[1], rest?: object, orders?: string[][]) {
  const { worker } = await mount({ snapshots: [snapshot('r1::/Users/me/app', tabs, rest, orders)] })
  const found = await worker.request('tabs.load')
  await worker.deactivate()
  return found['identity:wt2:local:app'] ?? []
}

const idsOf =(tabs: Record<string, { id: string }[]>) => Object.fromEntries(Object.entries(tabs).map(([id, list]) => [id, list.map((tab) => tab.id)]))

test('each workspace gets its own tabs, matched by folder and ::workspace: suffix; others are dropped', async () => {
  const { worker } = await mount({
    snapshots: [
      snapshot('folder:123', [chat('no-path')]),
      snapshot('r9::/Users/me/elsewhere', [chat('no-row')]),
      snapshot('r1::/Users/me/app/', [chat('a')]),
      snapshot('r2::/Users/me/hacks::workspace:abc', [chat('c')]),
      snapshot('r2::/Users/me/hacks', [chat('b')])
    ]
  })
  assert.deepEqual(idsOf(await worker.request('tabs.load')), {
    'identity:wt2:local:app': ['agent-session:a'],
    'r2::/Users/me/hacks': ['agent-session:b'],
    'r2::/Users/me/hacks::workspace:abc': ['agent-session:c']
  })
  await worker.deactivate()
})

test('the panes of a split terminal are one tab, described by the active pane, else the first', async () => {
  const worktree = 'r1::/Users/me/app'
  assert.deepEqual(await appTabs([pane('t1', 'l1', 'l2'), pane('t1', 'l2', 'l2'), pane('t2', 'm1', 'gone'), pane('t2', 'm2', 'gone')]), [
    { kind: 'terminal', id: 't1', worktree, title: 't1 l2', leafId: 'l2', paneKey: 't1:l2', terminal: 'term_l2' },
    { kind: 'terminal', id: 't2', worktree, title: 't2 m1', leafId: 'm1', paneKey: 't2:m1', terminal: 'term_m1' }
  ])
})

test('tabs follow the order of each tab group, groups in the order listed; one in no group comes last', async () => {
  const tabs = [chat('stray'), chat('a'), pane('t1', 'l1', 'l1'), browser('b1'), chat('z')]
  const orders = [['b1', 't1'], ['agent-session:z', 'closed', 'agent-session:a']]
  assert.deepEqual((await appTabs(tabs, {}, orders)).map((tab) => tab.id), ['b1', 't1', 'agent-session:z', 'agent-session:a', 'agent-session:stray'])
})

test('markdown is a file, an unknown type is kept as other, and a tab without a title is named by its kind', async () => {
  const tabs = [browser('b1'), { type: 'file', id: 'f1', title: 'a.ts' }, { type: 'markdown', id: 'm1', title: 'README.md' }, { type: 'canvas', id: 'x1', title: '' }, chat('a', { title: ' ' })]
  assert.deepEqual((await appTabs(tabs)).map(({ kind, title }) => [kind, title]), [
    ['browser', 'b1'], ['file', 'a.ts'], ['file', 'README.md'], ['other', 'Tab'], ['chat', 'Chat']
  ])
})

test('a browser tab names its page and a file tab its path, for the copied tab ID', async () => {
  const tabs = [browser('b1', { browserPageId: 'p1' }), browser('b2', { browserPageId: null }), { type: 'markdown', id: 'm', title: 'a.md', filePath: '/x/a.md' }]
  assert.deepEqual((await appTabs(tabs)).map(({ pageId, filePath }) => [pageId, filePath]), [['p1', undefined], [undefined, undefined], [undefined, '/x/a.md']])
})

test('a file with edits not saved yet is marked', async () => {
  const tabs = [{ type: 'markdown', id: 'm', title: 'README.md', isDirty: true }, { type: 'file', id: 'f', title: 'a.ts', isDirty: false }]
  assert.deepEqual((await appTabs(tabs)).map(({ unsaved }) => unsaved), [true, undefined])
})

test('a diff tab is marked and named as on Orca\'s tab', async () => {
  const file = (id: string, rest: object) => ({ type: 'file', id, title: 'a.ts', ...rest })
  const tabs = await appTabs([file('e', { mode: 'edit' }), file('u', { mode: 'diff', diffSource: 'unstaged' }), file('c', { mode: 'diff', diffSource: 'commit' }), file('x', { mode: 'diff', diffSource: 'combined-all' })])
  assert.deepEqual(tabs.map(({ title, diff }) => [title, diff]), [['a.ts', undefined], ['a.ts (diff)', true], ['a.ts (commit diff)', true], ['a.ts', true]])
})

test('a file tab has the git mark of its file, by its path in the workspace; one on another host has none', async () => {
  const asked: unknown[] = []
  const link: OrcaLink = {
    runtime: async () => ({ snapshots: [{ worktree: 'r1::/Users/me/app', tabs: [
      { type: 'file', id: 'f', title: 'a.ts', relativePath: 'src/a.ts' },
      { type: 'file', id: 'all', title: 'All Changes', mode: 'diff', diffSource: 'combined-all', relativePath: 'All Changes' }
    ] }, { worktree: 'r2::/Users/me/app', tabs: [{ type: 'file', id: 'r', title: 'b.ts', relativePath: 'b.ts' }] }, { worktree: 'r1::/Volumes/x/app', tabs: [{ type: 'file', id: 's', title: 'c.ts', relativePath: 'c.ts' }] }] }),
    cli: async () => ''
  }
  // One remote folder has the same path as the local one, the other the same repo id.
  const listed = [
    { id: 'w', projectId: 'r1', path: '/Users/me/app', hostId: 'local' },
    { id: 'ssh', projectId: 'r2', path: '/Users/me/app', hostId: 'ssh:mac' },
    { id: 'same-id', projectId: 'r1', path: '/Volumes/x/app', hostId: 'ssh:mac' }
  ]
  const found = await loadTabs(link, listed, undefined, async (...args) => (asked.push(args), new Map([['src/a.ts', 'M']])))
  assert.deepEqual(found.ssh.map((tab) => [tab.id, tab.git]), [['f', 'M'], ['all', undefined], ['r', undefined]])
  assert.deepEqual(found['same-id'].map((tab) => [tab.id, tab.git]), [['s', undefined]])
  assert.deepEqual(asked, [['r1::/Users/me/app', '/Users/me/app', ['src/a.ts']]])
  // The paths and `Reveal in Finder` of the menu.
  assert.deepEqual([...found.ssh, ...found['same-id']].map(({ id, relativePath, local }) => [id, relativePath, local]), [
    ['f', 'src/a.ts', true], ['all', undefined, true], ['r', 'b.ts', undefined], ['s', 'c.ts', undefined]
  ])
})

test('a chat carries its agent, state and last activity; a new chat has neither state nor time', async () => {
  const status = (state: string, mainState: string) => ({ chatStatus: { state, mainAgent: { state: mainState, stateStartedAt: 1000 }, updatedAt: 5000 } })
  const tabs = [chat('done', status('done', 'done')), chat('busy', status('working', 'working')), chat('asks', status('blocked', 'blocked')), chat('new')]
  const found = await appTabs(tabs)
  // Orca touches `updatedAt` of an idle chat too, so a finished one is dated by the end of its turn.
  assert.deepEqual(found.map(({ sessionId, state, activeAt }) => [sessionId, state, activeAt]), [
    ['done', 'done', 1000], ['busy', 'working', 5000], ['asks', 'waiting', 5000], ['new', undefined, undefined]
  ])
  assert.equal(found[0].agent, 'claude')
})

test('a chat forked from another says so', async () => {
  assert.deepEqual((await appTabs([chat('a', { forked: true }), chat('b')])).map(({ forked }) => forked), [true, undefined])
})

const FAVICON = `data:image/png;base64,${'iVBORw0KGgo+/'.repeat(150)}==`

test('a browser tab carries the favicon image Orca has ready, unchanged', async () => {
  assert.deepEqual((await appTabs([browser('b1', { faviconUrl: FAVICON })])).map(({ id, favicon }) => [id, favicon]), [['b1', FAVICON]])
})

test('a favicon that is not an image the panel can draw is left out, and every tab stays listed', async () => {
  const values = { address: 'https://example.com/favicon.ico', none: 'data:,', null: null, number: 7, object: { url: FAVICON } }
  const tabs = [...Object.entries(values).map(([id, faviconUrl]) => browser(id, { faviconUrl })), browser('missing'), browser('ready', { faviconUrl: FAVICON })]
  assert.deepEqual((await appTabs(tabs)).map((tab) => [tab.id, 'favicon' in tab]), [
    ['address', false], ['none', false], ['null', false], ['number', false], ['object', false], ['missing', false], ['ready', true]
  ])
})

test('only a browser tab carries a favicon', async () => {
  const faviconUrl = FAVICON
  const tabs = [chat('a', { faviconUrl }), pane('t1', 'l1', 'l1', { faviconUrl }), { type: 'file', id: 'f1', title: 'a.ts', faviconUrl }, { type: 'markdown', id: 'm1', title: 'b.md', faviconUrl }, browser('b1', { faviconUrl })]
  assert.deepEqual((await appTabs(tabs)).map((tab) => [tab.id, 'favicon' in tab]), [
    ['agent-session:a', false], ['t1', false], ['f1', false], ['m1', false], ['b1', true]
  ])
})

test('the tab menu pins a tab and marks its finished agents, in every pane of a split terminal, not a working one nor its workspace', async () => {
  const agent = { agentStatus: { state: 'done', stateStartedAt: 1000 } }
  const tabs = [pane('t1', 'l1', 'l1', agent), pane('t1', 'l2', 'l1', agent), pane('t1', 'l3', 'l1', { agentStatus: { state: 'working', stateStartedAt: 1000 } }), pane('t2', 'l1', 'l1')]
  const { worker, order } = await mount({ snapshots: [snapshot('r1::/Users/me/app', tabs)], runtime: { 'agentActivity.marks': { marks: { acknowledgedAgentsByPaneKey: {} } }, 'agentActivity.setRead': { applied: true } } })
  const [split, shell] = (await worker.request('tabs.load'))['identity:wt2:local:app']
  assert.deepEqual([split.endedPanes, shell.endedPanes], [['t1:l1', 't1:l2'], undefined])
  order.length = 0
  await worker.request('tab.setUnread', { tab: split, unread: true })
  await worker.request('tab.setUnread', { tab: split, unread: false })
  await worker.request('tab.setPinned', { tab: shell, pinned: true })
  assert.deepEqual(order, [
    ['runtime', 'agentActivity.setRead', { paneKeys: ['t1:l1', 't1:l2'], read: false }],
    ['runtime', 'agentActivity.setRead', { paneKeys: ['t1:l1', 't1:l2'], read: true }],
    ['runtime', 'session.tabs.setTabProps', { worktree: 'id:r1::/Users/me/app', tabId: 't2', isPinned: true }]
  ])
  await assert.rejects(() => worker.request('tab.setUnread', { tab: shell, unread: true }), /no finished agent/)
  await worker.deactivate()
})

test('a chat and a terminal carry the colour set in Orca, and the menu sets or clears it', async () => {
  const tabs = [chat('a', { color: '#A855F7' }), pane('t1', 'l1', 'l1', { color: '#22c55e' }), pane('t2', 'l2', 'l2', { color: '#f00' }), chat('odd', { color: 'red;x' }), browser('b', { color: '#22c55e' })]
  const { worker, order } = await mount({ snapshots: [snapshot('r1::/Users/me/app', tabs)] })
  const listed = (await worker.request('tabs.load'))['identity:wt2:local:app']
  assert.deepEqual(listed.map(({ color }) => color), ['#a855f7', '#22c55e', '#ff0000', undefined, undefined])
  order.length = 0
  await worker.request('tab.setColor', { tab: listed[1], color: '#3b82f6' })
  await worker.request('tab.setColor', { tab: listed[1], color: null })
  const set = (color: string | null) => ['runtime', 'session.tabs.setTabProps', { worktree: 'id:r1::/Users/me/app', tabId: 't1', color }]
  assert.deepEqual(order, [set('#3b82f6'), set(null)])
  await assert.rejects(() => worker.request('tab.setColor', { tab: listed[1], color: 'red' }), /not a tab color/)
  await worker.deactivate()
})

test('the session ID copied is the agent\'s own: a chat\'s from its history, a terminal\'s from its shown pane, from another only when no agent is shown', async () => {
  const agent = (id: string) => ({ agentStatus: { state: 'done', providerSession: { key: 'session_id', id } } })
  const tabs = [
    chat('a'), pane('t1', 'l1', 'l2', agent('first')), pane('t1', 'l2', 'l2', agent('shown')), pane('t2', 'l1', 'l1'),
    pane('t3', 'l1', 'l2', agent('behind')), pane('t3', 'l2', 'l2'),
    pane('t4', 'l1', 'l2', agent('other')), pane('t4', 'l2', 'l2', { agentStatus: { state: 'working' } }),
    pane('t5', 'l1', 'l2', agent('live')), pane('t5', 'l2', 'l2', { agentStatus: { ...agent('quit').agentStatus, resumeRetired: true } })
  ]
  const { worker, order } = await mount({ snapshots: [snapshot('r1::/Users/me/app', tabs)], runtime: { 'agentSession.history': { ok: true, page: {}, providerSession: { id: 'claude-1' } } } })
  const [talk, split, shell, behind, starting, quit] = (await worker.request('tabs.load'))['identity:wt2:local:app']
  order.length = 0
  assert.deepEqual(await worker.request('tab.sessionId', { tab: talk }), { sessionId: 'claude-1' })
  assert.deepEqual(order, [['runtime', 'agentSession.history', { sessionId: 'a', direction: 'tail', limit: 1 }]])
  assert.deepEqual(await worker.request('tab.sessionId', { tab: split }), { sessionId: 'shown' })
  assert.deepEqual(await worker.request('tab.sessionId', { tab: behind }), { sessionId: 'behind' })
  assert.deepEqual(await worker.request('tab.sessionId', { tab: quit }), { sessionId: 'live' })
  await assert.rejects(() => worker.request('tab.sessionId', { tab: shell }), /no session ID yet/)
  await assert.rejects(() => worker.request('tab.sessionId', { tab: starting }), /no session ID yet/)
  await worker.deactivate()
})

test('the active tab comes from the snapshot, a split terminal by its parent; pinned tabs say so', async () => {
  const tabs = [chat('a', { isPinned: true, isActive: true }), pane('t1', 'l1', 'l1'), pane('t1', 'l2', 'l1')]
  const marks = async (activeTabId: string) => (await appTabs(tabs, { activeTabId })).map(({ id, active, pinned }) => [id, active, pinned])
  assert.deepEqual(await marks('t1::l2'), [['agent-session:a', undefined, true], ['t1', true, undefined]])
  assert.deepEqual(await marks('agent-session:a'), [['agent-session:a', true, true], ['t1', undefined, undefined]])
})

test('a tab is unread when an agent in it finished after the user last looked; without Orca\'s read times none is', async () => {
  const ended = (id: string) => ({ chatStatus: { state: id === 'busy' || id === 'background' ? 'working' : 'done', mainAgent: { state: id === 'busy' ? 'working' : 'done', stateStartedAt: 1000 }, updatedAt: 5000 } })
  const agent = (rest: object = {}) => ({ agentStatus: { state: 'done', stateStartedAt: 1000, ...rest } })
  const chats = ['fresh', 'seen', 'never', 'busy', 'background', 'nameless']
  const tabs = [
    ...chats.map((id) => chat(id, ended(id))), chat('new'),
    pane('t1', 'l1', 'l1'), pane('t1', 'l2', 'l1', agent()), pane('t2', 'l1', 'l1', agent()), pane('t3', 'l1', 'l1', agent({ restoredUnconfirmed: true }))
  ]
  const associations = [...chats.slice(0, 5), 'new'].map((sessionId) => ({ sessionId, paneKey: `p:${sessionId}` }))
  const snapshots = [snapshot('r1::/Users/me/app', tabs, { agentSenderAssociations: { associations } })]
  const unread = async (marks: unknown) => {
    const { worker } = await mount({ snapshots, runtime: { 'agentActivity.marks': marks } })
    const found = (await worker.request('tabs.load'))['identity:wt2:local:app']
    await worker.deactivate()
    assert.equal(found.length, 10)
    return found.filter((tab) => tab.unread).map((tab) => tab.id)
  }
  const acknowledgedAgentsByPaneKey = { 'p:fresh': 999, 'p:seen': 1000, 't1:l2': 999, 't2:l1': 1001 }
  assert.deepEqual(await unread({ marks: { acknowledgedAgentsByPaneKey } }), ['agent-session:fresh', 'agent-session:never', 'agent-session:background', 't1'])
  assert.deepEqual(await unread(new Error('method_not_found')), [])
})

test('a tab list Orca refuses or answers in another shape is an error, not an empty list', async () => {
  const changed = await mount({ snapshots: 'moved' })
  await assert.rejects(() => changed.worker.request('tabs.load'), /unknown tab list/)
  await changed.worker.deactivate()
  const refused = await mount({ runtime: { 'session.tabs.listAll': new Error('method_not_found') } })
  await assert.rejects(() => refused.worker.request('tabs.load'), /method_not_found/)
  await refused.worker.deactivate()
})

test('the runtime client stays on this Mac whatever the environment says, and each call has the 10 s limit', async () => {
  const used: unknown[] = []
  const limits: unknown[] = []
  /** Takes a remote address as Orca's client does: a left-out argument falls back to the environment. */
  class RecordedClient {
    constructor(_: undefined, _timeout: number, pairing: unknown = process.env.ORCA_PAIRING_CODE ?? process.env.ORCA_REMOTE_PAIRING, environment: unknown = process.env.ORCA_ENVIRONMENT) {
      used.push(pairing, environment)
    }
    async call(_method: string, _params: object, options?: { timeoutMs: number }) {
      limits.push(options?.timeoutMs)
      return { result: { snapshots: [] } }
    }
  }
  const names = ['ORCA_PAIRING_CODE', 'ORCA_REMOTE_PAIRING', 'ORCA_ENVIRONMENT']
  const before = names.map((name) => process.env[name])
  for (const name of names) process.env[name] = 'elsewhere'
  try {
    const { worker } = await mount({ link: orcaLink(() => RecordedClient) })
    await worker.request('tabs.load')
    await worker.deactivate()
    // Two calls: the tab list and the read times.
    assert.deepEqual(used, [null, null, null, null])
    assert.deepEqual(limits, [10_000, 10_000])
  } finally {
    names.forEach((name, index) => {
      if (before[index] === undefined) delete process.env[name]
      else process.env[name] = before[index]
    })
  }
})

const worktree = 'r2::/Users/me/hacks::workspace:abc'
const chatTab: WorkspaceTab = { kind: 'chat', id: 'agent-session:s1', worktree, title: 'Fix', sessionId: 's1' }
const terminalTab: WorkspaceTab = { kind: 'terminal', id: 't1', worktree, title: 'zsh', leafId: 'l2', paneKey: 't1:l2', terminal: 'term_1' }
const browserTab: WorkspaceTab = { kind: 'browser', id: 'b1', worktree, title: 'Docs' }
/** The read of the pin before every close. */
const listCall = ['runtime', 'session.tabs.listAll', {}]

test('opening a tab shows its workspace first, then the tab; a terminal also names its pane', async () => {
  // The reply still names the previous tab: Orca answers before it has switched.
  const { worker, order } = await mount({ runtime: { 'session.tabs.activate': { activeTabId: 'agent-session:previous' } } })
  assert.deepEqual(await worker.request('tab.open', { workspaceId: 'w1', tab: chatTab }), { opened: true })
  await worker.request('tab.open', { workspaceId: 'w1', tab: terminalTab })
  assert.deepEqual(order, [
    ['workspace.open', { workspaceId: 'w1' }],
    ['runtime', 'session.tabs.activate', { worktree: `id:${worktree}`, tabId: 'agent-session:s1' }],
    ['workspace.open', { workspaceId: 'w1' }],
    ['runtime', 'session.tabs.activate', { worktree: `id:${worktree}`, tabId: 't1', leafId: 'l2' }]
  ])
  await worker.deactivate()
})

test('a tab that cannot be shown is reported, and its workspace stays open', async () => {
  const { worker, order } = await mount({ runtime: { 'session.tabs.activate': new Error('tab_not_found') } })
  await assert.rejects(() => worker.request('tab.open', { workspaceId: 'w1', tab: chatTab }), /tab_not_found/)
  assert.deepEqual(order.map(([call]) => call), ['workspace.open', 'runtime'])
  await worker.deactivate()
})

test('a chat and a terminal are renamed by an internal call with a trimmed name; a blank one is refused', async () => {
  const { worker, order } = await mount({})
  await worker.request('tab.rename', { tab: chatTab, name: '  Release ' })
  await worker.request('tab.rename', { tab: terminalTab, name: 'build\n' })
  assert.deepEqual(order, [
    ['runtime', 'agentSession.rename', { sessionId: 's1', name: 'Release' }],
    ['runtime', 'terminal.rename', { terminal: 'term_1', title: 'build' }]
  ])
  await assert.rejects(() => worker.request('tab.rename', { tab: chatTab, name: '  ' }), /name is required/)
  await assert.rejects(() => worker.request('tab.rename', { tab: browserTab, name: 'x' }), /cannot be renamed/)
  assert.equal(order.length, 2)
  await worker.deactivate()
})

test('a chat name that starts with -- goes to the CLI whole in one argument', async () => {
  const { worker, order } = await mount({ runtime: { 'agentSession.rename': new Error('method_not_found') } })
  await worker.request('tab.rename', { tab: chatTab, name: '--help me' })
  assert.deepEqual(order.slice(1), [['cli', 'chat', 'rename', '--session', 's1', '--name=--help me', '--json']])
  await worker.deactivate()
})

test('a terminal name that starts with -- goes to the CLI whole in one argument', async () => {
  const { worker, order } = await mount({ runtime: { 'terminal.rename': new Error('method_not_found') } })
  await worker.request('tab.rename', { tab: terminalTab, name: '--help me' })
  assert.deepEqual(order.slice(1), [['cli', 'terminal', 'rename', '--terminal', 'term_1', '--title=--help me', '--json']])
  await worker.deactivate()
})

test('a chat name Orca did not apply is reported', async () => {
  const { worker } = await mount({ runtime: { 'agentSession.rename': { applied: false } } })
  await assert.rejects(() => worker.request('tab.rename', { tab: chatTab, name: 'x' }), /no visible text/)
  await worker.deactivate()
})

test('a terminal close goes to the CLI when the call fails, but not after a timeout, a dropped connection, an Orca restart or an unconfirmed stop', async () => {
  const cliCalls = async (answer: unknown, error?: RegExp) => {
    const { worker, order } = await mount({ runtime: { 'terminal.closeTab': answer } })
    if (error) await assert.rejects(() => worker.request('tab.close', { tab: terminalTab }), error)
    else assert.deepEqual(await worker.request('tab.close', { tab: terminalTab }), { ok: true })
    await worker.deactivate()
    return order.filter(([call]) => call === 'cli')
  }
  const command = [['cli', 'terminal', 'close', '--terminal', 'term_1', '--tab', '--json']]
  const unavailable = (message: string) => Object.assign(new Error(message), { code: 'runtime_unavailable' })
  assert.deepEqual(await cliCalls(new Error('method_not_found')), command)
  assert.deepEqual(await cliCalls(unavailable('This terminal could not connect to Orca.')), command)
  assert.deepEqual(await cliCalls(unavailable('Orca closed the connection before responding.'), /closed the connection/), [])
  assert.deepEqual(await cliCalls(unavailable('The Orca runtime changed while the request was in flight.'), /changed while/), [])
  assert.deepEqual(await cliCalls(Object.assign(new Error('Timed out'), { code: 'runtime_timeout' }), /Timed out/), [])
  assert.deepEqual(await cliCalls({ close: { ptyKilled: false, ptyStopVerdict: 'live' } }, /did not confirm/), [])
  assert.deepEqual(await cliCalls({ close: { ptyKilled: true, ptyStopVerdict: 'live' } }), [])
})

test('a terminal closes whole, a chat and a browser tab by a call that says the user asked', async () => {
  const { worker, order } = await mount({ runtime: { 'session.tabs.close': { closed: true, retirementConfirmed: true } } })
  for (const tab of [terminalTab, chatTab, browserTab]) assert.deepEqual(await worker.request('tab.close', { tab }), { ok: true })
  assert.deepEqual(order, [
    listCall,
    ['runtime', 'terminal.closeTab', { terminal: 'term_1' }],
    listCall,
    ['runtime', 'session.tabs.close', { worktree: `id:${worktree}`, tabId: 'agent-session:s1', reason: 'user' }],
    listCall,
    ['runtime', 'session.tabs.close', { worktree: `id:${worktree}`, tabId: 'b1', reason: 'user' }]
  ])
  await assert.rejects(() => worker.request('tab.close', { tab: { ...browserTab, kind: 'other' } }), /cannot be closed/)
  assert.equal(order.length, 6)
  await worker.deactivate()
})

test('a file closes at once only when Orca says it is saved now; unsaved edits go only with `discard`', async () => {
  const fileTab: WorkspaceTab = { ...browserTab, kind: 'file', id: 'f1' }
  const close = async (listed: object[], discard?: true) => {
    const { worker, order } = await mount({ runtime: { 'session.tabs.listAll': { snapshots: [snapshot(worktree, listed as { type: string; id: string }[])] }, 'session.tabs.close': { closed: true } } })
    try {
      const answer = await worker.request('tab.close', { tab: fileTab, ...(discard ? { discard } : {}) })
      return [answer, order.filter(([, method]) => method === 'session.tabs.close').map(([, , params]) => params)]
    } finally {
      await worker.deactivate()
    }
  }
  const call = { worktree: `id:${worktree}`, tabId: 'f1', reason: 'user' }
  const file = { type: 'file', id: 'f1' }
  assert.deepEqual(await close([{ ...file, isDirty: false }]), [{ ok: true }, [call]])
  assert.deepEqual(await close([{ ...file, isDirty: true }]), [{ unsaved: true }, []])
  // An Orca that stops telling must not cost the user their edits.
  assert.deepEqual(await close([file]), [{ unsaved: true }, []])
  assert.deepEqual(await close([{ ...file, isDirty: true }], true), [{ ok: true }, [{ ...call, force: true }]])
  await assert.rejects(() => close([]), /no longer lists/)
})

test('a pinned tab is unpinned to be closed, and pinned again when the close fails', async () => {
  const pin = (tabId: string, isPinned: boolean) => ['runtime', 'session.tabs.setTabProps', { worktree: `id:${worktree}`, tabId, isPinned }]
  const listed = [browser('b1', { isPinned: true }), pane('t1', 'l1', 'l2', { isPinned: true }), pane('t1', 'l2', 'l2', { isPinned: true })]
  const good = await mount({ snapshots: [snapshot(worktree, listed)], runtime: { 'session.tabs.close': { closed: true } } })
  // The panel's list is old: Orca says the tab is pinned now.
  await good.worker.request('tab.close', { tab: browserTab })
  assert.deepEqual(good.order, [listCall, pin('b1', false), ['runtime', 'session.tabs.close', { worktree: `id:${worktree}`, tabId: 'b1', reason: 'user' }]])
  await good.worker.deactivate()
  const bad = await mount({ snapshots: [snapshot(worktree, listed)], runtime: { 'terminal.closeTab': new Error('terminal_not_found') }, cliError: 'terminal_not_found' })
  await assert.rejects(() => bad.worker.request('tab.close', { tab: { ...terminalTab, pinned: true } }), /terminal_not_found$/)
  assert.deepEqual(bad.order.filter(([, method]) => method === 'session.tabs.setTabProps'), [pin('t1', false), pin('t1', true)])
  await bad.worker.deactivate()
})

test('a tab the user unpinned since the panel\'s last read is not pinned again by a failed close', async () => {
  const { worker, order } = await mount({ snapshots: [snapshot(worktree, [browser('b1')])], runtime: { 'session.tabs.close': new Error('tab_not_found') } })
  await assert.rejects(() => worker.request('tab.close', { tab: { ...browserTab, pinned: true } }), /tab_not_found/)
  assert.deepEqual(order.map(([, method]) => method), ['session.tabs.listAll', 'session.tabs.close'])
  await worker.deactivate()
})

test('a failed close that cannot pin the tab again says both', async () => {
  const link: OrcaLink = {
    ...orcaLink(),
    runtime: async (method, params) => {
      if (method === 'session.tabs.listAll') return { snapshots: [snapshot(worktree, [browser('b1', { isPinned: true })])] }
      if (method === 'session.tabs.close') throw new Error('close_failed')
      if (params.isPinned === true) throw new Error('pin_failed')
      return {}
    }
  }
  const { worker } = await mount({ link })
  await assert.rejects(() => worker.request('tab.close', { tab: browserTab }), /close_failed; the tab was left unpinned/)
  await worker.deactivate()
})

/** A link whose tab `t1` has a pane per process: an answer, or null for `terminal_gone`. */
function processLink(processes: Record<string, unknown>): OrcaLink {
  const panes = Object.keys(processes).map((terminal) => pane('t1', terminal.slice(5), 'a'))
  return {
    ...orcaLink(),
    runtime: async (method, params) => {
      if (method === 'session.tabs.listAll') return { snapshots: [snapshot(worktree, [...panes, pane('other', 'x', 'x')])] }
      if (method !== 'terminal.inspectProcess') return {}
      const process = processes[String(params.terminal)]
      if (!process) throw new Error('terminal_gone')
      return { process }
    }
  }
}

test('a terminal is idle only when Orca proved every pane empty, and running only when it saw work; the tab list says the latter', async () => {
  const idle = { foregroundProcess: null, hasChildProcesses: false, childProcessEvidence: 'no-children', idleShellProven: true }
  const python = { foregroundProcess: 'Python', hasChildProcesses: true, childProcessEvidence: 'children' }
  const background = { foregroundProcess: null, hasChildProcesses: true, childProcessEvidence: 'children' }
  const unchecked = { foregroundProcess: null, hasChildProcesses: true, childProcessEvidence: 'unverifiable' }
  const cases: [Record<string, unknown>, boolean, boolean, string[]][] = [
    [{ term_a: idle }, true, false, []],
    [{ term_a: idle, term_b: idle }, true, false, []],
    [{ term_a: idle, term_b: python }, false, true, ['Python']],
    [{ term_a: python, term_b: python }, false, true, ['Python']],
    [{ term_a: background }, false, true, []],
    [{ term_a: unchecked }, false, false, []],
    [{ term_a: { ...unchecked, hasChildProcesses: false } }, false, false, []],
    // `terminal_gone`, and a tab that is no longer listed.
    [{ term_a: idle, term_b: null }, false, false, []],
    [{}, false, false, []]
  ]
  for (const [processes, isIdle, running, programs] of cases) {
    const { worker } = await mount({ link: processLink(processes) })
    assert.deepEqual(await worker.request('tab.activity', { tab: { ...terminalTab, id: 't1' } }), { idle: isIdle, running, programs })
    const listed = Object.values(await worker.request('tabs.load')).flat().find(({ id }) => id === 't1')
    assert.deepEqual(listed?.running, running ? programs : undefined)
    await worker.deactivate()
  }
})

test('a terminal Orca is slow to check does not hold up the tab list', async () => {
  const link = processLink({ term_a: {} })
  const stuck: OrcaLink = { ...link, runtime: (method, params) => (method === 'terminal.inspectProcess' ? new Promise(() => {}) : link.runtime(method, params)) }
  const { worker } = await mount({ link: stuck })
  const listed = Object.values(await worker.request('tabs.load')).flat()
  assert.deepEqual(listed.map(({ id, running }) => [id, running]), [['t1', undefined], ['other', undefined]])
  await worker.deactivate()
})

test('a second close of a tab during the first shares its outcome; a later one asks Orca again', async () => {
  let answer = (_: unknown): void => {}
  const { worker, order } = await mount({ runtime: { 'session.tabs.close': new Promise((done) => (answer = done)) } })
  const asked = () => order.filter(([, method]) => method === 'session.tabs.close').length
  const closes = [worker.request('tab.close', { tab: chatTab }), worker.request('tab.close', { tab: chatTab })]
  // A timer runs only after both requests have reached the worker's handler.
  await new Promise((done) => setTimeout(done))
  assert.equal(asked(), 1)
  const other = worker.request('tab.close', { tab: browserTab })
  answer({ closed: true })
  assert.deepEqual(await Promise.all([...closes, other]), [{ ok: true }, { ok: true }, { ok: true }])
  assert.equal(asked(), 2)
  await worker.request('tab.close', { tab: chatTab })
  assert.equal(asked(), 3)
  await worker.deactivate()
})

test('a close Orca refuses is a failure even when the reply says closed', async () => {
  const replies: [unknown, RegExp][] = [
    [{ closed: true, refused: true, refusalReason: 'missing-intent' }, /did not close the tab: missing-intent/],
    [{ closed: false }, /did not close the tab/],
    [new Error('tab_not_found'), /tab_not_found/]
  ]
  for (const [reply, reason] of replies) {
    const { worker } = await mount({ runtime: { 'session.tabs.close': reply } })
    await assert.rejects(() => worker.request('tab.close', { tab: chatTab }), reason)
    await worker.deactivate()
  }
})

test('a failed CLI rename or close passes on why', async () => {
  const { worker } = await mount({ runtime: { 'terminal.rename': new Error('method_not_found'), 'agentSession.rename': new Error('method_not_found'), 'terminal.closeTab': new Error('method_not_found') }, cliError: 'terminal_not_found' })
  await assert.rejects(() => worker.request('tab.rename', { tab: chatTab, name: 'x' }), /terminal_not_found/)
  await assert.rejects(() => worker.request('tab.close', { tab: terminalTab }), /terminal_not_found/)
  await worker.deactivate()
})

test('a terminal Orca has not started yet is neither renamed nor closed', async () => {
  const { worker, order } = await mount({})
  const { terminal: _, ...tab } = terminalTab
  await assert.rejects(() => worker.request('tab.rename', { tab, name: 'x' }), /not started/)
  await assert.rejects(() => worker.request('tab.close', { tab }), /not started/)
  assert.deepEqual(order, [listCall])
  await worker.deactivate()
})

test('one read of the agent list gives the workspace texts and every agent for its tab; the tab list reads it never', async () => {
  const agents = [
    { kind: 'chat', orcaSessionId: 's1', paneKey: 'structured-agent-session-s1:x', state: 'working', worktreeId: 'r1::/Users/me/app', title: 'Fix', lastAssistantMessage: '**On** it\n', updatedAt: 7 },
    { kind: 'terminal', paneKey: 't1:l1', state: 'blocked', worktreeId: 'r1::/Users/me/app', updatedAt: 9 },
    { kind: 'terminal', state: 'done', worktreeId: 'r1::/Users/me/app' }
  ]
  const { worker, order } = await mount({ snapshots: [], runtime: { 'agent.list': { agents } } })
  assert.deepEqual(await worker.request('agents.text'), {
    texts: { 'identity:wt2:local:app': { title: 'Fix', message: 'On it', messageAt: 7, chats: 1 } },
    agents: [
      { paneKey: 'structured-agent-session-s1:x', sessionId: 's1', state: 'working', updatedAt: 7, message: 'On it' },
      { paneKey: 't1:l1', state: 'waiting', updatedAt: 9 }
    ]
  })
  await worker.request('tabs.load')
  assert.deepEqual(order.filter(([call, method]) => call === 'cli' || method === 'agent.list'), [['runtime', 'agent.list', {}]])
  await worker.deactivate()
})
