import { assert, test } from 'orca/testing'
import { isOpenable, type Attention, type TabAgent, type TreeNode, type WorkspaceNode, type WorkspaceTab } from '../types'
import { closeQuestion, hiddenTabKinds, type TabsView } from './tab-rows'
import { allCollapsed, canRename, containerKeys, foldKey, isCurrentRow, isInCurrentCard, keepLooks, latestActiveAt, matchRowKeys, navigate, pathTo, projectOf, projectsOf, isUnreadRow, rowDescription, rowMarksChanged, rowMarksOnly, rowRenderKey, toggleAllCollapsed, visibleRows, workspaceChoices, type RowMarks } from './rows'

function ws(id: string, label: string, attention: Attention = 'none', children: TreeNode[] = []): WorkspaceNode {
  return { kind: 'workspace', key: `ws:${id}`, workspaceId: id, label, linked: false, attention, children }
}
function group(key: string, children: TreeNode[]): TreeNode {
  return { kind: 'group', key, label: key, children }
}

const tree = [group('g1', [group('g2', [ws('a', 'alpha', 'unread'), ws('b', 'beta')]), ws('c', 'gamma')])]
const NO_MARKS: RowMarks = { selectedKey: null, chosen: new Set(), currentWorkspaceId: null, menuKey: null }
const keys = (rows: ReturnType<typeof visibleRows>): string[] => rows.map((row) => row.node.key)

test('rows follow what is expanded, with their depth', () => {
  const rows = visibleRows(tree, new Set(), '')
  assert.deepEqual(keys(rows), ['g1', 'g2', 'ws:a', 'ws:b', 'ws:c'])
  assert.deepEqual(rows.map((row) => row.depth), [0, 1, 2, 2, 1])
  assert.deepEqual(keys(visibleRows(tree, new Set(['g2']), '')), ['g1', 'g2', 'ws:c'])
})

test('a folded folder shows the strongest status below it', () => {
  const rows = visibleRows(tree, new Set(['g2']), '')
  assert.equal(rows[1].attention, 'unread')
  assert.equal(visibleRows(tree, new Set(), '')[1].attention, 'none')
})

test('a filter keeps matches and the folders above them, even folded ones', () => {
  assert.deepEqual(keys(visibleRows(tree, new Set(['g1']), 'BET')), ['g1', 'g2', 'ws:b'])
  assert.deepEqual(keys(visibleRows(tree, new Set(), 'nothing')), [])
  assert.deepEqual(keys(visibleRows(tree, new Set(), 'g2')), ['g1', 'g2', 'ws:a', 'ws:b'])
})

test('a row describes itself with its branch and status in words', () => {
  const branched: TreeNode = { ...ws('d', 'delta', 'permission'), detail: 'main' } as TreeNode
  assert.equal(rowDescription(visibleRows([branched], new Set(), '')[0]), 'delta · main · Waiting for permission')
  const rows = visibleRows(tree, new Set(['g2']), '')
  assert.equal(rowDescription(rows[1]), 'g2 · Unread inside')
  assert.equal(rowDescription(rows[2]), 'gamma')
})

test('container keys and the path to a workspace', () => {
  assert.deepEqual(containerKeys(tree), ['g1', 'g2'])
  assert.deepEqual(pathTo(tree, (node) => node.kind === 'workspace' && node.workspaceId === 'b'), ['g1', 'g2'])
  assert.equal(pathTo(tree, (node) => node.key === 'missing'), null)
})

test('all collapsed only when every folder is folded', () => {
  assert.equal(allCollapsed(tree, new Set()), false)
  assert.equal(allCollapsed(tree, new Set(['g1'])), false)
  assert.equal(allCollapsed(tree, new Set(['g1', 'g2'])), true)
  assert.equal(allCollapsed([ws('a', 'A')], new Set()), false)
})

test('toggleAllCollapsed only changes keys in the given tree and preserves outside keys', () => {
  const initial = new Set(['section:favorites', 'fav:ws:p'])
  const collapsed = toggleAllCollapsed(tree, initial)
  assert.deepEqual([...collapsed].sort(), ['fav:ws:p', 'g1', 'g2', 'section:favorites'])
  const expanded = toggleAllCollapsed(tree, collapsed)
  assert.deepEqual([...expanded].sort(), ['fav:ws:p', 'section:favorites'])
})

