import { assert, test } from 'orca/testing'
import type { GroupNode, TreeNode, WorkspaceNode } from '../types'
import type { SortMode } from './display'
import { classifyDraggable, dragContainer, dropBand, dropHint, dropLineDepth, dropLine, dropMovesNothing, dropOwnerIndex, isProjectRow, lastRowUnder, projectsDragOptions, resolveDropAction, sameDrop, type DragSource, type DropAction } from './drag-drop'
import { FAVORITES_SECTION_KEY } from './favorites'
import { moveProjectToGroup } from './groups'

function workspace(overrides: Partial<WorkspaceNode> & { key: string }): WorkspaceNode {
  return {
    kind: 'workspace',
    workspaceId: `ws-${overrides.key}`,
    label: overrides.key,
    linked: false,
    attention: 'none',
    children: [],
    ...overrides
  }
}

function group(overrides: Partial<GroupNode> & { key: string }): GroupNode {
  return {
    kind: 'group',
    label: overrides.key,
    children: [],
    ...overrides
  }
}

test('isProjectRow is true only for main project rows', () => {
  assert.equal(isProjectRow(workspace({ key: 'p1' })), true)
  assert.equal(isProjectRow(workspace({ key: 'p2', children: [workspace({ key: 'w1', linked: true })] })), true)
  assert.equal(isProjectRow(workspace({ key: 'w1', linked: true })), false)
  assert.equal(isProjectRow(workspace({ key: 'p1-main', primary: true })), false)
  assert.equal(isProjectRow(group({ key: 'dir:a' })), false)
  assert.equal(isProjectRow(group({ key: 'section:working', section: true })), false)
})

test('classifyDraggable allows dragging projects in Projects even when manual reorder is off', () => {
  const project = workspace({ key: 'p1' })
  assert.deepEqual(classifyDraggable(project, 1, { manualReorder: false, favoritesEnabled: true }), {
    section: 'projects',
    isProject: true,
    canReorder: false,
    canFavorite: true
  })
  assert.deepEqual(classifyDraggable(project, 1, { manualReorder: true, favoritesEnabled: true }), {
    section: 'projects',
    isProject: true,
    canReorder: true,
    canFavorite: true
  })
  assert.equal(classifyDraggable(project, 1, { manualReorder: false, favoritesEnabled: false }), null)
})

test('classifyDraggable respects favoritesEnabled: false when manualReorder is true', () => {
  const project = workspace({ key: 'p1' })
  const meta = classifyDraggable(project, 1, { manualReorder: true, favoritesEnabled: false })
  assert.deepEqual(meta, {
    section: 'projects',
    isProject: true,
    canReorder: true,
    canFavorite: false
  })
  const source: DragSource = { key: 'p1', container: 'dir:a', ...meta }
  assert.deepEqual(resolveDropAction(source, { zone: 'favorites' }), { kind: 'none' })
  assert.deepEqual(
    resolveDropAction(source, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'dir:a', canReorder: true, position: 'before' }
    }),
    { kind: 'reorder-projects', draggedKey: 'p1', targetKey: 'p2', position: 'before' }
  )
})

test('classifyDraggable rejects non-project rows in Projects', () => {
  const opts = { manualReorder: true, favoritesEnabled: true }
  assert.equal(classifyDraggable(workspace({ key: 'w1', linked: true }), 2, opts), null)
  assert.equal(classifyDraggable(workspace({ key: 'p1-main', primary: true }), 2, opts), null)
  assert.equal(classifyDraggable(group({ key: 'dir:a' }), 0, opts), null)
  assert.equal(classifyDraggable(group({ key: 'section:working', section: true }), 0, opts), null)
})

test('classifyDraggable distinguishes project and linked worktree rows in Favorites', () => {
  const opts = { manualReorder: false, favoritesEnabled: true }
  assert.deepEqual(classifyDraggable(workspace({ key: 'fav:p1' }), 0, opts), {
    section: 'favorites',
    isProject: true,
    canReorder: true,
    canFavorite: true
  })
  assert.deepEqual(classifyDraggable(workspace({ key: 'fav:w1', linked: true }), 0, opts), {
    section: 'favorites',
    isProject: false,
    canReorder: true,
    canFavorite: true
  })
  assert.equal(classifyDraggable(workspace({ key: 'fav:p1-main', primary: true }), 1, opts), null)
  assert.equal(classifyDraggable(workspace({ key: 'fav:p1' }), 0, { manualReorder: false, favoritesEnabled: false }), null)
})

test('resolveDropAction adds a project dragged from Projects onto Favorites with optional position', () => {
  const source: DragSource = {
    key: 'p1',
    container: 'dir:a',
    section: 'projects',
    isProject: true,
    canReorder: false,
    canFavorite: true
  }
  assert.deepEqual(resolveDropAction(source, { zone: 'favorites' }), {
    kind: 'add-favorite',
    key: 'p1'
  })
  assert.deepEqual(
    resolveDropAction(source, {
      zone: 'favorites',
      row: { key: 'fav:p2', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'before' }
    }),
    { kind: 'add-favorite', key: 'p1', targetKey: 'fav:p2', position: 'before' }
  )
  assert.deepEqual(
    resolveDropAction(source, {
      zone: 'favorites',
      row: { key: 'fav:p2', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'after' }
    }),
    { kind: 'add-favorite', key: 'p1', targetKey: 'fav:p2', position: 'after' }
  )
  assert.deepEqual(
    resolveDropAction(source, {
      zone: 'favorites',
      row: { key: 'fav:w1', container: 'fav:p2', canReorder: false, position: 'before' }
    }),
    { kind: 'add-favorite', key: 'p1' }
  )
})

