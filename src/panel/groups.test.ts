import { assert, test } from 'orca/testing'
import type { Attention, GroupNode, TreeNode, WorkspaceNode } from '../types'
import { classifyDraggable, resolveDropAction } from './drag-drop'
import { FAVORITES_SECTION_KEY, addFavorite, removeFavorite } from './favorites'
import { groupTree } from './grouping'
import { NEUTRAL_GROUP_COLOR, groupPaint } from './group-color'
import {
  GROUPS_STORAGE_KEY,
  createGroup,
  favoritesWithNewGroup,
  editGroup,
  groupKey,
  hideWithGroups,
  moveProjectToGroup,
  parseGroups,
  projectGroupMenu,
  removeProjectFromGroup,
  removeProjectFromGroupWithFavorites,
  replaceInManualOrder,
  syncGroupKeys,
  ungroup,
  unhideWithGroups,
  type UserGroup
} from './groups'
import { HIDDEN_SECTION_KEY, hideProject, resolveReveal, splitSections } from './hidden'
import { EMPTY_MANUAL_ORDER, reorderProjects } from './manual-order'
import { allCollapsed, containerKeys, filterNodes, pathTo, rowDescription, visibleRows } from './rows'

function project(
  key: string,
  label: string,
  opts: { attention?: Attention; activeAt?: number; children?: WorkspaceNode[] } = {}
): WorkspaceNode {
  return {
    kind: 'workspace',
    key,
    workspaceId: `ws:${key}`,
    label,
    linked: false,
    attention: opts.attention ?? 'none',
    ...(opts.activeAt !== undefined ? { activeAt: opts.activeAt } : {}),
    children: opts.children ?? []
  }
}

function worktree(key: string, label: string, primary = false): WorkspaceNode {
  return {
    kind: 'workspace',
    key,
    workspaceId: `ws:${key}`,
    label,
    linked: !primary,
    ...(primary ? { primary: true } : {}),
    attention: 'none',
    children: []
  }
}

function folder(key: string, label: string, children: TreeNode[]): GroupNode {
  return { kind: 'group', key, label, children }
}

test('parseGroups drops invalid entries and keeps a project key only in the first group that lists it', () => {
  const parsed = parseGroups([
    null,
    'bad',
    { id: '', name: 'No id', projects: ['p1'] },
    { id: 'g-empty-name', name: '   ', projects: ['p1'] },
    { id: 'g-empty-projects', name: 'Empty', projects: [] },
    { id: 'g-bad-keys', name: 'Only bad keys', projects: [123, '', null] },
    { id: 'g1', name: '  Work  ', projects: ['p1', 42, '', 'p2', 'p1'] },
    { id: 'g1', name: 'Duplicate id', projects: ['p3'] },
    { id: 'g2', name: 'Work', projects: ['p2', 'p3'] },
    { id: 'g3', name: 'All duped', projects: ['p1', 'p2'] }
  ])
  assert.deepEqual(parsed, [
    { id: 'g1', name: 'Work', projects: ['p1', 'p2'] },
    { id: 'g2', name: 'Work', projects: ['p3'] }
  ])
})

test('parseGroups keeps a palette colour (any case) and drops any other colour but keeps the group', () => {
  const parsed = parseGroups([
    { id: 'g1', name: 'Red', projects: ['p1'], color: '#EF4444' },
    { id: 'g2', name: 'Neutral', projects: ['p2'], color: '#737373' },
    { id: 'g3', name: 'Off palette', projects: ['p3'], color: '#123456' },
    { id: 'g4', name: 'Number', projects: ['p4'], color: 42 },
    { id: 'g5', name: 'Garbage', projects: ['p5'], color: 'red' },
    { id: 'g6', name: 'Short', projects: ['p6'], color: '#fff' },
    { id: 'g7', name: 'Null', projects: ['p7'], color: null }
  ])
  assert.deepEqual(parsed, [
    { id: 'g1', name: 'Red', projects: ['p1'], color: '#ef4444' },
    { id: 'g2', name: 'Neutral', projects: ['p2'], color: '#737373' },
    { id: 'g3', name: 'Off palette', projects: ['p3'] },
    { id: 'g4', name: 'Number', projects: ['p4'] },
    { id: 'g5', name: 'Garbage', projects: ['p5'] },
    { id: 'g6', name: 'Short', projects: ['p6'] },
    { id: 'g7', name: 'Null', projects: ['p7'] }
  ])
})

