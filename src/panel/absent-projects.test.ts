// A project missing from Orca's answer is not drawn, and what was saved for it survives until it returns.
import { assert, test } from 'orca/testing'
import type { GroupNode, TreeNode, WorkspaceNode } from '../types'
import type { GroupMode } from './display'
import { addFavorite, removeFavorite, reorderFavorites } from './favorites'
import { groupTree } from './grouping'
import { moveProjectToGroup, removeProjectFromGroup, removeProjectFromGroupWithFavorites, unhideWithGroups, type UserGroup } from './groups'
import { splitSections } from './hidden'
import { manualOrderBucket, reorderProjects, type ManualOrder } from './manual-order'

function ws(key: string, label: string, extra: Partial<WorkspaceNode> = {}): WorkspaceNode {
  return { kind: 'workspace', key, workspaceId: key, label, linked: false, attention: 'none', children: [], ...extra }
}

/** Orca's answer with only `present` projects: a folder without projects is not in it. */
function treeOf(...present: string[]): TreeNode[] {
  const all = [
    ws('p1', 'Alpha', { color: '#ff0000', children: [ws('p1:primary', 'Alpha', { workspaceId: 'p1', primary: true, linked: true }), ws('wt1', 'feat', { linked: true })] }),
    ws('p2', 'Beta'),
    ws('p3', 'Gamma'),
    ws('p4', 'Delta')
  ]
  const children = all.filter((project) => present.includes(project.key))
  return children.length > 0 ? [{ kind: 'group', key: 'f', label: 'work', children }] : []
}

type Saved = { favorites: string[]; hidden: string[]; groups: UserGroup[]; order: ManualOrder }
const NOTHING_SAVED: Saved = { favorites: [], hidden: [], groups: [], order: { folder: [], flat: [] } }

function sections(tree: TreeNode[], saved: Saved, mode: GroupMode = 'none') {
  const grouped = groupTree(tree, mode, 'manual', 'asc', saved.order[manualOrderBucket(mode)], saved.groups)
  return splitSections(tree, grouped, saved.favorites, saved.hidden, saved.groups)
}

/** `key` of each row, with the keys of its children in brackets. */
function shape(nodes: readonly TreeNode[]): string[] {
  return nodes.map((node) => (node.children.length > 0 ? `${node.key}[${shape(node.children).join(' ')}]` : node.key))
}

const ALL = ['p1', 'p2', 'p3', 'p4']
const CORE: UserGroup = { id: 'g1', name: 'Core', projects: ['p2', 'p3'], color: '#a855f7' }

test('a group whose projects leave the tree is not drawn, and returns with its name, colour and place', () => {
  const saved: Saved = { ...NOTHING_SAVED, groups: [CORE], order: { folder: [], flat: ['p4', 'group:g1', 'p1', 'p3', 'p2'] } }
  const before = sections(treeOf(...ALL), saved)
  assert.deepEqual(shape(before.mainNodes), ['p4', 'group:g1[p3 p2]', 'p1[p1:primary wt1]'])
  const group = before.mainNodes[1] as GroupNode
  assert.deepEqual([group.label, group.color], ['Core', '#a855f7'])

  assert.deepEqual(shape(sections(treeOf('p1', 'p2', 'p4'), saved).mainNodes), ['p4', 'group:g1[p2]', 'p1[p1:primary wt1]'])
  assert.deepEqual(shape(sections(treeOf('p1', 'p4'), saved).mainNodes), ['p4', 'p1[p1:primary wt1]'])
  assert.deepEqual(sections(treeOf(), saved), { favSection: null, mainNodes: [], hiddenSection: null })

  assert.deepEqual(sections(treeOf(...ALL), saved), before)
})

test('a favorited project that leaves the tree returns to its place in Favorites', () => {
  const saved: Saved = { ...NOTHING_SAVED, favorites: ['p3', 'p2', 'p4'] }
  const before = sections(treeOf(...ALL), saved)
  assert.deepEqual(shape(before.favSection!.children), ['fav:p3', 'fav:p2', 'fav:p4'])

  assert.deepEqual(shape(sections(treeOf('p1', 'p3', 'p4'), saved).favSection!.children), ['fav:p3', 'fav:p4'])
  assert.equal(sections(treeOf('p1'), saved).favSection, null)
  assert.deepEqual(sections(treeOf(), saved), { favSection: null, mainNodes: [], hiddenSection: null })

  assert.deepEqual(sections(treeOf(...ALL), saved), before)
})

test('a favorited worktree that leaves the tree with its project returns to its place in Favorites', () => {
  const saved: Saved = { ...NOTHING_SAVED, favorites: ['p3', 'wt1', 'p2'] }
  const before = sections(treeOf(...ALL), saved)
  assert.deepEqual(shape(before.favSection!.children), ['fav:p3', 'fav:wt1', 'fav:p2'])
  const worktree = before.favSection!.children[1] as WorkspaceNode
  assert.deepEqual([worktree.projectLabel, worktree.color], ['Alpha', '#ff0000'])

  assert.deepEqual(shape(sections(treeOf('p2', 'p3', 'p4'), saved).favSection!.children), ['fav:p3', 'fav:p2'])
  assert.equal(sections(treeOf('p4'), saved).favSection, null)
  assert.deepEqual(sections(treeOf(), saved), { favSection: null, mainNodes: [], hiddenSection: null })

  assert.deepEqual(sections(treeOf(...ALL), saved), before)
})