test('resolveDropAction removes a project dragged from Favorites outside Favorites', () => {
  const source: DragSource = {
    key: 'fav:p1',
    container: FAVORITES_SECTION_KEY,
    section: 'favorites',
    isProject: true,
    canReorder: true,
    canFavorite: true
  }
  assert.deepEqual(resolveDropAction(source, { zone: 'outside-favorites' }), {
    kind: 'remove-favorite',
    key: 'p1'
  })
  assert.deepEqual(
    resolveDropAction(source, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'dir:a', canReorder: false, position: 'after' }
    }),
    { kind: 'remove-favorite', key: 'p1' }
  )
})

test('resolveDropAction is a no-op when dropping on the same section without a valid reorder', () => {
  const favProject: DragSource = {
    key: 'fav:p1',
    container: FAVORITES_SECTION_KEY,
    section: 'favorites',
    isProject: true,
    canReorder: true,
    canFavorite: true
  }
  assert.deepEqual(resolveDropAction(favProject, { zone: 'favorites' }), { kind: 'none' })
  assert.deepEqual(
    resolveDropAction(favProject, {
      zone: 'favorites',
      row: { key: 'fav:p1', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'before' }
    }),
    { kind: 'none' }
  )

  const project: DragSource = {
    key: 'p1',
    container: 'dir:a',
    section: 'projects',
    isProject: true,
    canReorder: false,
    canFavorite: true
  }
  assert.deepEqual(resolveDropAction(project, { zone: 'outside-favorites' }), { kind: 'none' })
  assert.deepEqual(
    resolveDropAction(project, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'dir:a', canReorder: false, position: 'after' }
    }),
    { kind: 'none' }
  )
})

test('resolveDropAction preserves reordering within Favorites and within Projects', () => {
  const favProject: DragSource = {
    key: 'fav:p1',
    container: FAVORITES_SECTION_KEY,
    section: 'favorites',
    isProject: true,
    canReorder: true,
    canFavorite: true
  }
  assert.deepEqual(
    resolveDropAction(favProject, {
      zone: 'favorites',
      row: { key: 'fav:p2', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'after' }
    }),
    { kind: 'reorder-favorites', draggedKey: 'fav:p1', targetKey: 'fav:p2', position: 'after' }
  )

  const manualProject: DragSource = {
    key: 'p1',
    container: 'dir:a',
    section: 'projects',
    isProject: true,
    canReorder: true,
    canFavorite: true
  }
  assert.deepEqual(
    resolveDropAction(manualProject, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'dir:a', canReorder: true, position: 'before' }
    }),
    { kind: 'reorder-projects', draggedKey: 'p1', targetKey: 'p2', position: 'before' }
  )
})

test('resolveDropAction does not add or remove non-project rows from Favorites', () => {
  const favWorktree: DragSource = {
    key: 'fav:w1',
    container: FAVORITES_SECTION_KEY,
    section: 'favorites',
    isProject: false,
    canReorder: true,
    canFavorite: true
  }
  assert.deepEqual(resolveDropAction(favWorktree, { zone: 'outside-favorites' }), { kind: 'none' })
  assert.deepEqual(
    resolveDropAction(favWorktree, {
      zone: 'favorites',
      row: { key: 'fav:p1', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'before' }
    }),
    { kind: 'reorder-favorites', draggedKey: 'fav:w1', targetKey: 'fav:p1', position: 'before' }
  )

  const nonProject: DragSource = {
    key: 'w1',
    container: 'p1',
    section: 'projects',
    isProject: false,
    canReorder: false,
    canFavorite: true
  }
  assert.deepEqual(resolveDropAction(nonProject, { zone: 'favorites' }), { kind: 'none' })
})