test('a tree without looks takes them from the earlier tree by row key', () => {
  const earlier = [group('g', [{ ...ws('a', 'alpha'), icon: { type: 'emoji', emoji: '📚' }, color: '#8b5cf6' } as TreeNode])]
  const fresh = [group('g', [ws('a', 'alpha', 'unread'), ws('b', 'beta')])]
  keepLooks(fresh, earlier)
  const [a, b] = fresh[0].children
  assert.deepEqual(a, { ...ws('a', 'alpha', 'unread'), icon: { type: 'emoji', emoji: '📚' }, color: '#8b5cf6' })
  assert.deepEqual(b, ws('b', 'beta'))
})

test('only changes to the selection, open workspace and menu can skip computing rows', () => {
  assert.equal(rowMarksOnly({ selectedKey: 'ws:a', currentWorkspaceId: 'a', menuKey: null }), true)
  assert.equal(rowMarksOnly({ menuKey: 'fav:ws:b' }), true)
  assert.equal(rowMarksOnly({ selectedKey: 'ws:a', chosen: new Set(['a']) }), true)
  assert.equal(rowMarksOnly({ selectedKey: 'ws:a', collapsed: new Set() }), false)
  assert.equal(rowMarksOnly({ filter: 'beta' }), false)
  assert.equal(rowMarksOnly({ tree: { nodes: tree } }), false)
})

test('moving the selection alone updates both the old and new rows', () => {
  const before = { ...NO_MARKS, selectedKey: 'ws:a' }
  const after = { ...before, selectedKey: 'g' }
  assert.equal(rowMarksChanged(ws('a', 'alpha'), before, after), true)
  assert.equal(rowMarksChanged(group('g', []), before, after), true)
})

test('selecting a workspace updates both of its rows and no other', () => {
  const after = { ...NO_MARKS, chosen: new Set(['a']) }
  const changed = (node: TreeNode) => rowMarksChanged(node, NO_MARKS, after)
  assert.deepEqual([ws('a', 'alpha'), { ...ws('a', 'alpha'), key: 'fav:ws:a' }, ws('b', 'beta'), group('a', [])].map(changed), [true, true, false, false])
})

test('opening and closing a menu updates an already selected row', () => {
  const row = ws('b', 'beta')
  const closed = { ...NO_MARKS, selectedKey: row.key }
  const open = { ...closed, menuKey: row.key }
  assert.equal(rowMarksChanged(row, closed, open), true)
  assert.equal(rowMarksChanged(row, open, closed), true)
})

test('switching workspaces alone updates both workspaces but not the folding parent', () => {
  const primary: WorkspaceNode = { ...(ws('p', 'project') as WorkspaceNode), linked: true, primary: true, key: 'ws:p:primary' }
  const parent = ws('p', 'project', 'none', [primary])
  const before = { ...NO_MARKS, currentWorkspaceId: 'a' }
  const after = { ...before, currentWorkspaceId: 'p' }
  assert.equal(rowMarksChanged(ws('a', 'alpha'), before, after), true)
  assert.equal(rowMarksChanged(primary, before, after), true)
  assert.equal(rowMarksChanged(parent, before, after), false)
  assert.equal(rowMarksChanged(primary, after, after), false)
})

const view = {
  ...NO_MARKS, detailMode: 'branch', folderMark: 'arrows',
  guides: 'none', showTime: true, showWave: true, showTabIcons: true, draggable: false, favoritesDraggable: true,
  hiddenDraggable: true, titles: new Map(), favorites: new Set<string>()
} as const

test('folding and unfolding a folder keeps unrelated rows even when their positions shift', () => {
  const nodes = [group('g', [ws('a', 'Alpha')]), ws('b', 'Beta'), ws('c', 'Gamma')]
  const snapshots = (collapsed: string[]) => visibleRows(nodes, new Set(collapsed), '').map((row) => rowRenderKey(row, view, false))
  const open = snapshots([])
  const folded = snapshots(['g'])
  assert.deepEqual(matchRowKeys(open, folded), { reuse: [-1, 2, 3], remove: [0, 1] })
  assert.deepEqual(matchRowKeys(folded, open), { reuse: [-1, -1, 1, 2], remove: [0] })
})

