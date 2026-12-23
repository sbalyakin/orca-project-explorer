import { assert, test } from 'orca/testing'
import type { TreeNode, WorkspaceNode } from '../types'
import type { GroupMode } from './display'
import { dropSettings, type Arrangement, type SettingsDropAction } from './drop-settings'
import { groupTree } from './grouping'
import type { UserGroup } from './groups'
import { splitSections } from './hidden'
import { manualOrderBucket } from './manual-order'
import { visibleRows } from './rows'

function ws(key: string, children: WorkspaceNode[] = [], linked = false): WorkspaceNode {
  return { kind: 'workspace', key, workspaceId: key, label: key, linked, attention: 'none', children }
}

const TREE: TreeNode[] = [
  { kind: 'group', key: 'f', label: 'work', children: [ws('p1', [ws('wt1', [], true)]), ws('p2'), ws('p3'), ws('p4'), ws('p5')] }
]
const CORE: UserGroup = { id: 'g1', name: 'Core', projects: ['p2', 'p3'] }
const OTHER: UserGroup = { id: 'g2', name: 'Other', projects: ['p4'] }
/** `gone` is a project absent from `TREE`; `Projects` draws p1, Core[p2 p3], Other[p4], p5. */
const SAVED: Arrangement = {
  favorites: [],
  hidden: [],
  groups: [CORE, OTHER],
  manualOrder: { folder: [], flat: ['p1', 'group:g1', 'gone', 'p2', 'p3', 'group:g2', 'p4', 'p5'] }
}

/** A write to a frozen input throws, so every drop below also checks that the inputs stay as they were. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(frozen)
    Object.freeze(value)
  }
  return value
}

/** Drops on the rows the panel would draw for `saved`. A row reorders only when `Sort by` is `Manual`. */
function drop(
  saved: Arrangement,
  action: SettingsDropAction,
  { container = '', canReorder = true, group = 'none' as GroupMode } = {}
): Partial<Arrangement> {
  const grouped = groupTree(TREE, group, 'manual', 'asc', saved.manualOrder[manualOrderBucket(group)], saved.groups)
  const { favSection, mainNodes, hiddenSection } = splitSections(TREE, grouped, saved.favorites, saved.hidden, saved.groups)
  const rows = [favSection?.children ?? [], mainNodes, hiddenSection?.children ?? []].flatMap((nodes) => visibleRows(nodes, new Set(), ''))
  return dropSettings(...frozen([{ ...saved, display: { group } }, action, { container, canReorder, nodes: TREE }, rows] as const))
}

test('a project dropped on Favorites goes to the end or next to the target, and leaves its group', () => {
  const saved = { ...SAVED, favorites: ['p5', 'gone', 'wt1'] }
  assert.deepEqual(drop(saved, { kind: 'add-favorite', key: 'p1' }), { favorites: ['p5', 'gone', 'wt1', 'p1'] })
  assert.deepEqual(drop(saved, { kind: 'add-favorite', key: 'p1', targetKey: 'fav:p5', position: 'before' }), { favorites: ['p1', 'p5', 'gone', 'wt1'] })
  assert.deepEqual(drop(saved, { kind: 'add-favorite', key: 'p1', targetKey: 'fav:p5', position: 'after' }), { favorites: ['p5', 'p1', 'gone', 'wt1'] })
  assert.deepEqual(drop(saved, { kind: 'add-favorite', key: 'p2' }, { container: 'group:g1' }), {
    favorites: ['p5', 'gone', 'wt1', 'p2'],
    groups: [{ ...CORE, projects: ['p3'] }, OTHER]
  })
  assert.deepEqual(drop(saved, { kind: 'add-favorite', key: 'group:g1' }), { favorites: ['p5', 'gone', 'wt1', 'group:g1'] })
})

test('a favorite dropped outside Favorites leaves only the favorites', () => {
  const saved = { ...SAVED, favorites: ['p5', 'gone', 'p1'] }
  assert.deepEqual(drop(saved, { kind: 'remove-favorite', key: 'p5' }), { favorites: ['gone', 'p1'] })
})

test('a favorite dropped next to another one moves there, and one dropped back in its place changes nothing', () => {
  const saved = { ...SAVED, favorites: ['p5', 'gone', 'p1', 'wt1'] }
  const action = { kind: 'reorder-favorites', draggedKey: 'fav:wt1', targetKey: 'fav:p5' } as const
  assert.deepEqual(drop(saved, { ...action, position: 'before' }), { favorites: ['wt1', 'p5', 'gone', 'p1'] })
  assert.deepEqual(drop(saved, { ...action, position: 'after' }), { favorites: ['p5', 'wt1', 'gone', 'p1'] })
  assert.deepEqual(drop(saved, { ...action, targetKey: 'fav:p1', position: 'after' }), {})
})