test('classifyDraggable and resolveDropAction support hiding and unhiding projects even when favoritesEnabled is false', () => {
  const project = workspace({ key: 'p1' })
  const meta = classifyDraggable(project, 1, { manualReorder: false, favoritesEnabled: false, hiddenEnabled: true })
  assert.deepEqual(meta, {
    section: 'projects',
    isProject: true,
    canReorder: false,
    canFavorite: false
  })
  const projectSource: DragSource = { key: 'p1', container: 'dir:a', ...meta }
  assert.deepEqual(resolveDropAction(projectSource, { zone: 'hidden' }), { kind: 'hide-project', key: 'p1' })

  const hiddenMeta = classifyDraggable(workspace({ key: 'hidden:p1' }), 0, {
    manualReorder: false,
    favoritesEnabled: false,
    hiddenEnabled: true
  })
  assert.deepEqual(hiddenMeta, {
    section: 'hidden',
    isProject: true,
    canReorder: false,
    canFavorite: false
  })
  const hiddenSource: DragSource = { key: 'hidden:p1', container: 'section:hidden', ...hiddenMeta }
  assert.deepEqual(resolveDropAction(hiddenSource, { zone: 'outside-favorites' }), { kind: 'unhide-project', key: 'p1' })
  assert.deepEqual(resolveDropAction(hiddenSource, { zone: 'hidden' }), { kind: 'none' })

  // Non-project rows (worktrees) cannot be hidden or dragged from Hidden.
  assert.equal(
    classifyDraggable(workspace({ key: 'hidden:w1', linked: true }), 1, {
      manualReorder: false,
      favoritesEnabled: false,
      hiddenEnabled: true
    }),
    null
  )
  const worktreeSource: DragSource = {
    key: 'w1',
    container: 'p1',
    section: 'projects',
    isProject: false,
    canReorder: false,
    canFavorite: false
  }
  assert.deepEqual(resolveDropAction(worktreeSource, { zone: 'hidden' }), { kind: 'none' })
})

test('projectsDragOptions enables dragging ungrouped and grouped projects in None mode for every sort and disables while filtering', () => {
  const ungrouped = workspace({ key: 'p1' })
  const grouped = workspace({ key: 'p2' })
  const sorts: SortMode[] = ['name', 'recent', 'status', 'manual']
  for (const sort of sorts) {
    const opts = projectsDragOptions('none', sort, false)
    assert.equal(opts.groupsEnabled, true)
    assert.equal(opts.manualReorder, sort === 'manual')
    for (const [node, depth] of [
      [ungrouped, 0],
      [grouped, 1]
    ] as const) {
      const meta = classifyDraggable(node, depth, opts)
      assert.deepEqual(meta, {
        section: 'projects',
        isProject: true,
        canReorder: sort === 'manual',
        canFavorite: true
      })
    }
  }
  const filteredOpts = projectsDragOptions('none', 'manual', true)
  assert.equal(classifyDraggable(ungrouped, 0, filteredOpts), null)
  assert.equal(classifyDraggable(grouped, 1, filteredOpts), null)
})

test('group drag-and-drop works in non-Manual sort without reordering or changing manual order', () => {
  const opts = projectsDragOptions('none', 'name', false)
  const ungroupedMeta = classifyDraggable(workspace({ key: 'p1' }), 0, opts)!
  const groupedMeta = classifyDraggable(workspace({ key: 'p2' }), 1, opts)!
  assert.equal(ungroupedMeta.canReorder, false)
  assert.equal(groupedMeta.canReorder, false)

  // Drop ungrouped project onto a group row -> add-to-group.
  assert.deepEqual(
    resolveDropAction(
      { ...ungroupedMeta, key: 'p1', container: '' },
      { zone: 'outside-favorites', row: { key: 'group:g1', container: '', canReorder: false, position: 'before', isGroup: true, intoGroup: true } }
    ),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1' }
  )

  // Drop grouped project onto another group row -> add-to-group, removing from previous group.
  const moveAction = resolveDropAction(
    { ...groupedMeta, key: 'p2', container: 'group:g1' },
    { zone: 'outside-favorites', row: { key: 'group:g2', container: '', canReorder: false, position: 'after', isGroup: true, intoGroup: true } }
  )
  assert.deepEqual(moveAction, { kind: 'add-to-group', projectKey: 'p2', groupKey: 'group:g2' })
  const movedGroups = moveProjectToGroup(
    [
      { id: 'g1', name: 'One', projects: ['p2', 'p3'] },
      { id: 'g2', name: 'Two', projects: ['p4'] }
    ],
    'p2',
    'g2'
  )
  assert.deepEqual(movedGroups, [
    { id: 'g1', name: 'One', projects: ['p3'] },
    { id: 'g2', name: 'Two', projects: ['p4', 'p2'] }
  ])

  // Drop grouped project onto ungrouped project row or empty Projects area -> remove-from-group.
  assert.deepEqual(
    resolveDropAction(
      { ...groupedMeta, key: 'p2', container: 'group:g1' },
      { zone: 'outside-favorites', row: { key: 'p1', container: '', canReorder: false, position: 'before' } }
    ),
    { kind: 'remove-from-group', projectKey: 'p2', position: 'before' }
  )
  assert.deepEqual(
    resolveDropAction({ ...groupedMeta, key: 'p2', container: 'group:g1' }, { zone: 'outside-favorites' }),
    { kind: 'remove-from-group', projectKey: 'p2' }
  )

  // Drop ungrouped project onto ungrouped project, or grouped onto sibling in same group -> no-op (never reorder-projects, never creates group).
  assert.deepEqual(
    resolveDropAction(
      { ...ungroupedMeta, key: 'p1', container: '' },
      { zone: 'outside-favorites', row: { key: 'p3', container: '', canReorder: false, position: 'after' } }
    ),
    { kind: 'none' }
  )
  assert.deepEqual(
    resolveDropAction(
      { ...groupedMeta, key: 'p2', container: 'group:g1' },
      { zone: 'outside-favorites', row: { key: 'p3', container: 'group:g1', canReorder: false, position: 'after' } }
    ),
    { kind: 'none' }
  )
})