test('reordering consumes each row once and drops rows invalidated by selection changes', () => {
  assert.deepEqual(matchRowKeys(['a', undefined, 'c'], ['c', 'a', 'b']), { reuse: [2, 0, -1], remove: [1] })
  assert.deepEqual(matchRowKeys(['a'], ['a', 'a']), { reuse: [0, -1], remove: [] })
  assert.deepEqual(matchRowKeys(['a', 'a'], ['a']), { reuse: [0], remove: [1] })
  assert.deepEqual(matchRowKeys(['b', 'a', 'a'], ['a']), { reuse: [1], remove: [0, 2] })
  assert.deepEqual(matchRowKeys(['a', 'a'], ['b', 'c', 'a']), { reuse: [-1, -1, 0], remove: [1] })
})

test('changing one title invalidates only rows showing that title', () => {
  const titles = new Map([['a', { title: 'First', message: 'Hello' }]])
  const state = { ...view, titles, detailMode: 'title' } as const
  const [a, b] = visibleRows([ws('a', 'Alpha'), ws('b', 'Beta')], new Set(), '')
  const key = rowRenderKey(a, state, false)
  const other = rowRenderKey(b, state, false)
  const messages = { ...state, detailMode: 'message' } as const
  const message = rowRenderKey(a, messages, false)
  titles.set('a', { title: 'Second', message: 'Hello' })
  assert.notEqual(rowRenderKey(a, state, false), key)
  assert.equal(rowRenderKey(b, state, false), other)
  assert.equal(rowRenderKey(a, messages, false), message)
  titles.clear()
  assert.notEqual(rowRenderKey(a, messages, false), message)
})

test('row reuse accounts for marks, tooltip data, layout and dragging', () => {
  const node = ws('b', 'Beta')
  const [row] = visibleRows([node], new Set(), '')
  const key = rowRenderKey(row, view, false)
  for (const change of [
    { selectedKey: node.key }, { chosen: new Set(['b']) }, { currentWorkspaceId: 'b' }, { menuKey: node.key }, { groupsDraggable: true }, { guides: 'visible' }, { showWave: false }
  ] as const) {
    assert.notEqual(rowRenderKey(row, { ...view, ...change }, false), key)
  }
  assert.notEqual(rowRenderKey(row, view, true), key)
  assert.notEqual(rowRenderKey({ ...row, node: { ...node, terminals: 2 } }, view, false), key)
})

test('a group depends on child activity and folded status, not every child field', () => {
  const child = ws('a', 'Alpha')
  const key = () => {
    const [row] = visibleRows([{ kind: 'group', key: 'g', label: 'Group', userGroup: true, children: [child] }], new Set(['g']), '')
    return rowRenderKey(row, view, false)
  }
  const initial = key()
  child.label = 'Renamed'
  assert.equal(key(), initial)
  child.activeAt = 1000
  const active = key()
  assert.notEqual(active, initial)
  child.attention = 'unread'
  assert.notEqual(key(), active)
})

test('arrow keys move, fold and unfold', () => {
  const rows = visibleRows(tree, new Set(), '')
  assert.equal(navigate(rows, null, 'down').selectedKey, 'g1')
  assert.equal(navigate(rows, 'ws:b', 'down').selectedKey, 'ws:c')
  assert.equal(navigate(rows, 'ws:c', 'down').selectedKey, 'ws:c')
  assert.equal(navigate(rows, 'g1', 'up').selectedKey, 'g1')
  assert.equal(navigate(rows, 'ws:c', 'home').selectedKey, 'g1')
  assert.equal(navigate(rows, 'g1', 'end').selectedKey, 'ws:c')
  assert.deepEqual(navigate(rows, 'g2', 'left').toggle, { key: 'g2', expanded: false })
  assert.equal(navigate(rows, 'ws:a', 'left').selectedKey, 'g2')
  assert.equal(navigate(rows, 'g2', 'right').selectedKey, 'ws:a')
  const folded = visibleRows(tree, new Set(['g2']), '')
  assert.deepEqual(navigate(folded, 'g2', 'right').toggle, { key: 'g2', expanded: true })
})