test('a project dropped on Hidden leaves Favorites with its worktrees, and leaves its group', () => {
  const saved = { ...SAVED, hidden: ['gone'], favorites: ['p5', 'wt1', 'gone', 'p1', 'group:g2'] }
  assert.deepEqual(drop(saved, { kind: 'hide-project', key: 'p1' }), { hidden: ['gone', 'p1'], favorites: ['p5', 'gone', 'group:g2'] })
  assert.deepEqual(drop(saved, { kind: 'hide-project', key: 'p2' }, { container: 'group:g1' }), {
    hidden: ['gone', 'p2'],
    groups: [{ ...CORE, projects: ['p3'] }, OTHER]
  })
  // The last project of a favorited group takes the group with it.
  assert.deepEqual(drop(saved, { kind: 'hide-project', key: 'p4' }, { container: 'fav:group:g2', canReorder: false }), {
    hidden: ['gone', 'p4'],
    favorites: ['p5', 'wt1', 'gone', 'p1'],
    groups: [CORE]
  })
  assert.deepEqual(drop(saved, { kind: 'hide-project', key: 'group:g2' }), { hidden: ['gone', 'group:g2'], favorites: ['p5', 'wt1', 'gone', 'p1'] })
})

test('a project or group dropped out of Hidden is unhidden, and a project of a hidden group leaves the group', () => {
  const saved = { ...SAVED, hidden: ['p1', 'gone', 'group:g2', 'group:g1'] }
  const from = { container: 'section:hidden', canReorder: false }
  assert.deepEqual(drop(saved, { kind: 'unhide-project', key: 'p1' }, from), { hidden: ['gone', 'group:g2', 'group:g1'] })
  assert.deepEqual(drop(saved, { kind: 'unhide-project', key: 'group:g2' }, from), { hidden: ['p1', 'gone', 'group:g1'] })
  assert.deepEqual(drop(saved, { kind: 'unhide-project', key: 'p2' }, from), { groups: [{ ...CORE, projects: ['p3'] }, OTHER] })
})

test('a project dropped next to another one takes that place in the order of the current Group by', () => {
  const saved = { ...SAVED, favorites: ['p4'], hidden: ['p3'], groups: [], manualOrder: { folder: ['p5', 'p1', 'p2'], flat: ['p1', 'p2', 'p5'] } }
  const action = { kind: 'reorder-projects', draggedKey: 'p5', targetKey: 'p1' } as const
  assert.deepEqual(drop(saved, { ...action, position: 'before' }), { manualOrder: { ...saved.manualOrder, flat: ['p5', 'p1', 'p2'] } })
  assert.deepEqual(drop(saved, { ...action, position: 'after' }), { manualOrder: { ...saved.manualOrder, flat: ['p1', 'p5', 'p2'] } })
  assert.deepEqual(drop(saved, { ...action, position: 'after' }, { container: 'f', group: 'folder' }), {
    manualOrder: { ...saved.manualOrder, folder: ['p1', 'p5', 'p2'] }
  })
  assert.deepEqual(drop(saved, { ...action, targetKey: 'p2', position: 'after' }), {})
})

test('a group reorders among the top rows, and a project of a group inside its group', () => {
  assert.deepEqual(drop(SAVED, { kind: 'reorder-projects', draggedKey: 'group:g2', targetKey: 'group:g1', position: 'before' }), {
    manualOrder: { folder: [], flat: ['p1', 'group:g2', 'gone', 'p2', 'p3', 'group:g1', 'p4', 'p5'] }
  })
  assert.deepEqual(drop(SAVED, { kind: 'reorder-projects', draggedKey: 'p3', targetKey: 'p2', position: 'before' }, { container: 'group:g1' }), {
    manualOrder: { folder: [], flat: ['p1', 'group:g1', 'gone', 'p3', 'p2', 'group:g2', 'p4', 'p5'] }
  })
})