test('groups:v1 data saved before colours loads with the same groups, names and projects and no colour', () => {
  const stored = [
    { id: 'g1', name: 'Work', projects: ['p1', 'p2'] },
    { id: 'g2', name: 'Play', projects: ['p3'] }
  ]
  const parsed = parseGroups(stored)
  assert.deepEqual(parsed, stored)
  assert.equal(parsed.some((group) => 'color' in group), false)
  assert.equal(GROUPS_STORAGE_KEY, 'groups:v1')
})

test('createGroup stores the chosen colour; neutral or no colour gives an uncoloured group', () => {
  const green = createGroup([], 'Green', 'p1', 'g1', '#22C55E')
  assert.deepEqual(green!.group, { id: 'g1', name: 'Green', projects: ['p1'], color: '#22c55e' })
  const neutral = createGroup([], 'Plain', 'p1', 'g1', NEUTRAL_GROUP_COLOR)
  assert.deepEqual(neutral!.group, { id: 'g1', name: 'Plain', projects: ['p1'] })
  assert.equal(groupPaint(neutral!.group.color), null)
  assert.deepEqual(createGroup([], 'None', 'p1', 'g1')!.group, { id: 'g1', name: 'None', projects: ['p1'] })
})

test('editGroup keeps the id and projects and updates name and colour; neutral clears the colour', () => {
  const groups: UserGroup[] = [
    { id: 'g1', name: 'Old', projects: ['p1', 'p2'] },
    { id: 'g2', name: 'Other', projects: ['p3'], color: '#ec4899' }
  ]
  const edited = editGroup(groups, 'g1', '  New  ', '#14b8a6')
  assert.deepEqual(edited, [
    { id: 'g1', name: 'New', projects: ['p1', 'p2'], color: '#14b8a6' },
    { id: 'g2', name: 'Other', projects: ['p3'], color: '#ec4899' }
  ])
  assert.deepEqual(editGroup(edited!, 'g1', 'New', NEUTRAL_GROUP_COLOR)![0], { id: 'g1', name: 'New', projects: ['p1', 'p2'] })
})

test('createGroup and editGroup reject empty or whitespace-only names', () => {
  assert.equal(createGroup([], '', 'p1'), null)
  assert.equal(createGroup([], '   \t ', 'p1'), null)
  const created = createGroup([], 'Alpha', 'p1', 'g1')
  assert.ok(created)
  assert.equal(editGroup(created!.groups, 'g1', ''), null)
  assert.equal(editGroup(created!.groups, 'g1', '   '), null)
})

test('createGroup allows duplicate names and editGroup keeps the group id', () => {
  const first = createGroup([], 'Shared', 'p1', 'g1')
  assert.ok(first)
  const second = createGroup(first!.groups, 'Shared', 'p2', 'g2')
  assert.ok(second)
  assert.equal(second!.groups.length, 2)
  const renamed = editGroup(second!.groups, 'g1', '  Renamed  ')
  assert.ok(renamed)
  assert.equal(renamed![0].id, 'g1')
  assert.equal(renamed![0].name, 'Renamed')
  assert.deepEqual(renamed![0].projects, ['p1'])
})

test('a group whose last project leaves via move or removal is deleted', () => {
  const groups: UserGroup[] = [
    { id: 'g1', name: 'Solo', projects: ['p1'] },
    { id: 'g2', name: 'Target', projects: ['p2'] }
  ]
  const moved = moveProjectToGroup(groups, 'p1', 'g2')
  assert.deepEqual(moved, [{ id: 'g2', name: 'Target', projects: ['p2', 'p1'] }])
  const removed = removeProjectFromGroup([{ id: 'g1', name: 'Solo', projects: ['p1'] }], 'p1')
  assert.deepEqual(removed, [])
})