test('projects are main checkouts; a worktree belongs to the project above it', () => {
  const linked: TreeNode = { ...ws('w', 'feature'), linked: true } as TreeNode
  const nested = [group('g', [ws('p', 'proj', 'none', [linked]), ws('q', 'other')])]
  assert.deepEqual(projectsOf(nested).map((node) => node.workspaceId), ['p', 'q'])
  assert.equal(projectOf(nested, 'w')?.workspaceId, 'p')
  assert.equal(projectOf(nested, 'q')?.workspaceId, 'q')
  assert.equal(projectOf(nested, 'missing'), null)
  assert.equal(projectOf(nested, null), null)
})

test('a list of workspaces names a main checkout as its project and a worktree after its project, in order of the labels', () => {
  const nested = [group('g', [ws('z', 'zebra'), ws('p', 'proj', 'none', [{ ...ws('w', 'fix'), linked: true }])])]
  const workspaces = [{ workspaceId: 'z', name: 'main' }, { workspaceId: 'w', name: 'fix' }, { workspaceId: 'folder:f1', name: 'Drafts' }, { workspaceId: 'p', name: 'main' }]
  assert.deepEqual(workspaceChoices(nested, workspaces).map(({ id, label, project }) => [id, label, project?.workspaceId]), [
    ['folder:f1', 'Drafts', undefined],
    ['p', 'proj', 'p'],
    ['w', 'proj / fix', 'p'],
    ['z', 'zebra', 'z']
  ])
})

test('only a linked worktree row can be renamed', () => {
  const project = { ...(ws('p', 'project') as WorkspaceNode) }
  const primary = { ...project, primary: true as const, linked: true }
  const linked = { ...project, linked: true }
  assert.equal(canRename(project), false)
  assert.equal(canRename(primary), false)
  assert.equal(canRename(linked), true)
})

test('filter matches a favorited worktree by its projectLabel', () => {
  const favWorktree: WorkspaceNode = { ...(ws('w', 'fix-login') as WorkspaceNode), linked: true, projectLabel: 'alpha' }
  const rows = visibleRows([favWorktree], new Set(), 'alpha')
  assert.deepEqual(rows.map((row) => row.node.key), ['ws:w'])
})

const chatTab = (sessionId: string, rest: Partial<WorkspaceTab> = {}): WorkspaceTab => ({ kind: 'chat', id: `agent-session:${sessionId}`, worktree: 'r::/x', title: `Chat ${sessionId}`, sessionId, ...rest })
const terminalTab = (id: string, rest: Partial<WorkspaceTab> = {}): WorkspaceTab => ({ kind: 'terminal', id, worktree: 'r::/x', title: `Terminal ${id}`, leafId: 'l', paneKey: `${id}:l`, terminal: `term_${id}`, ...rest })
const tabsView = (byWorkspace: TabsView['byWorkspace'], rest: Partial<TabsView> = {}): TabsView => ({ byWorkspace, agents: [], panes: new Map(), ...rest })
/** The `collapsed` set once the user opened the tabs of these rows. */
const opened = (...rowKeys: string[]): Set<string> => new Set(rowKeys.map((key) => `tabs-open:${key}`))
const labels = (rows: ReturnType<typeof visibleRows>): string[] => rows.map((row) => `${'  '.repeat(row.depth)}${row.node.label}`)

test('tabs follow their own workspace row in the given order, one level deeper, also under a project with worktrees', () => {
  const primary: WorkspaceNode = { ...ws('p', 'proj'), key: 'ws:p:primary', linked: true, primary: true }
  const worktree: WorkspaceNode = { ...ws('w', 'feature'), linked: true }
  const nodes = [ws('p', 'proj', 'none', [primary, worktree]), ws('q', 'plain'), ws('z', 'no tabs')]
  const tabs = tabsView({ p: [terminalTab('t1'), chatTab('a')], w: [chatTab('b')], q: [chatTab('c')], gone: [chatTab('d')] })
  const rows = visibleRows(nodes, opened('ws:p:primary', 'ws:w', 'ws:q'), '', tabs)
  assert.deepEqual(labels(rows), ['proj', '  proj', '    Terminal t1', '    Chat a', '  feature', '    Chat b', 'plain', '  Chat c', 'no tabs'])
  assert.equal(new Set(keys(rows)).size, rows.length)
  // Without tabs (the switch is off) the rows are the tree's own.
  assert.deepEqual(labels(visibleRows(nodes, new Set(), '')), ['proj', '  proj', '  feature', 'plain', 'no tabs'])
})