test('dropping on insertion line inside a group or below an expanded group row adds to that group in Manual and non-Manual sorts', () => {
  const manualSource: DragSource = { key: 'p1', container: '', section: 'projects', isProject: true, canReorder: true, canFavorite: true }
  const nameSource: DragSource = { key: 'p1', container: '', section: 'projects', isProject: true, canReorder: false, canFavorite: true }

  // Before/after a child project row inside a group.
  assert.deepEqual(
    resolveDropAction(manualSource, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'group:g1', canReorder: true, position: 'before' }
    }),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'before', targetKey: 'p2' }
  )
  assert.deepEqual(
    resolveDropAction(nameSource, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'group:g1', canReorder: false, position: 'after' }
    }),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'after' }
  )

  // Directly below an expanded group row (before its first child).
  assert.deepEqual(
    resolveDropAction(manualSource, {
      zone: 'outside-favorites',
      row: { key: 'group:g1', container: '', canReorder: true, position: 'after', isGroup: true, expanded: true, intoGroup: false }
    }),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'after' }
  )
  assert.deepEqual(
    resolveDropAction(nameSource, {
      zone: 'outside-favorites',
      row: { key: 'group:g1', container: '', canReorder: false, position: 'after', isGroup: true, expanded: true, intoGroup: false }
    }),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'after' }
  )

  // Moving from one group to another by dropping before a child of the target group, deleting the emptied old group.
  const fromG2: DragSource = { key: 'p3', container: 'group:g2', section: 'projects', isProject: true, canReorder: true, canFavorite: true }
  assert.deepEqual(
    resolveDropAction(fromG2, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'group:g1', canReorder: true, position: 'before' }
    }),
    { kind: 'add-to-group', projectKey: 'p3', groupKey: 'group:g1', position: 'before', targetKey: 'p2' }
  )
  assert.deepEqual(
    moveProjectToGroup(
      [
        { id: 'g1', name: 'One', projects: ['p2', 'p4'] },
        { id: 'g2', name: 'Two', projects: ['p3'] }
      ],
      'p3',
      'g1',
      { position: 'before', targetKey: 'p2' }
    ),
    [{ id: 'g1', name: 'One', projects: ['p3', 'p2', 'p4'] }]
  )
  // First position when dropped directly below an expanded group header (no targetKey).
  assert.deepEqual(
    moveProjectToGroup([{ id: 'g1', name: 'One', projects: ['p2', 'p4'] }], 'p1', 'g1', { position: 'after' }),
    [{ id: 'g1', name: 'One', projects: ['p1', 'p2', 'p4'] }]
  )
})

test('dropping a grouped project between ungrouped rows removes it, and reordering within a group works only in Manual', () => {
  const manualGrouped: DragSource = {
    key: 'p2',
    container: 'group:g1',
    section: 'projects',
    isProject: true,
    canReorder: true,
    canFavorite: true
  }
  const nameGrouped: DragSource = {
    key: 'p2',
    container: 'group:g1',
    section: 'projects',
    isProject: true,
    canReorder: false,
    canFavorite: true
  }

  // Drop between ungrouped rows: Manual includes targetKey + position; non-Manual omits targetKey.
  assert.deepEqual(
    resolveDropAction(manualGrouped, {
      zone: 'outside-favorites',
      row: { key: 'p1', container: '', canReorder: true, position: 'after' }
    }),
    { kind: 'remove-from-group', projectKey: 'p2', position: 'after', targetKey: 'p1' }
  )
  assert.deepEqual(
    resolveDropAction(nameGrouped, {
      zone: 'outside-favorites',
      row: { key: 'p1', container: '', canReorder: false, position: 'after' }
    }),
    { kind: 'remove-from-group', projectKey: 'p2', position: 'after' }
  )

  // Reorder within the same group: works in Manual, no-op in non-Manual.
  assert.deepEqual(
    resolveDropAction(manualGrouped, {
      zone: 'outside-favorites',
      row: { key: 'p3', container: 'group:g1', canReorder: true, position: 'after' }
    }),
    { kind: 'reorder-projects', draggedKey: 'p2', targetKey: 'p3', position: 'after' }
  )
  assert.deepEqual(
    resolveDropAction(nameGrouped, {
      zone: 'outside-favorites',
      row: { key: 'p3', container: 'group:g1', canReorder: false, position: 'after' }
    }),
    { kind: 'none' }
  )
  // Directly below its own expanded group header -> no-op.
  assert.deepEqual(
    resolveDropAction(manualGrouped, {
      zone: 'outside-favorites',
      row: { key: 'group:g1', container: '', canReorder: true, position: 'after', isGroup: true, expanded: true, intoGroup: false }
    }),
    { kind: 'none' }
  )
})