test('replaceInManualOrder places a newly created group at the project slot', () => {
  const order = ['p1', 'p2', 'p3']
  assert.deepEqual(replaceInManualOrder(order, order, 'p2', 'group:g1'), ['p1', 'group:g1', 'p3'])
  assert.deepEqual(replaceInManualOrder([], ['p1', 'p2', 'p3'], 'p2', 'group:g1'), ['p1', 'group:g1', 'p3'])
})

test('replaceInManualOrder keeps absent projects in their slots when the project has no saved slot', () => {
  assert.deepEqual(replaceInManualOrder(['p1', 'gone', 'p2'], ['p1', 'p2', 'p3', 'p4'], 'p3', 'group:g1'), ['p1', 'gone', 'p2', 'group:g1', 'p4'])
})

test('ungroup deletes the group and leaves projects in Projects, Favorites at slot, or Hidden', () => {
  const g: UserGroup = { id: 'g1', name: 'Core', projects: ['p2', 'p3'] }
  const inProjects = ungroup(
    { groups: [g], favorites: [], hidden: [], manualOrder: { folder: [], flat: ['p1', 'group:g1', 'p4'] } },
    'g1'
  )
  assert.deepEqual(inProjects.groups, [])
  assert.deepEqual(inProjects.manualOrder.flat, ['p1', 'p2', 'p3', 'p4'])

  const inFavorites = ungroup(
    { groups: [g], favorites: ['p1', 'group:g1', 'p4'], hidden: [], manualOrder: EMPTY_MANUAL_ORDER },
    'g1'
  )
  assert.deepEqual(inFavorites.groups, [])
  assert.deepEqual(inFavorites.favorites, ['p1', 'p2', 'p3', 'p4'])

  const inHidden = ungroup(
    { groups: [g], favorites: [], hidden: ['p1', 'group:g1'], manualOrder: EMPTY_MANUAL_ORDER },
    'g1'
  )
  assert.deepEqual(inHidden.groups, [])
  assert.deepEqual(inHidden.hidden, ['p1', 'p2', 'p3'])
})

const sampleTree: TreeNode[] = [
  folder('f1', 'work', [
    project('p1', 'Alpha', { activeAt: 100, attention: 'working', children: [worktree('p1:main', 'Alpha', true), worktree('p1:wt', 'feat')] }),
    project('p2', 'Beta', { activeAt: 500, attention: 'permission' }),
    project('p3', 'Gamma', { activeAt: 300, attention: 'unread' })
  ])
]
const sampleGroups: UserGroup[] = [{ id: 'g1', name: 'Backend', projects: ['p1', 'p2'] }]

test('groupTree shows groups in None mode with worktrees and hides grouped projects from top level', () => {
  const out = groupTree(sampleTree, 'none', 'name', 'asc', [], sampleGroups)
  assert.deepEqual(
    out.map((n) => n.key),
    ['group:g1', 'p3']
  )
  const gNode = out[0] as GroupNode
  assert.equal(gNode.userGroup, true)
  assert.deepEqual(
    gNode.children.map((c) => c.key),
    ['p1', 'p2']
  )
  assert.equal(gNode.children[0].children.length, 2)
})

test('a group colour reaches its row node in Projects, Favorites and Hidden', () => {
  const colored: UserGroup[] = [{ ...sampleGroups[0], color: '#8b5cf6' }]
  const grouped = groupTree(sampleTree, 'none', 'name', 'asc', [], colored)
  assert.equal((grouped[0] as GroupNode).color, '#8b5cf6')
  const fav = splitSections(sampleTree, grouped, ['group:g1'], [], colored)
  assert.equal((fav.favSection!.children[0] as GroupNode).color, '#8b5cf6')
  const hid = splitSections(sampleTree, grouped, [], ['group:g1'], colored)
  assert.equal((hid.hiddenSection!.children[0] as GroupNode).color, '#8b5cf6')
})