test('a workspace starts with its tabs folded, folds each copy of it on its own, and still opens on a click', () => {
  const nodes = [ws('q', 'plain'), { ...ws('q', 'copy'), key: 'fav:ws:q' }, ws('z', 'no tabs')]
  const tabs = tabsView({ q: [chatTab('c')] })
  // A bare workspace key was saved when tabs started open; it means nothing now.
  assert.deepEqual(labels(visibleRows(nodes, new Set(['ws:q']), '', tabs)), ['plain', 'copy', 'no tabs'])
  const open = visibleRows(nodes, opened('ws:q', 'fav:ws:q'), '', tabs)
  assert.deepEqual(open.map((row) => [row.expandable, row.expanded]), [[true, true], [false, false], [true, true], [false, false], [false, false]])
  // The same tab under both copies: two rows, two keys.
  assert.equal(new Set(keys(open)).size, open.length)
  const rows = visibleRows(nodes, opened('fav:ws:q'), '', tabs)
  assert.deepEqual(labels(rows), ['plain', 'copy', '  Chat c', 'no tabs'])
  assert.deepEqual([rows[0].expandable, rows[0].expanded], [true, false])
  // What a click on the row checks: a project that only folds is not openable.
  const { node } = rows[0]
  assert.equal(node.kind === 'workspace' && isOpenable(node), true)
})

test('Collapse all folds tabs with the folders, and Expand all opens them again', () => {
  const nodes = [group('g', [ws('q', 'plain'), ws('z', 'no tabs')])]
  const tabs = tabsView({ q: [chatTab('c')] })
  const copy = 'tabs-open:fav:ws:q'
  assert.equal(allCollapsed(nodes, new Set(['g', 'tabs-open:ws:q']), tabs), false)
  const folded = toggleAllCollapsed(nodes, new Set([copy, 'tabs-open:ws:q']), tabs)
  assert.deepEqual([...folded].sort(), ['g', copy])
  assert.equal(allCollapsed(nodes, folded, tabs), true)
  assert.deepEqual([...toggleAllCollapsed(nodes, folded, tabs)].sort(), [copy, 'tabs-open:ws:q'])
  // A list with no folders still has tabs to fold.
  assert.deepEqual([...toggleAllCollapsed([ws('q', 'plain')], opened('ws:q'), tabs)], [])
})

test('a kind of tab switched off has no rows, and a workspace left without any does not fold', () => {
  const list = [chatTab('a'), terminalTab('t'), { ...chatTab('b'), kind: 'browser' as const, title: 'Page' }, { ...chatTab('c'), kind: 'file' as const, title: 'a.ts' }]
  const on = { terminalTabs: 'show', browserTabs: 'show', fileTabs: 'show' } as const
  const shown = (patch: Partial<Parameters<typeof hiddenTabKinds>[0]>, tabs = list) =>
    visibleRows([ws('q', 'plain')], opened('ws:q'), '', tabsView({ q: tabs }, { hidden: hiddenTabKinds({ ...on, ...patch }) }))
  assert.deepEqual(labels(shown({})), ['plain', '  Chat a', '  Terminal t', '  Page', '  a.ts'])
  assert.deepEqual(labels(shown({ terminalTabs: 'hide' })), ['plain', '  Chat a', '  Page', '  a.ts'])
  assert.deepEqual(labels(shown({ browserTabs: 'hide' })), ['plain', '  Chat a', '  Terminal t', '  a.ts'])
  assert.deepEqual(labels(shown({ fileTabs: 'hide' })), ['plain', '  Chat a', '  Terminal t', '  Page'])
  assert.equal(shown({ terminalTabs: 'hide' }, [terminalTab('t')])[0].expandable, false)
})

/** The tab rows of one workspace `q`. */
const tabRows = (list: WorkspaceTab[], rest?: Partial<TabsView>) =>
  visibleRows([ws('q', 'plain')], opened('ws:q'), '', tabsView({ q: list }, rest)).slice(1).map((row) => {
    assert.ok(row.node.kind === 'tab')
    return { ...row.node, attention: row.attention }
  })