test('dropping a project inside a group shown in Favorites adds it to that group', () => {
  const fromProjects: DragSource = { key: 'p1', container: '', section: 'projects', isProject: true, canReorder: true, canFavorite: true }
  assert.deepEqual(
    resolveDropAction(fromProjects, {
      zone: 'favorites',
      row: { key: 'fav:p2', container: 'fav:group:g1', canReorder: false, position: 'before' }
    }),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'before', targetKey: 'p2' }
  )
  assert.deepEqual(
    resolveDropAction(fromProjects, {
      zone: 'favorites',
      row: { key: 'fav:group:g1', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'after', isGroup: true, expanded: true, intoGroup: false }
    }),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'after' }
  )
})

test('dropLineDepth derives insertion line depth from the resolved drop action', () => {
  const rows = [
    { node: group({ key: 'fav:group:g2', userGroup: true }), depth: 0 },
    { node: workspace({ key: 'fav:p4' }), depth: 1 },
    { node: workspace({ key: 'fav:p5' }), depth: 0 },
    { node: group({ key: 'group:g1', userGroup: true }), depth: 0 },
    { node: workspace({ key: 'p1' }), depth: 1 },
    { node: workspace({ key: 'p2' }), depth: 0 },
    { node: workspace({ key: 'p3' }), depth: 0 }
  ]
  const ungroupedManual: DragSource = { key: 'p3', container: '', section: 'projects', isProject: true, canReorder: true, canFavorite: true }
  const groupedManual: DragSource = { key: 'p1', container: 'group:g1', section: 'projects', isProject: true, canReorder: true, canFavorite: true }

  // Directly below an expanded group row (hovered row is at depth 0, drop puts project inside group at depth 1).
  const belowGroupHeader = resolveDropAction(ungroupedManual, {
    zone: 'outside-favorites',
    row: { key: 'group:g1', container: '', canReorder: true, position: 'after', isGroup: true, expanded: true, intoGroup: false }
  })
  assert.equal(belowGroupHeader.kind, 'add-to-group')
  assert.equal(dropLineDepth(belowGroupHeader, rows), 1)

  // Gap between group's last child (p1) and next ungrouped row (p2):
  // Lower half of p1 -> joins group:g1 -> depth 1.
  const lowerHalfOfChild = resolveDropAction(ungroupedManual, {
    zone: 'outside-favorites',
    row: { key: 'p1', container: 'group:g1', canReorder: true, position: 'after' }
  })
  assert.equal(lowerHalfOfChild.kind, 'add-to-group')
  assert.equal(dropLineDepth(lowerHalfOfChild, rows), 1)

  // Upper half of p2 -> stays/moves top-level -> depth 0.
  const upperHalfOfNextForUngrouped = resolveDropAction(ungroupedManual, {
    zone: 'outside-favorites',
    row: { key: 'p2', container: '', canReorder: true, position: 'before' }
  })
  assert.equal(upperHalfOfNextForUngrouped.kind, 'reorder-projects')
  assert.equal(dropLineDepth(upperHalfOfNextForUngrouped, rows), 0)

  const upperHalfOfNextForGrouped = resolveDropAction(groupedManual, {
    zone: 'outside-favorites',
    row: { key: 'p2', container: '', canReorder: true, position: 'before' }
  })
  assert.equal(upperHalfOfNextForGrouped.kind, 'remove-from-group')
  assert.equal(dropLineDepth(upperHalfOfNextForGrouped, rows), 0)

  // Drops into a group shown in Favorites use that group's children depth (1).
  const belowFavGroup = resolveDropAction(ungroupedManual, {
    zone: 'favorites',
    row: { key: 'fav:group:g2', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'after', isGroup: true, expanded: true, intoGroup: false }
  })
  assert.equal(belowFavGroup.kind, 'add-to-group')
  assert.equal(dropLineDepth(belowFavGroup, rows), 1)

  // Non-group drags keep their target row depth; non-line actions return null.
  assert.equal(dropLineDepth({ kind: 'reorder-favorites', draggedKey: 'fav:p5', targetKey: 'fav:p5', position: 'before' }, rows), 0)
  assert.equal(dropLineDepth({ kind: 'add-favorite', key: 'p3', targetKey: 'fav:p5', position: 'after' }, rows), 0)
  assert.equal(dropLineDepth({ kind: 'reorder-projects', draggedKey: 'p1', targetKey: 'p1', position: 'before' }, rows), 1)
  assert.equal(dropLineDepth({ kind: 'add-to-group', projectKey: 'p3', groupKey: 'group:g1' }, rows), null)
  assert.equal(dropLineDepth({ kind: 'create-group', targetKey: 'p2', draggedKey: 'p3' }, rows), null)
  assert.equal(dropLineDepth({ kind: 'none' }, rows), null)
})