test('groupTree omits group rows in Folder and Status modes without mutating stored groups', () => {
  const snapshot = structuredClone(sampleGroups)
  const byFolder = groupTree(sampleTree, 'folder', 'name', 'asc', [], sampleGroups)
  assert.equal(byFolder.some((n) => n.kind === 'group' && n.userGroup), false)
  assert.deepEqual(
    byFolder[0].children.map((c) => c.key),
    ['p1', 'p2', 'p3']
  )

  const byStatus = groupTree(sampleTree, 'status', 'name', 'asc', [], sampleGroups)
  assert.equal(byStatus.some((n) => n.kind === 'group' && n.userGroup), false)
  assert.deepEqual(
    byStatus.map((s) => s.key),
    ['status:permission', 'status:unread', 'status:working']
  )
  assert.deepEqual(sampleGroups, snapshot)
})

test('groupTree sorts groups among projects by Name, Recent, Status, and Manual, and sorts projects inside groups', () => {
  const byName = groupTree(sampleTree, 'none', 'name', 'asc', [], sampleGroups)
  assert.deepEqual(byName.map((n) => n.key), ['group:g1', 'p3'])
  assert.deepEqual(byName[0].children.map((c) => c.key), ['p1', 'p2'])

  const byNameDesc = groupTree(sampleTree, 'none', 'name', 'desc', [], sampleGroups)
  assert.deepEqual(byNameDesc.map((n) => n.key), ['p3', 'group:g1'])
  assert.deepEqual(byNameDesc[1].children.map((c) => c.key), ['p2', 'p1'])

  const byRecent = groupTree(sampleTree, 'none', 'recent', 'desc', [], sampleGroups)
  assert.deepEqual(byRecent.map((n) => n.key), ['group:g1', 'p3'])
  assert.deepEqual(byRecent[0].children.map((c) => c.key), ['p2', 'p1'])

  const byStatus = groupTree(sampleTree, 'none', 'status', 'desc', [], sampleGroups)
  assert.deepEqual(byStatus.map((n) => n.key), ['group:g1', 'p3'])
  assert.deepEqual(byStatus[0].children.map((c) => c.key), ['p2', 'p1'])

  const manualOrder = ['p3', 'group:g1', 'p2', 'p1']
  const byManual = groupTree(sampleTree, 'none', 'manual', 'asc', manualOrder, sampleGroups)
  assert.deepEqual(byManual.map((n) => n.key), ['p3', 'group:g1'])
  assert.deepEqual(byManual[1].children.map((c) => c.key), ['p2', 'p1'])

  const reorderedTop = reorderProjects(manualOrder, ['p3', 'group:g1'], 'group:g1', 'p3', 'before')
  const reorderedInside = reorderProjects(reorderedTop, ['p2', 'p1'], 'p1', 'p2', 'before')
  const afterDrag = groupTree(sampleTree, 'none', 'manual', 'asc', reorderedInside, sampleGroups)
  assert.deepEqual(afterDrag.map((n) => n.key), ['group:g1', 'p3'])
  assert.deepEqual(afterDrag[0].children.map((c) => c.key), ['p1', 'p2'])
})

test('drag-and-drop adds project to group, removes on drag out, and never creates a group on project-to-project drop', () => {
  const groupNode: GroupNode = { kind: 'group', key: 'group:g1', label: 'Team', userGroup: true, children: [project('p1', 'A')] }
  const projNode = project('p2', 'B')
  const metaProj = classifyDraggable(projNode, 0, { manualReorder: false, favoritesEnabled: true, hiddenEnabled: true, groupsEnabled: true })!
  assert.ok(metaProj)
  const add = resolveDropAction(
    { ...metaProj, key: 'p2', container: '' },
    { zone: 'outside-favorites', row: { key: 'group:g1', container: '', canReorder: false, position: 'before', isGroup: true, intoGroup: true } }
  )
  assert.deepEqual(add, { kind: 'add-to-group', projectKey: 'p2', groupKey: 'group:g1' })

  const removeOut = resolveDropAction(
    { ...metaProj, key: 'p1', container: 'group:g1' },
    { zone: 'outside-favorites', row: { key: 'p2', container: '', canReorder: false, position: 'after' } }
  )
  assert.deepEqual(removeOut, { kind: 'remove-from-group', projectKey: 'p1', position: 'after' })

  const projOnProj = resolveDropAction(
    { ...metaProj, key: 'p2', container: '' },
    { zone: 'outside-favorites', row: { key: 'p3', container: '', canReorder: false, position: 'before' } }
  )
  assert.deepEqual(projOnProj, { kind: 'none' })

  const metaGroup = classifyDraggable(groupNode, 0, { manualReorder: true, favoritesEnabled: true, hiddenEnabled: true })!
  assert.ok(metaGroup.isGroup)
  const favGroup = resolveDropAction(
    { ...metaGroup, key: 'group:g1', container: '' },
    { zone: 'favorites' }
  )
  assert.deepEqual(favGroup, { kind: 'add-favorite', key: 'group:g1' })
})