test('a favorited group stays favorited while some or all of its projects are absent', () => {
  const saved: Saved = { ...NOTHING_SAVED, groups: [CORE], favorites: ['p4', 'group:g1'] }
  const before = sections(treeOf(...ALL), saved)
  assert.deepEqual(shape(before.favSection!.children), ['fav:p4', 'fav:group:g1[fav:p2 fav:p3]'])

  assert.deepEqual(shape(sections(treeOf('p1', 'p3', 'p4'), saved).favSection!.children), ['fav:p4', 'fav:group:g1[fav:p3]'])
  assert.deepEqual(shape(sections(treeOf('p1', 'p4'), saved).favSection!.children), ['fav:p4'])
  assert.deepEqual(sections(treeOf(), saved), { favSection: null, mainNodes: [], hiddenSection: null })

  assert.deepEqual(sections(treeOf(...ALL), saved), before)
})

test('a hidden project and a hidden group that leave the tree return to Hidden', () => {
  const saved: Saved = { ...NOTHING_SAVED, groups: [CORE], hidden: ['p4', 'group:g1'] }
  const before = sections(treeOf(...ALL), saved)
  assert.deepEqual(shape(before.hiddenSection!.children), ['hidden:group:g1[hidden:p2 hidden:p3]', 'hidden:p4'])
  assert.deepEqual(shape(before.mainNodes), ['p1[p1:primary wt1]'])

  assert.deepEqual(shape(sections(treeOf('p1', 'p2'), saved).hiddenSection!.children), ['hidden:group:g1[hidden:p2]'])
  assert.deepEqual(shape(sections(treeOf('p1', 'p4'), saved).hiddenSection!.children), ['hidden:p4'])
  assert.equal(sections(treeOf('p1'), saved).hiddenSection, null)
  assert.deepEqual(sections(treeOf(), saved), { favSection: null, mainNodes: [], hiddenSection: null })

  assert.deepEqual(sections(treeOf(...ALL), saved), before)
})

test('reordering visible projects keeps an absent one in its place, in the folder and the flat order', () => {
  for (const mode of ['folder', 'none'] as const) {
    const bucket = manualOrderBucket(mode)
    const drawn = (tree: TreeNode[], order: string[]) => {
      const { mainNodes } = sections(tree, { ...NOTHING_SAVED, order: { folder: [], flat: [], [bucket]: order } }, mode)
      return (mode === 'folder' ? mainNodes[0].children : mainNodes).map((node) => node.key)
    }
    const next = reorderProjects(['p4', 'p2', 'p3'], ['p4', 'p3'], 'p3', 'p4', 'before')
    assert.deepEqual(drawn(treeOf('p3', 'p4'), next), ['p3', 'p4'])
    assert.deepEqual(drawn(treeOf('p2', 'p3', 'p4'), next), ['p3', 'p2', 'p4'])
  }
})

test('moving visible projects into and out of groups keeps the absent ones', () => {
  const groups: UserGroup[] = [CORE, { id: 'g2', name: 'Other', projects: ['gone', 'p4'] }]
  const appended = moveProjectToGroup(groups, 'p4', 'g1')
  assert.deepEqual(appended.map((group) => group.projects), [['p2', 'p3', 'p4'], ['gone']])
  // `p2` is absent; the drop is next to the visible `p3`.
  const placed = moveProjectToGroup(groups, 'p4', 'g1', { position: 'before', targetKey: 'p3' })
  assert.deepEqual(placed.map((group) => group.projects), [['p2', 'p4', 'p3'], ['gone']])
  assert.deepEqual(removeProjectFromGroup(placed, 'p4').map((group) => group.projects), [['p2', 'p3'], ['gone']])
})

test('removing the last visible project keeps a group that still holds absent ones, also in Favorites and Hidden', () => {
  // `p2` is absent, so `p3` is the only project the person sees in the group.
  const kept = [{ ...CORE, projects: ['p2'] }]
  assert.deepEqual(removeProjectFromGroup([CORE], 'p3'), kept)

  const favorited = removeProjectFromGroupWithFavorites([CORE], ['group:g1', 'p4'], 'p3')
  assert.deepEqual(favorited.groups, kept)
  assert.deepEqual(favorited.favorites, ['group:g1', 'p3', 'p4'])

  const unhidden = unhideWithGroups(['group:g1'], [CORE], 'hidden:p3')
  assert.deepEqual(unhidden.groups, kept)
  assert.deepEqual(unhidden.hidden, ['group:g1'])
})

test('adding, removing and reordering visible favorites keeps the absent ones', () => {
  const favorites = ['p4', 'gone', 'p3']
  assert.deepEqual(addFavorite(favorites, 'p2'), ['p4', 'gone', 'p3', 'p2'])
  assert.deepEqual(addFavorite(favorites, 'p2', 'fav:p3', 'before'), ['p4', 'gone', 'p2', 'p3'])
  assert.deepEqual(removeFavorite(favorites, 'fav:p4'), ['gone', 'p3'])
  assert.deepEqual(reorderFavorites(favorites, 'fav:p3', 'fav:p4', 'before'), ['p3', 'p4', 'gone'])
})
