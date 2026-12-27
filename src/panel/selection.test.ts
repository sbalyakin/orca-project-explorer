import { assert, test } from 'orca/testing'
import type { TreeNode, WorkspaceNode, WorkspaceTab } from '../types'
import { visibleRows, type Row } from './rows'
import { chosenNodes, chosenRange, deletionOf, stillChosen, toggleChosen } from './selection'

const ws = (id: string, rest: Partial<WorkspaceNode> = {}): WorkspaceNode => ({ kind: 'workspace', key: id, workspaceId: id, label: id, linked: false, attention: 'none', children: [], ...rest })
const folder = (key: string, children: TreeNode[]): TreeNode => ({ kind: 'group', key, label: key, children })
const tab: WorkspaceTab = { kind: 'file', id: 't', worktree: 'w', title: 'notes.md' }

/** `a` is in Favorites too; `p` only folds: its main checkout has the same id, and its own row under it. */
const favorite = visibleRows([ws('a', { key: 'fav:a' })], new Set(), '')
const project = ws('p', { children: [ws('p', { key: 'p:main', primary: true }), ws('q', { linked: true })] })
const nodes = [folder('f', [ws('a'), project]), ws('b')]
const shown = (folded: string[] = [], filter = ''): Row[] => [
  ...favorite,
  ...visibleRows(nodes, new Set(['tabs-open:a', ...folded]), filter, { byWorkspace: { a: [tab] }, agents: [], panes: new Map(), hidden: new Set() })
]
const at = (rows: readonly Row[], key: string): Row => rows.find(({ node }) => node.key === key)!

test('a range takes the workspaces between two rows in either direction, without folders, tabs and projects that only fold', () => {
  const rows = shown()
  assert.deepEqual(rows.map(({ node }) => node.key), ['fav:a', 'f', 'a', 'a/tab:t', 'p', 'p:main', 'q', 'b'])
  assert.deepEqual([...chosenRange(rows, at(rows, 'a'), at(rows, 'q'))], ['a', 'p', 'q'])
  assert.deepEqual([...chosenRange(rows, at(rows, 'q'), at(rows, 'a'))], ['a', 'p', 'q'])
  assert.deepEqual([...chosenRange(rows, at(rows, 'b'), at(rows, 'b'))], ['b'])
  assert.deepEqual([...chosenRange(rows, at(rows, 'f'), at(rows, 'f'))], [])
  assert.deepEqual([...chosenRange(rows, at(rows, 'p'), at(rows, 'p'))], [])
})

test('a workspace shown twice counts once, by either of its rows', () => {
  const rows = shown()
  const range = chosenRange(rows, at(rows, 'fav:a'), at(rows, 'a'))
  assert.deepEqual([...range], ['a'])
  assert.deepEqual(chosenNodes(rows, range).map(({ key }) => key), ['fav:a'])
  assert.deepEqual([...toggleChosen(range, at(rows, 'fav:a').node)], [])
  assert.deepEqual([...toggleChosen(range, at(rows, 'b').node)], ['a', 'b'])
})

test('only a row that opens a workspace can be selected', () => {
  const rows = shown()
  for (const key of ['f', 'a/tab:t', 'p']) assert.deepEqual([...toggleChosen(new Set(['b']), at(rows, key).node)], ['b'], key)
  assert.deepEqual([...toggleChosen(new Set(['b']), at(rows, 'p:main').node)], ['b', 'p'])
})

test('the selected workspaces come in the order of their rows', () => {
  assert.deepEqual(chosenNodes(shown(), new Set(['b', 'q', 'p'])).map(({ key }) => key), ['p:main', 'q', 'b'])
})

test('selected workspaces are deleted children first; main checkouts and what is not selected stay', () => {
  const target = (workspaceId: string) => ({ workspaceId, name: `${workspaceId} in Orca` })
  const linked = (id: string) => ws(id, { linked: true })
  const chosen = [linked('parent'), ws('main'), ws('first', { linked: true, primary: true }), linked('alone'), linked('child'), linked('leaf')]
  // `far` is on another host, so Orca's own plan leaves it and `leaf` under it out.
  const states = {
    parent: { descendants: ['child', 'main', 'other'], deletion: { goes: [target('other'), target('child'), target('parent')], stays: [target('main'), target('far'), target('leaf')] } },
    alone: { descendants: [], hasCheckouts: true as const },
    child: { descendants: ['other'], deletion: { goes: [target('other'), target('child')], stays: [target('far'), target('leaf')] } },
    leaf: { descendants: [] }
  }
  assert.deepEqual(deletionOf(chosen, states), {
    goes: [{ workspaceId: 'leaf', name: 'leaf' }, { workspaceId: 'alone', name: 'alone', hasCheckouts: true }, { workspaceId: 'child', name: 'child' }, { workspaceId: 'parent', name: 'parent' }],
    stays: [target('other'), target('far'), target('main')]
  })
  assert.deepEqual(deletionOf([ws('main')], {}), { goes: [], stays: [] })
  assert.equal(deletionOf(chosen, { ...states, leaf: {} }), null, 'the order is not known without what is under each')
})

test('a workspace stays selected while one of its rows is shown', () => {
  const chosen = new Set(['a', 'p', 'q', 'b'])
  assert.equal(stillChosen(shown(), chosen), chosen)
  // `a` keeps its row in Favorites; the row of a folded project is not its main checkout.
  assert.deepEqual([...stillChosen(shown(['f']), chosen)], ['a', 'b'])
  assert.deepEqual([...stillChosen(shown(['p']), chosen)], ['a', 'b'])
  assert.deepEqual([...stillChosen(shown([], 'q'), chosen)], ['a', 'q'])
  assert.deepEqual([...stillChosen([], chosen)], [])
})
