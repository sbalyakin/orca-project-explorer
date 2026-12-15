import { assert, test } from 'orca/testing'
import type { Attention, TreeNode, WorkspaceNode } from '../types'
import { allCollapsed, canRename, containerKeys, keepLooks, latestActiveAt, matchRowKeys, navigate, pathTo, projectOf, projectsOf, rowDescription, rowMarksChanged, rowMarksOnly, rowRenderKey, toggleAllCollapsed, visibleRows } from './rows'

function ws(id: string, label: string, attention: Attention = 'none', children: TreeNode[] = []): WorkspaceNode {
  return { kind: 'workspace', key: `ws:${id}`, workspaceId: id, label, linked: false, attention, children }
}
function group(key: string, children: TreeNode[]): TreeNode {
  return { kind: 'group', key, label: key, children }
}

const tree = [group('g1', [group('g2', [ws('a', 'alpha', 'unread'), ws('b', 'beta')]), ws('c', 'gamma')])]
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
  assert.equal(rowMarksOnly({ selectedKey: 'ws:a', collapsed: new Set() }), false)
  assert.equal(rowMarksOnly({ filter: 'beta' }), false)
  assert.equal(rowMarksOnly({ tree: { nodes: tree } }), false)
})

test('moving the selection alone updates both the old and new rows', () => {
  const before = { selectedKey: 'ws:a', currentWorkspaceId: null, menuKey: null }
  const after = { ...before, selectedKey: 'g' }
  assert.equal(rowMarksChanged(ws('a', 'alpha'), before, after), true)
  assert.equal(rowMarksChanged(group('g', []), before, after), true)
})

test('opening and closing a menu updates an already selected row', () => {
  const row = ws('b', 'beta')
  const closed = { selectedKey: row.key, currentWorkspaceId: null, menuKey: null }
  const open = { ...closed, menuKey: row.key }
  assert.equal(rowMarksChanged(row, closed, open), true)
  assert.equal(rowMarksChanged(row, open, closed), true)
})

test('switching workspaces alone updates both workspaces but not the folding parent', () => {
  const primary: WorkspaceNode = { ...(ws('p', 'project') as WorkspaceNode), linked: true, primary: true, key: 'ws:p:primary' }
  const parent = ws('p', 'project', 'none', [primary])
  const before = { selectedKey: null, currentWorkspaceId: 'a', menuKey: null }
  const after = { ...before, currentWorkspaceId: 'p' }
  assert.equal(rowMarksChanged(ws('a', 'alpha'), before, after), true)
  assert.equal(rowMarksChanged(primary, before, after), true)
  assert.equal(rowMarksChanged(parent, before, after), false)
  assert.equal(rowMarksChanged(primary, after, after), false)
})

const view = {
  selectedKey: null, currentWorkspaceId: null, menuKey: null, detailMode: 'branch', folderMark: 'arrows',
  guides: 'none', flat: false, showTime: true, draggable: false, favoritesDraggable: true,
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
    { selectedKey: node.key }, { currentWorkspaceId: 'b' }, { menuKey: node.key }, { groupsDraggable: true }, { guides: 'visible' }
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