test('a chat row has its own state and time, a terminal those of its agent; both take the last reply from the agent list', () => {
  const list = [
    chatTab('busy', { state: 'working', activeAt: 5 }), chatTab('asks', { state: 'waiting', activeAt: 6 }), chatTab('done', { state: 'done', activeAt: 7 }), chatTab('new'),
    terminalTab('t1'), terminalTab('t2'), terminalTab('shell')
  ]
  const agents: TabAgent[] = [
    { paneKey: 'chat-pane', sessionId: 'done', state: 'working', updatedAt: 99, message: 'All green' },
    { paneKey: 't1:l', state: 'working', updatedAt: 8, message: 'Building' },
    { paneKey: 't2:l', state: 'waiting', updatedAt: 9 }
  ]
  assert.deepEqual(tabRows(list, { agents }).map(({ attention, activeAt, message }) => [attention, activeAt, message]), [
    ['working', 5, undefined], ['permission', 6, undefined], ['none', 7, 'All green'], ['none', undefined, undefined],
    ['working', 8, 'Building'], ['permission', 9, undefined], ['none', undefined, undefined]
  ])
})

test('a busy workspace with an unread result keeps its bold name and says so', () => {
  const [busy, seen] = visibleRows([{ ...ws('a', 'alpha', 'working'), unread: true }, ws('b', 'beta', 'working')], new Set(), '')
  assert.deepEqual([isUnreadRow(busy), isUnreadRow(seen)], [true, false])
  assert.equal(rowDescription(busy), 'alpha · Agent working · Unread')
})

test('an unread tab shows the dot unless it asks, failed or still works', () => {
  const list = [chatTab('a', { state: 'done', unread: true }), chatTab('b', { state: 'waiting', unread: true }), terminalTab('t1', { unread: true }), chatTab('c', { state: 'working', unread: true })]
  const panes = new Map([['t1:l', { workspaceId: 'q', monitoring: false, failed: true as const }]])
  assert.deepEqual(tabRows(list, { panes }).map((row) => row.attention), ['unread', 'permission', 'failed', 'working'])
})

test('a tab is failed or monitoring as the agent events of its pane say, by the rules of a workspace row', () => {
  const list = [chatTab('a', { state: 'done' }), chatTab('b', { state: 'working' }), terminalTab('t1'), terminalTab('t2'), terminalTab('t3')]
  const agents: TabAgent[] = [
    { paneKey: 'pane-a', sessionId: 'a', state: 'done' }, { paneKey: 'pane-b', sessionId: 'b', state: 'working' },
    { paneKey: 't1:l', state: 'waiting' }, { paneKey: 't2:l', state: 'working' }, { paneKey: 't3:l', state: 'done' }
  ]
  const failed = { workspaceId: 'q', monitoring: false, failed: true as const }
  const waits = { workspaceId: 'q', monitoring: true }
  const panes = new Map([['pane-a', failed], ['pane-b', waits], ['t1:l', failed], ['t2:l', waits], ['t3:l', waits]])
  assert.deepEqual(tabRows(list, { agents, panes }).map(({ attention }) => attention), ['failed', 'monitoring', 'permission', 'monitoring', 'none'])
})

test('a terminal says what runs in it, unless an agent there has a mark or an age of its own', () => {
  const list = [terminalTab('t1', { running: ['Python'] }), terminalTab('t2', { running: [] }), terminalTab('t3', { running: ['claude'] }), terminalTab('t4')]
  const rows = visibleRows([ws('q', 'plain')], opened('ws:q'), '', tabsView({ q: list }, { agents: [{ paneKey: 't3:l', state: 'done' }] })).slice(1)
  assert.deepEqual(rows.map(rowDescription), ['Terminal t1 · Running: Python', 'Terminal t2 · Running in background', 'Terminal t3', 'Terminal t4'])
})

test('a tab says what its marks mean: forked, pinned, git state, unsaved', () => {
  const rows = visibleRows([ws('q', 'plain')], opened('ws:q'), '', tabsView({ q: [chatTab('a'), chatTab('b', { forked: true }), chatTab('c', { pinned: true, color: '#a855f7' }), { ...chatTab('d'), kind: 'file', title: 'a.ts', git: 'M', unsaved: true }] })).slice(1)
  assert.deepEqual(rows.map(rowDescription), ['Chat a', 'Chat b · Forked chat', 'Chat c · Pinned · Tab color: Purple', 'a.ts · Modified · Unsaved'])
})