const sectionTree: TreeNode[] = [
  folder('f1', 'work', [
    project('p1', 'Alpha', { attention: 'unread' }),
    project('p2', 'Beta'),
    project('p3', 'Gamma')
  ])
]
const sectionGroups: UserGroup[] = [{ id: 'g1', name: 'Core', projects: ['p1', 'p2'] }]

test('favorited group shows in Favorites in every Group by mode and excludes its projects from Projects', () => {
  const favs = addFavorite([], groupKey('g1'))
  for (const mode of ['none', 'folder', 'status'] as const) {
    const grouped = groupTree(sectionTree, mode, 'name', 'asc', [], sectionGroups)
    const { favSection, mainNodes } = splitSections(sectionTree, grouped, favs, [], sectionGroups)
    assert.ok(favSection)
    assert.deepEqual(favSection!.children.map((n) => n.key), ['fav:group:g1'])
    assert.deepEqual(favSection!.children[0].children.map((n) => n.key), ['fav:p1', 'fav:p2'])
    const mainProjectKeys = visibleRows(mainNodes, new Set(), '')
      .filter((r) => r.node.kind === 'workspace')
      .map((r) => r.node.key)
    assert.deepEqual(mainProjectKeys, ['p3'])
  }
  assert.deepEqual(removeFavorite(favs, 'fav:group:g1'), [])
})

test('hidden group shows as one row in Hidden and hides its projects in every Group by mode', () => {
  const { hidden, favorites } = hideProject([], ['group:g1'], sectionTree, 'group:g1', sectionGroups)
  assert.deepEqual(hidden, ['group:g1'])
  assert.deepEqual(favorites, [])
  for (const mode of ['none', 'folder', 'status'] as const) {
    const grouped = groupTree(sectionTree, mode, 'name', 'asc', [], sectionGroups)
    const { favSection, mainNodes, hiddenSection } = splitSections(sectionTree, grouped, favorites, hidden, sectionGroups)
    assert.equal(favSection, null)
    assert.ok(hiddenSection)
    assert.deepEqual(hiddenSection!.children.map((n) => n.key), ['hidden:group:g1'])
    const mainProjectKeys = visibleRows(mainNodes, new Set(), '')
      .filter((r) => r.node.kind === 'workspace')
      .map((r) => r.node.key)
    assert.deepEqual(mainProjectKeys, ['p3'])
  }
})

test('favoriting or hiding a single project removes it from its group', () => {
  const solo: UserGroup[] = [{ id: 'g1', name: 'Solo', projects: ['p1'] }]
  assert.deepEqual(removeProjectFromGroup(solo, 'p1'), [])
  const pair: UserGroup[] = [{ id: 'g1', name: 'Pair', projects: ['p1', 'p2'] }]
  assert.deepEqual(removeProjectFromGroup(pair, 'p1'), [{ id: 'g1', name: 'Pair', projects: ['p2'] }])
})

test('filter matches group name with all its projects and matches a project inside its group', () => {
  const grouped = groupTree(sectionTree, 'none', 'name', 'asc', [], sectionGroups)
  const byGroupName = filterNodes(grouped, 'core')
  assert.equal(byGroupName.length, 1)
  assert.equal(byGroupName[0].key, 'group:g1')
  assert.deepEqual(byGroupName[0].children.map((c) => c.key), ['p1', 'p2'])

  const byProjectName = filterNodes(grouped, 'beta')
  assert.equal(byProjectName.length, 1)
  assert.equal(byProjectName[0].key, 'group:g1')
  assert.deepEqual(byProjectName[0].children.map((c) => c.key), ['p2'])
})