test('a project dropped into a group goes before, after or first where it was dropped, and last in the middle', () => {
  const into = { kind: 'add-to-group', projectKey: 'p5', groupKey: 'group:g1' } as const
  const core = (...projects: string[]) => [{ ...CORE, projects }, OTHER]
  assert.deepEqual(drop(SAVED, { ...into, targetKey: 'p3', position: 'before' }), {
    groups: core('p2', 'p5', 'p3'),
    manualOrder: { folder: [], flat: ['p1', 'group:g1', 'gone', 'p2', 'p5', 'group:g2', 'p4', 'p3'] }
  })
  // The saved order already has `p5` after `p3`.
  assert.deepEqual(drop(SAVED, { ...into, targetKey: 'p3', position: 'after' }), { groups: core('p2', 'p3', 'p5') })
  assert.deepEqual(drop(SAVED, { ...into, targetKey: 'p2', position: 'after' }), {
    groups: core('p2', 'p5', 'p3'),
    manualOrder: { folder: [], flat: ['p1', 'group:g1', 'gone', 'p2', 'p5', 'group:g2', 'p4', 'p3'] }
  })
  // Right below the group's own row there is no target.
  assert.deepEqual(drop(SAVED, { ...into, position: 'after' }), {
    groups: core('p5', 'p2', 'p3'),
    manualOrder: { folder: [], flat: ['p1', 'group:g1', 'gone', 'p5', 'p2', 'group:g2', 'p4', 'p3'] }
  })
  assert.deepEqual(drop(SAVED, into), { groups: core('p2', 'p3', 'p5') })
  // Without `Sort by: Manual` the drop changes membership only.
  assert.deepEqual(drop(SAVED, { ...into, position: 'after' }, { canReorder: false }), { groups: core('p2', 'p3', 'p5') })
  assert.deepEqual(drop(SAVED, { ...into, projectKey: 'p4' }, { container: 'group:g2' }), { groups: [{ ...CORE, projects: ['p2', 'p3', 'p4'] }] })
})

test('a project dropped into a favorited group keeps the drop place in every sort and stops being a favorite itself', () => {
  const saved = { ...SAVED, favorites: ['p1', 'group:g1', 'group:g2', 'p5'] }
  const into = { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1' } as const
  assert.deepEqual(drop(saved, { ...into, targetKey: 'p3', position: 'before' }), {
    groups: [{ ...CORE, projects: ['p2', 'p1', 'p3'] }, OTHER],
    favorites: ['group:g1', 'group:g2', 'p5']
  })
  assert.deepEqual(drop(saved, { ...into, targetKey: 'p2', position: 'after', projectKey: 'p4' }, { container: 'fav:group:g2', canReorder: false }), {
    groups: [{ ...CORE, projects: ['p2', 'p4', 'p3'] }],
    favorites: ['p1', 'group:g1', 'p5']
  })
  assert.deepEqual(drop(saved, { ...into, targetKey: 'p2', position: 'before', projectKey: 'p3' }, { container: 'fav:group:g1', canReorder: false }), {
    groups: [{ ...CORE, projects: ['p3', 'p2'] }, OTHER]
  })
})

test('a project dropped out of its group goes next to the target, and without a target only leaves the group', () => {
  const out = { kind: 'remove-from-group', projectKey: 'p2' } as const
  const from = { container: 'group:g1' }
  const groups = [{ ...CORE, projects: ['p3'] }, OTHER]
  assert.deepEqual(drop(SAVED, { ...out, targetKey: 'p5', position: 'before' }, from), {
    groups,
    manualOrder: { folder: [], flat: ['p1', 'group:g1', 'gone', 'group:g2', 'p3', 'p2', 'p4', 'p5'] }
  })
  assert.deepEqual(drop(SAVED, { ...out, targetKey: 'p5', position: 'after' }, from), {
    groups,
    manualOrder: { folder: [], flat: ['p1', 'group:g1', 'gone', 'group:g2', 'p3', 'p5', 'p4', 'p2'] }
  })
  assert.deepEqual(drop(SAVED, out, from), { groups })
  // Without `Sort by: Manual` there is a drop line but no target.
  assert.deepEqual(drop(SAVED, { ...out, position: 'before' }, { ...from, canReorder: false }), { groups })
})

test('the last project dropped out of a group deletes the group, also from Favorites', () => {
  const saved = { ...SAVED, favorites: ['p1', 'group:g2', 'p5'] }
  assert.deepEqual(drop(saved, { kind: 'remove-from-group', projectKey: 'p4' }, { container: 'group:g2' }), { groups: [CORE], favorites: ['p1', 'p5'] })
})

test('a project absent from the tree keeps its place in the saved order after a reorder', () => {
  const saved = { ...SAVED, groups: [], manualOrder: { folder: [], flat: ['p1', 'gone', 'p2', 'p3', 'p4', 'p5'] } }
  assert.deepEqual(drop(saved, { kind: 'reorder-projects', draggedKey: 'p5', targetKey: 'p1', position: 'before' }), {
    manualOrder: { folder: [], flat: ['p5', 'gone', 'p1', 'p2', 'p3', 'p4'] }
  })
})