test('a drop after an open row lands below what is open under it, and rows inside stand for their owner', () => {
  const row = (node: TreeNode, depth: number, parentKey: string | null) => ({ node, depth, parentKey })
  const rows = [
    row(group({ key: 'group:g1', userGroup: true }), 0, null),
    row(workspace({ key: 'p1' }), 1, 'group:g1'),
    row(workspace({ key: 'w1', linked: true }), 2, 'p1'),
    row(workspace({ key: 'w1-child', linked: true }), 3, 'w1'),
    row(workspace({ key: 'p2' }), 0, null),
    row(workspace({ key: 'w2', linked: true }), 1, 'p2')
  ]
  const owner = (key: string, isGroup = false) => dropOwnerIndex({ isGroup }, key, rows)
  assert.equal(owner('w1-child'), 1)
  assert.equal(owner('p1'), 1)
  assert.equal(owner('w2'), 4)
  assert.equal(owner('w1-child', true), 0)
  assert.equal(owner('gone'), -1)

  assert.equal(lastRowUnder(0, rows), 3)
  assert.equal(lastRowUnder(3, rows), 3)
  assert.equal(lastRowUnder(4, rows), 5)

  const line = (action: DropAction, index: number, draggedKey = 'x') => dropLine(action, 'position' in action && action.position || 'after', index, draggedKey, rows)
  const reorder = { kind: 'reorder-projects', draggedKey: 'x', targetKey: 'p2' } as const
  // Nothing follows p2's worktree, so the line is under it.
  assert.deepEqual(line({ ...reorder, position: 'after' }, 4), { index: 5, side: 'after' })
  // The gap between the group and p2 has one line, from above and from below.
  assert.deepEqual(line({ ...reorder, position: 'before' }, 4), { index: 4, side: 'before' })
  assert.deepEqual(line({ ...reorder, targetKey: 'group:g1', position: 'after' }, 0), { index: 4, side: 'before' })
  const join = { kind: 'add-to-group', projectKey: 'x', groupKey: 'group:g1', position: 'after' } as const
  // A drop to the group's top stays right under the group's row.
  assert.deepEqual(line(join, 0), { index: 1, side: 'before' })
  assert.deepEqual(line(join, 1), { index: 4, side: 'before' })
  // The dragged row is faded, so it does not carry the line.
  assert.deepEqual(line(join, 1, 'p2'), { index: 3, side: 'after' })
  // Another section's row does not carry it either.
  assert.deepEqual(dropLine({ ...reorder, position: 'after' }, 'after', 0, 'x', [row(workspace({ key: 'fav:p1' }), 0, null), row(workspace({ key: 'p2' }), 0, null)]), { index: 0, side: 'after' })
})

test('a drop that leaves the row where it stands is told from a real move', () => {
  const row = (key: string, parentKey: string | null = null) => ({ node: workspace({ key }), parentKey })
  const rows = [
    row('fav:a'), row('fav:b'), row('fav:group:g1'), row('fav:g1-a', 'fav:group:g1'), row('fav:g1-b', 'fav:group:g1'),
    row('p1'), row('w1', 'p1'), row('p2'), row('p3')
  ]
  const project = (draggedKey: string, targetKey: string, position: 'before' | 'after') =>
    dropMovesNothing({ kind: 'reorder-projects', draggedKey, targetKey, position }, draggedKey, rows)
  assert.equal(project('p2', 'p1', 'after'), true)
  assert.equal(project('p2', 'p3', 'before'), true)
  assert.equal(project('p2', 'p1', 'before'), false)
  assert.equal(project('p2', 'p3', 'after'), false)
  assert.equal(project('p3', 'p1', 'after'), false)

  const favorite = (position: 'before' | 'after') =>
    dropMovesNothing({ kind: 'reorder-favorites', draggedKey: 'fav:b', targetKey: 'fav:a', position }, 'fav:b', rows)
  assert.equal(favorite('after'), true)
  assert.equal(favorite('before'), false)

  // Inside a favorited group the target has no `fav:` prefix; without a target the drop is at the group's top.
  const inGroup = (key: string, position: 'before' | 'after', targetKey?: string) =>
    dropMovesNothing({ kind: 'add-to-group', projectKey: key, groupKey: 'group:g1', position, targetKey }, `fav:${key}`, rows)
  assert.equal(inGroup('g1-b', 'after', 'g1-a'), true)
  assert.equal(inGroup('g1-b', 'before', 'g1-a'), false)
  assert.equal(inGroup('g1-a', 'after'), true)
  assert.equal(inGroup('g1-b', 'after'), false)
  // A project from outside the group always moves.
  assert.equal(inGroup('a', 'after', 'g1-a'), false)
  assert.equal(inGroup('a', 'after'), false)
})

test('drops after two different rows are different drops, even when one row carries both lines', () => {
  const after = (targetKey: string): DropAction => ({ kind: 'reorder-projects', draggedKey: 'D', targetKey, position: 'after' })
  assert.equal(sameDrop({ action: after('A'), side: 'before' }, { action: after('X'), side: 'before' }), false)
  assert.equal(sameDrop({ action: after('A'), side: 'before' }, { action: after('A'), side: 'before' }), true)

  // Outside `Manual` the action names no target: after b it is drawn above c, after c under c.
  const intoGroup: DropAction = { kind: 'add-to-group', projectKey: 'd', groupKey: 'group:g', position: 'after' }
  assert.equal(sameDrop({ action: intoGroup, side: 'before' }, { action: intoGroup, side: 'after' }), false)
})