test('every known tab can be pinned, only a chat or a terminal coloured; every tab has an ID to copy, only an agent a session ID', () => {
  const plain = (kind: WorkspaceTab['kind']): WorkspaceTab => ({ kind, id: kind, worktree: 'r::/x', title: kind })
  const list = [chatTab('a', { sessionId: 's1' }), terminalTab('t1', { paneKey: 't1:l' }), terminalTab('t2'), { ...plain('browser'), pageId: 'p1' }, { ...plain('file'), filePath: '/x/a.ts' }, plain('other')]
  const nodes = visibleRows([ws('q', 'plain')], opened('ws:q'), '', tabsView({ q: list }, { agents: [{ paneKey: 't1:l', state: 'done' }] })).slice(1).map(({ node }) => node)
  assert.deepEqual(nodes.map((node) => node.kind === 'tab' && [node.canPin, node.canColor, node.hasAgent, node.reference]), [
    [true, true, true, 'orcaTabId: structured-agent-session-s1\ntabKind: chat\norcaSessionId: s1'],
    [true, true, true, `orcaTabId: ${list[1].id}\ntabKind: terminal`],
    [true, true, false, `orcaTabId: ${list[2].id}\ntabKind: terminal`],
    [true, false, false, 'orcaTabId: browser\ntabKind: browser\nbrowserPageId: p1'],
    [true, false, false, 'orcaTabId: file\ntabKind: editor\nfilePath: /x/a.ts'],
    [false, false, false, 'orcaTabId: other\ntabKind: other']
  ])
})

test('a split terminal has a session ID to copy also when its agent is not in the shown pane', () => {
  const [split, other] = tabRows([terminalTab('t1', { leafId: 'l2', paneKey: 't1:l2' }), terminalTab('t')], { agents: [{ paneKey: 't1:l1', state: 'done' }] })
  assert.deepEqual([split.hasAgent, other.hasAgent], [true, false])
})

test('a tab row offers only what its kind allows, and asks before a close that could stop work', () => {
  const other = (kind: WorkspaceTab['kind'], rest?: Partial<WorkspaceTab>): WorkspaceTab => ({ kind, id: kind, worktree: 'r::/x', title: kind, ...rest })
  const offers = (tab: WorkspaceTab) => {
    const [{ canRename, close }] = tabRows([tab])
    return [canRename, close]
  }
  assert.deepEqual(offers(chatTab('new')), [true, 'now'])
  assert.deepEqual(offers(chatTab('idle', { state: 'done' })), [true, 'now'])
  assert.deepEqual(offers(chatTab('busy', { state: 'working' })), [true, 'confirm'])
  assert.deepEqual(offers(chatTab('asks', { state: 'waiting' })), [true, 'confirm'])
  assert.deepEqual(offers(terminalTab('t')), [true, 'check'])
  assert.deepEqual(offers(terminalTab('starting', { terminal: undefined })), [false, 'never'])
  assert.deepEqual(offers(other('browser')), [false, 'now'])
  assert.deepEqual(offers(other('file')), [false, 'now'])
  assert.deepEqual(offers(other('other')), [false, 'never'])
  // The panel asks about the pin itself.
  assert.deepEqual(offers(chatTab('pinned', { pinned: true })), [true, 'now'])
})

test('a close asks one question: about running work, else about a pinned file\'s edits, else about the pin', () => {
  const question = (tab: WorkspaceTab, idle?: boolean) => closeQuestion(tabRows([tab])[0], idle)
  const file = (rest: Partial<WorkspaceTab>): WorkspaceTab => ({ kind: 'file', id: 'f', worktree: 'r::/x', title: 'a.ts', ...rest })
  assert.equal(question(file({})), 'none')
  assert.equal(question(file({ unsaved: true })), 'none')
  assert.equal(question(file({ pinned: true })), 'pin')
  assert.equal(question(file({ pinned: true, unsaved: true })), 'unsaved')
  assert.equal(question(chatTab('busy', { state: 'working' })), 'busy')
  assert.equal(question(chatTab('busy', { state: 'working', pinned: true })), 'busy')
  assert.equal(question(terminalTab('t'), true), 'none')
  assert.equal(question(terminalTab('t', { pinned: true }), true), 'pin')
  assert.equal(question(terminalTab('t'), false), 'busy')
  assert.equal(question(terminalTab('t', { pinned: true }), false), 'busy')
})