test('tree readers handle user groups and resolveReveal expands groups in Projects and Favorites but not Hidden', () => {
  const grouped = groupTree(sectionTree, 'none', 'name', 'asc', [], sectionGroups)
  assert.deepEqual(containerKeys(grouped), ['group:g1'])
  assert.equal(allCollapsed(grouped, new Set(['group:g1'])), true)
  assert.deepEqual(pathTo(grouped, (n) => n.key === 'p1'), ['group:g1'])

  const foldedRows = visibleRows(grouped, new Set(['group:g1']), '')
  assert.equal(foldedRows[0].attention, 'unread')
  assert.equal(rowDescription(foldedRows[0]), 'Core · Unread inside')

  const inProjects = resolveReveal(sectionTree, grouped, [], [], new Set(['group:g1']), null, 'ws:p1', sectionGroups)
  assert.equal(inProjects.found, true)
  assert.equal(inProjects.collapsed.has('group:g1'), false)

  const inFavorites = resolveReveal(
    sectionTree,
    grouped,
    ['group:g1'],
    [],
    new Set([FAVORITES_SECTION_KEY, 'fav:group:g1']),
    null,
    'ws:p1',
    sectionGroups
  )
  assert.equal(inFavorites.found, true)
  assert.equal(inFavorites.collapsed.has('fav:group:g1'), false)

  const inHidden = resolveReveal(
    sectionTree,
    grouped,
    [],
    ['group:g1'],
    new Set([HIDDEN_SECTION_KEY, 'hidden:group:g1']),
    null,
    'ws:p1',
    sectionGroups
  )
  assert.equal(inHidden.found, false)
  assert.equal(inHidden.collapsed.has(HIDDEN_SECTION_KEY), true)
  assert.equal(inHidden.collapsed.has('hidden:group:g1'), true)
})

test('syncGroupKeys removes a favorited project placed into a group and drops deleted group keys', () => {
  const created = createGroup([], 'Fresh', 'fav:p1', 'g1')!
  const favsAfterCreate = syncGroupKeys(['p1', 'p2'], created.groups, 'fav:p1')
  assert.deepEqual(favsAfterCreate, ['p2'])

  const grouped: UserGroup[] = [{ id: 'g1', name: 'Core', projects: ['p2'] }]
  const moved = moveProjectToGroup(grouped, 'fav:p1', 'g1')
  const favsAfterMove = syncGroupKeys(['group:g1', 'p1'], moved, 'fav:p1')
  assert.deepEqual(favsAfterMove, ['group:g1'])

  const afterLastLeaves = removeProjectFromGroup([{ id: 'g1', name: 'Solo', projects: ['p1'] }], 'p1')
  assert.deepEqual(syncGroupKeys(['group:g1', 'p1'], afterLastLeaves), ['p1'])
})

test('hideWithGroups changes nothing for a project that is not in the tree', () => {
  assert.deepEqual(hideWithGroups([], ['group:g1'], [{ id: 'g1', name: 'Core', projects: ['p2'] }], [], 'p2'), { hidden: [] })
})

test('unhideWithGroups unhides a project inside a hidden group and deletes the group when emptied', () => {
  const two: UserGroup[] = [{ id: 'g1', name: 'Work', projects: ['p1', 'p2'] }]
  const partial = unhideWithGroups(['group:g1'], two, 'hidden:p1')
  assert.equal(partial.groupsChanged, true)
  assert.deepEqual(partial.hidden, ['group:g1'])
  assert.deepEqual(partial.groups, [{ id: 'g1', name: 'Work', projects: ['p2'] }])

  const one: UserGroup[] = [{ id: 'g1', name: 'Work', projects: ['p1'] }]
  const emptied = unhideWithGroups(['group:g1'], one, 'hidden:p1')
  assert.equal(emptied.groupsChanged, true)
  assert.deepEqual(emptied.hidden, [])
  assert.deepEqual(emptied.groups, [])

  const direct = unhideWithGroups(['p1', 'group:g1'], one, 'hidden:group:g1')
  assert.equal(direct.groupsChanged, false)
  assert.deepEqual(direct.hidden, ['p1'])
  assert.deepEqual(direct.groups, one)
})