test('dropBand splits a row into top edge, middle band, and bottom edge', () => {
  assert.equal(dropBand(0, 28), 'before')
  assert.equal(dropBand(6.9, 28), 'before')
  assert.equal(dropBand(7, 28), 'middle')
  assert.equal(dropBand(14, 28), 'middle')
  assert.equal(dropBand(21, 28), 'middle')
  assert.equal(dropBand(21.1, 28), 'after')
  assert.equal(dropBand(28, 28), 'after')
})

test('middle band on an ungrouped project in Projects creates a group; edge bands keep reorder/remove-from-group', () => {
  const manualSource: DragSource = { key: 'p1', container: '', section: 'projects', isProject: true, canReorder: true, canFavorite: true }
  const nameSource: DragSource = { key: 'p1', container: '', section: 'projects', isProject: true, canReorder: false, canFavorite: true }

  // Middle band on another ungrouped project -> create-group in Manual and non-Manual sorts.
  assert.deepEqual(
    resolveDropAction(manualSource, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: '', canReorder: true, position: 'before', isProject: true, inMiddleBand: true }
    }),
    { kind: 'create-group', targetKey: 'p2', draggedKey: 'p1' }
  )
  assert.deepEqual(
    resolveDropAction(nameSource, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: '', canReorder: false, position: 'after', isProject: true, inMiddleBand: true }
    }),
    { kind: 'create-group', targetKey: 'p2', draggedKey: 'p1' }
  )

  // Top and bottom edge bands keep reorder (Manual) and no-op (non-Manual).
  assert.deepEqual(
    resolveDropAction(manualSource, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: '', canReorder: true, position: 'before', isProject: true, inMiddleBand: false }
    }),
    { kind: 'reorder-projects', draggedKey: 'p1', targetKey: 'p2', position: 'before' }
  )
  assert.deepEqual(
    resolveDropAction(manualSource, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: '', canReorder: true, position: 'after', isProject: true, inMiddleBand: false }
    }),
    { kind: 'reorder-projects', draggedKey: 'p1', targetKey: 'p2', position: 'after' }
  )
  assert.deepEqual(
    resolveDropAction(nameSource, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: '', canReorder: false, position: 'before', isProject: true, inMiddleBand: false }
    }),
    { kind: 'none' }
  )
  assert.deepEqual(
    resolveDropAction(nameSource, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: '', canReorder: false, position: 'after', isProject: true, inMiddleBand: false }
    }),
    { kind: 'none' }
  )

  // Dropping a project onto itself in the middle band does nothing.
  assert.deepEqual(
    resolveDropAction(manualSource, {
      zone: 'outside-favorites',
      row: { key: 'p1', container: '', canReorder: true, position: 'before', isProject: true, inMiddleBand: true }
    }),
    { kind: 'none' }
  )
})

test('a project inside a group takes drops only before or after it; a favorite makes a group in every mode, Folder mode in Projects never', () => {
  const ungrouped: DragSource = { key: 'p1', container: '', section: 'projects', isProject: true, canReorder: false, canFavorite: true }

  // Target project inside a group: its middle band inserts beside it too, with a line and no highlight.
  assert.deepEqual(
    resolveDropAction(ungrouped, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'group:g1', canReorder: false, position: 'before', isProject: true, inMiddleBand: true }
    }),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'before' }
  )

  // Favorites: the middle band of a project makes a group, its edges reorder.
  const favSource: DragSource = { key: 'fav:p1', container: FAVORITES_SECTION_KEY, section: 'favorites', isProject: true, canReorder: true, canFavorite: true }
  assert.deepEqual(
    resolveDropAction(favSource, {
      zone: 'favorites',
      row: { key: 'fav:p2', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'before', isProject: true, inMiddleBand: true }
    }),
    { kind: 'create-group', targetKey: 'fav:p2', draggedKey: 'fav:p1' }
  )
  const favTarget = { key: 'fav:p2', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'before', isProject: true } as const
  const onFavorite = (source: DragSource, row: object) => resolveDropAction(source, { zone: 'favorites', row: { ...favTarget, inMiddleBand: true, ...row } }).kind
  assert.equal(onFavorite(favSource, { inMiddleBand: false }), 'reorder-favorites')
  assert.equal(onFavorite(favSource, { key: 'fav:p1' }), 'none')
  // From Projects, and out of a favorited group.
  assert.equal(onFavorite(ungrouped, {}), 'create-group')
  assert.equal(onFavorite(ungrouped, { inMiddleBand: false }), 'add-favorite')
  assert.equal(onFavorite({ ...favSource, container: 'fav:group:g1', canReorder: false }, {}), 'create-group')
  // Onto a project inside a favorited group: beside it, no new group.
  assert.equal(onFavorite(favSource, { container: 'fav:group:g1' }), 'add-to-group')
  // A worktree cannot be in a group, on either side.
  assert.equal(onFavorite({ ...favSource, isProject: false }, {}), 'reorder-favorites')
  assert.equal(onFavorite(favSource, { isProject: false }), 'reorder-favorites')

  // Folder mode: container is folder key, not '', so middle band keeps reorder (Manual) or no-op (Name).
  const folderManual: DragSource = { key: 'p1', container: 'folder:/a', section: 'projects', isProject: true, canReorder: true, canFavorite: true }
  assert.deepEqual(
    resolveDropAction(folderManual, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'folder:/a', canReorder: true, position: 'after', isProject: true, inMiddleBand: true }
    }),
    { kind: 'reorder-projects', draggedKey: 'p1', targetKey: 'p2', position: 'after' }
  )
  const folderName: DragSource = { key: 'p1', container: 'folder:/a', section: 'projects', isProject: true, canReorder: false, canFavorite: true }
  assert.deepEqual(
    resolveDropAction(folderName, {
      zone: 'outside-favorites',
      row: { key: 'p2', container: 'folder:/a', canReorder: false, position: 'after', isProject: true, inMiddleBand: true }
    }),
    { kind: 'none' }
  )
})

