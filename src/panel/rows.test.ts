import { assert, test } from 'orca/testing'
import type { Attention, TreeNode, WorkspaceNode } from '../types'
import { keepLooks, matchRowKeys, rowMarksChanged, rowMarksOnly, rowRenderKey, visibleRows, type RowMarks } from './rows'

function ws(id: string, label: string, attention: Attention = 'none', children: TreeNode[] = []): WorkspaceNode {
  return { kind: 'workspace', key: `ws:${id}`, workspaceId: id, label, linked: false, attention, children }
}
function group(key: string, children: TreeNode[]): TreeNode {
  return { kind: 'group', key, label: key, children }
}

const tree = [group('g1', [group('g2', [ws('a', 'alpha', 'unread'), ws('b', 'beta')]), ws('c', 'gamma')])]
const NO_MARKS: RowMarks = { selectedKey: null, chosen: new Set(), currentWorkspaceId: null, menuKey: null }

test('a tree without looks takes them from the earlier tree by row key', () => {
  const earlier = [group('g', [{ ...ws('a', 'alpha'), icon: { type: 'emoji', emoji: '📚' }, color: '#8b5cf6', badgeColor: '#737373' } as TreeNode])]
  const fresh = [group('g', [ws('a', 'alpha', 'unread'), ws('b', 'beta')])]
  keepLooks(fresh, earlier)
  const [a, b] = fresh[0].children
  assert.deepEqual(a, { ...ws('a', 'alpha', 'unread'), icon: { type: 'emoji', emoji: '📚' }, color: '#8b5cf6', badgeColor: '#737373' })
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
  guides: 'none', projectColor: 'icon', showTime: true, showWave: true, showCacheTimer: true, showTabIcons: true, draggable: false, favoritesDraggable: true,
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