test('ungroup places reordered projects at the group slot in manualOrder.flat', () => {
  const groups: UserGroup[] = [{ id: 'g1', name: 'Work', projects: ['p1', 'p2'] }]
  const result = ungroup(
    {
      groups,
      favorites: [],
      hidden: [],
      manualOrder: { folder: [], flat: ['p0', 'group:g1', 'p3', 'p2', 'p1'] }
    },
    'g1'
  )
  assert.deepEqual(result.manualOrder.flat, ['p0', 'p1', 'p2', 'p3'])
})

test('projectGroupMenu returns New group and Move to group for ungrouped projects in None mode', () => {
  const g1: UserGroup = { id: 'g1', name: 'Alpha', projects: ['p1'] }
  const g2: UserGroup = { id: 'g2', name: 'Beta', projects: ['p2'] }

  // With existing groups: New group… shown, Move to group lists all existing groups, no Remove from group.
  const withGroups = projectGroupMenu([g1, g2], 'p3', 'none', new Set(['p1', 'p2', 'p3']))
  assert.equal(withGroups.showNewGroup, true)
  assert.equal(withGroups.showRemoveFromGroup, false)
  assert.deepEqual(withGroups.moveToGroups, [g1, g2])

  // With no groups at all: New group… shown, Move to group omitted (empty list).
  const noGroups = projectGroupMenu([], 'p3', 'none', new Set(['p3']))
  assert.equal(noGroups.showNewGroup, true)
  assert.equal(noGroups.showRemoveFromGroup, false)
  assert.deepEqual(noGroups.moveToGroups, [])
})

test('projectGroupMenu returns Remove from group and other groups for grouped projects in None mode', () => {
  const g1: UserGroup = { id: 'g1', name: 'Alpha', projects: ['p1'] }
  const g2: UserGroup = { id: 'g2', name: 'Beta', projects: ['p2'] }

  // Multiple groups: no New group…, Remove from group shown, Move to group lists only other groups.
  const loaded = new Set(['p1', 'p2'])
  const withOther = projectGroupMenu([g1, g2], 'p1', 'none', loaded)
  assert.equal(withOther.showNewGroup, false)
  assert.equal(withOther.showRemoveFromGroup, true)
  assert.deepEqual(withOther.moveToGroups, [g2])

  // Also works for a favorited copy key (`fav:p1`).
  const favCopy = projectGroupMenu([g1, g2], 'fav:p1', 'none', loaded)
  assert.equal(favCopy.showNewGroup, false)
  assert.equal(favCopy.showRemoveFromGroup, true)
  assert.deepEqual(favCopy.moveToGroups, [g2])

  // Only one group: no New group…, Remove from group shown, Move to group omitted (empty list).
  const onlyGroup = projectGroupMenu([g1], 'p1', 'none', loaded)
  assert.equal(onlyGroup.showNewGroup, false)
  assert.equal(onlyGroup.showRemoveFromGroup, true)
  assert.deepEqual(onlyGroup.moveToGroups, [])
})

test('projectGroupMenu leaves out of Move to group a group with no project in the loaded tree', () => {
  const g1: UserGroup = { id: 'g1', name: 'Alpha', projects: ['p1', 'gone1'] }
  const g2: UserGroup = { id: 'g2', name: 'Absent', projects: ['gone2', 'gone3'] }
  const g3: UserGroup = { id: 'g3', name: 'Partly', projects: ['gone4', 'p2'] }
  const loaded = new Set(['p1', 'p2', 'p3'])
  assert.deepEqual(projectGroupMenu([g1, g2, g3], 'p3', 'none', loaded).moveToGroups, [g1, g3])
  assert.deepEqual(projectGroupMenu([g1, g2, g3], 'p1', 'none', loaded).moveToGroups, [g3])
})