test('only the active tab of the open workspace is marked', () => {
  const [active, inactive] = tabRows([chatTab('a', { active: true }), chatTab('b')])
  const closed = { ...NO_MARKS, currentWorkspaceId: 'other' }
  const open = { ...closed, currentWorkspaceId: 'q' }
  assert.equal(rowMarksChanged(active, closed, open), true)
  assert.equal(rowMarksChanged(inactive, closed, open), true) // gets the card border
  assert.equal(isCurrentRow(active, 'q'), true)
  assert.equal(isCurrentRow(active, 'other'), false)
  assert.equal(isInCurrentCard(inactive, 'q'), true)
  assert.equal(isInCurrentCard(inactive, 'other'), false)
  const [, row] = visibleRows([ws('q', 'plain')], opened('ws:q'), '', tabsView({ q: [chatTab('a', { active: true })] }))
  assert.notEqual(rowRenderKey(row, { ...view, currentWorkspaceId: 'q' }, false), rowRenderKey(row, view, false))
})

test('the filter never matches a tab title, and leaves tabs folded or open as they were', () => {
  const nodes = [ws('q', 'plain'), ws('z', 'other')]
  const tabs = tabsView({ q: [chatTab('a', { title: 'Release' })], z: [chatTab('b', { title: 'plain talk' })] })
  assert.deepEqual(labels(visibleRows(nodes, new Set(), 'release', tabs)), [])
  assert.deepEqual(labels(visibleRows(nodes, new Set(), 'plain', tabs)), ['plain'])
  assert.deepEqual(labels(visibleRows(nodes, opened('ws:q'), 'plain', tabs)), ['plain', '  Release'])
})

test('arrow keys walk tab rows, and left and right fold and unfold them', () => {
  const nodes = [ws('q', 'plain'), ws('z', 'other')]
  const tabs = tabsView({ q: [chatTab('a'), chatTab('b')] })
  const rows = visibleRows(nodes, opened('ws:q'), '', tabs)
  const [workspace, a, b, other] = keys(rows)
  assert.equal(navigate(rows, workspace, 'down').selectedKey, a)
  assert.equal(navigate(rows, workspace, 'right').selectedKey, a)
  assert.equal(navigate(rows, b, 'down').selectedKey, other)
  assert.deepEqual(navigate(rows, b, 'left'), { selectedKey: workspace })
  assert.deepEqual(navigate(rows, workspace, 'left').toggle, { key: foldKey(nodes[0]), expanded: false })
  assert.deepEqual(navigate(visibleRows(nodes, new Set(), '', tabs), workspace, 'right').toggle, { key: foldKey(nodes[0]), expanded: true })
})

test('latestActiveAt returns the freshest activeAt across a group, its projects and worktrees, or undefined', () => {
  const withProjects = group('group:g1', [
    { ...(ws('a', 'alpha') as WorkspaceNode), activeAt: 1000 },
    { ...(ws('b', 'beta') as WorkspaceNode), activeAt: 5000 },
    ws('c', 'gamma')
  ])
  assert.equal(latestActiveAt(withProjects), 5000)

  const withWorktrees = group('group:g2', [
    {
      ...(ws('p', 'proj') as WorkspaceNode),
      activeAt: 2000,
      children: [
        { ...(ws('w1', 'main') as WorkspaceNode), linked: true, primary: true, activeAt: 3000 },
        { ...(ws('w2', 'feat') as WorkspaceNode), linked: true, activeAt: 9000 }
      ]
    },
    { ...(ws('q', 'other') as WorkspaceNode), activeAt: 4000 }
  ])
  assert.equal(latestActiveAt(withWorktrees), 9000)

  const emptyActivity = group('group:g3', [
    ws('x', 'x', 'none', [{ ...(ws('xw', 'xw') as WorkspaceNode), linked: true }]),
    ws('y', 'y')
  ])
  assert.equal(latestActiveAt(emptyActivity), undefined)
})