test('dropHint names what a highlighted row will do; line drops and the rest have no badge', () => {
  assert.equal(dropHint({ kind: 'create-group', targetKey: 'p2', draggedKey: 'p1' }), 'New group')
  assert.equal(dropHint({ kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1' }), 'Add to group')
  assert.equal(dropHint({ kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'before' }), null)
  assert.equal(dropHint({ kind: 'remove-from-group', projectKey: 'p1' }), null)
  assert.equal(dropHint({ kind: 'reorder-projects', draggedKey: 'p1', targetKey: 'p2', position: 'before' }), null)
  assert.equal(dropHint({ kind: 'reorder-favorites', draggedKey: 'fav:p1', targetKey: 'fav:p2', position: 'after' }), null)
  assert.equal(dropHint({ kind: 'add-favorite', key: 'p1' }), null)
  assert.equal(dropHint({ kind: 'remove-favorite', key: 'p1' }), null)
  assert.equal(dropHint({ kind: 'hide-project', key: 'p1' }), null)
  assert.equal(dropHint({ kind: 'unhide-project', key: 'p1' }), null)
  assert.equal(dropHint({ kind: 'none' }), null)
})

test('dropping into a Favorites group keeps the target when Sort by is not Manual', () => {
  const sorted: DragSource = { key: 'p1', container: '', section: 'projects', isProject: true, canReorder: false, canFavorite: true }
  assert.deepEqual(
    resolveDropAction(sorted, {
      zone: 'favorites',
      row: { key: 'fav:p2', container: 'fav:group:g1', canReorder: false, position: 'before' }
    }),
    { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'before', targetKey: 'p2' }
  )
})

test('dropping onto Favorites does nothing when favorites are off, even on a group', () => {
  const noFav: DragSource = { key: 'p1', container: '', section: 'projects', isProject: true, canReorder: true, canFavorite: false }
  assert.deepEqual(
    resolveDropAction(noFav, {
      zone: 'favorites',
      row: { key: 'fav:group:g1', container: FAVORITES_SECTION_KEY, canReorder: true, position: 'before', isGroup: true, intoGroup: true }
    }),
    { kind: 'none' }
  )
})

test('a project inside a Favorites group can be dragged to reorder that group', () => {
  const opts = { manualReorder: false, favoritesEnabled: true }
  assert.deepEqual(classifyDraggable(workspace({ key: 'fav:p1' }), 1, opts), {
    section: 'favorites',
    isProject: true,
    canReorder: false,
    canFavorite: true
  })
  assert.equal(classifyDraggable(workspace({ key: 'fav:w1', linked: true }), 1, opts), null)
  const child: DragSource = { key: 'fav:p1', container: 'fav:group:g1', section: 'favorites', isProject: true, canReorder: false, canFavorite: true }
  const action = resolveDropAction(child, {
    zone: 'favorites',
    row: { key: 'fav:p3', container: 'fav:group:g1', canReorder: false, position: 'after', isProject: true }
  })
  assert.deepEqual(action, { kind: 'add-to-group', projectKey: 'p1', groupKey: 'group:g1', position: 'after', targetKey: 'p3' })
  const groups = [{ id: 'g1', name: 'G', projects: ['p1', 'p2', 'p3'] }]
  assert.deepEqual(moveProjectToGroup(groups, 'p1', 'g1', { position: 'after', targetKey: 'p3' })[0].projects, ['p2', 'p3', 'p1'])
  // Hovering its own row (the line looks like "first in group") must not move it to the end.
  assert.deepEqual(
    resolveDropAction(child, { zone: 'favorites', row: { key: 'fav:p1', container: 'fav:group:g1', canReorder: false, position: 'before', isProject: true } }),
    { kind: 'none' }
  )
  // It is not itself a favorite, so dropping it in Projects does nothing.
  assert.deepEqual(resolveDropAction(child, { zone: 'outside-favorites' }), { kind: 'none' })
})

test('dragContainer keeps a project in a Favorites group in its group, top-level Favorites rows in the section', () => {
  const meta = classifyDraggable(workspace({ key: 'fav:p1' }), 1, { manualReorder: false, favoritesEnabled: true })
  assert.ok(meta)
  assert.equal(dragContainer(meta, 1, 'fav:group:g1'), 'fav:group:g1')
  assert.equal(dragContainer(meta, 0, null), FAVORITES_SECTION_KEY)
})