test('projectGroupMenu hides all group items in Folder and Status modes', () => {
  const g1: UserGroup = { id: 'g1', name: 'Alpha', projects: ['p1'] }
  const g2: UserGroup = { id: 'g2', name: 'Beta', projects: ['p2'] }

  const loaded = new Set(['p1', 'p2', 'p3'])
  for (const mode of ['folder', 'status'] as const) {
    assert.deepEqual(projectGroupMenu([g1, g2], 'p3', mode, loaded), {
      showNewGroup: false,
      showRemoveFromGroup: false,
      moveToGroups: []
    })
    assert.deepEqual(projectGroupMenu([g1, g2], 'p1', mode, loaded), {
      showNewGroup: false,
      showRemoveFromGroup: false,
      moveToGroups: []
    })
  }
})

test('removeProjectFromGroupWithFavorites preserves favorites slot on partial and last-project removal', () => {
  const pair: UserGroup[] = [{ id: 'g1', name: 'Core', projects: ['p1', 'p2'] }]
  const partial = removeProjectFromGroupWithFavorites(pair, ['p0', 'group:g1', 'p3'], 'fav:p1')
  assert.deepEqual(partial.groups, [{ id: 'g1', name: 'Core', projects: ['p2'] }])
  assert.deepEqual(partial.favorites, ['p0', 'group:g1', 'p1', 'p3'])
  assert.equal(partial.favoritesChanged, true)

  const solo: UserGroup[] = [{ id: 'g1', name: 'Core', projects: ['p2'] }]
  const emptied = removeProjectFromGroupWithFavorites(solo, ['p0', 'group:g1', 'p3'], 'fav:p2')
  assert.deepEqual(emptied.groups, [])
  assert.deepEqual(emptied.favorites, ['p0', 'p2', 'p3'])
  assert.equal(emptied.favoritesChanged, true)

  const unfav = removeProjectFromGroupWithFavorites(pair, ['p0'], 'p1')
  assert.deepEqual(unfav.groups, [{ id: 'g1', name: 'Core', projects: ['p2'] }])
  assert.deepEqual(unfav.favorites, ['p0'])
  assert.equal(unfav.favoritesChanged, false)
})

test('createGroup with two projects puts target first, removes dragged from its old group (deleting if empty), and takes target slot in manual order', () => {
  const existing: UserGroup[] = [
    { id: 'g1', name: 'Old', projects: ['p2'] },
    { id: 'g2', name: 'Keep', projects: ['p3', 'p4'] }
  ]
  const created = createGroup(existing, 'Pair', ['p1', 'p2'], 'g3')
  assert.ok(created)
  assert.deepEqual(created.group, { id: 'g3', name: 'Pair', projects: ['p1', 'p2'] })
  // g1 became empty when p2 left, so it was deleted; g2 stays.
  assert.deepEqual(created.groups, [
    { id: 'g2', name: 'Keep', projects: ['p3', 'p4'] },
    { id: 'g3', name: 'Pair', projects: ['p1', 'p2'] }
  ])

  // Empty/whitespace name still rejected when creating from two projects.
  assert.equal(createGroup(existing, '   ', ['p1', 'p2']), null)

  // Manual order replaces target's slot with the new group key.
  const nextFlat = replaceInManualOrder(['p0', 'p1', 'p5'], ['p0', 'p1', 'p5'], 'p1', 'group:g3')
  assert.deepEqual(nextFlat, ['p0', 'group:g3', 'p5'])
})

test('a group made in Favorites takes the target slot there; one made in Projects takes its projects out of Favorites', () => {
  const created = createGroup([{ id: 'g1', name: 'Old', projects: ['p2'] }], 'Pair', ['fav:p1', 'fav:p2'], 'g3')!
  const favorites = ['p0', 'p1', 'group:g1', 'p5']
  // g1 lost its only project, so its key goes too.
  assert.deepEqual(favoritesWithNewGroup(favorites, created.groups, 'g3', ['fav:p1', 'fav:p2'], true), ['p0', 'group:g3', 'p5'])
  assert.deepEqual(favoritesWithNewGroup(['p2', 'p1'], created.groups, 'g3', ['fav:p1', 'fav:p2'], true), ['group:g3'])
  assert.deepEqual(favoritesWithNewGroup(favorites, created.groups, 'g3', ['fav:p1'], false), ['p0', 'p5'])
})
