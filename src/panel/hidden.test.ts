import { assert, test } from 'orca/testing'
import type { GroupNode, WorkspaceNode } from '../types'
import { groupTree } from './grouping'
import { unhideWithGroups } from './groups'
import {
  HIDDEN_SECTION_KEY,
  addHidden,
  buildHiddenSection,
  canonicalHiddenKey,
  excludeHidden,
  hiddenHeaderAttention,
  hasRowActions,
  hideProject,
  isHiddenCopy,
  parseCollapsed,
  parseHidden,
  resolveReveal,
  splitSections
} from './hidden'
import { filterNodes } from './rows'
import { NO_TABS, shownTabs } from './tab-rows'

function ws(key: string, label: string, extra: Partial<WorkspaceNode> = {}): WorkspaceNode {
  return { kind: 'workspace', key, workspaceId: key, label, linked: false, attention: 'none', children: [], ...extra }
}

function folder(key: string, label: string, children: (GroupNode | WorkspaceNode)[]): GroupNode {
  return { kind: 'group', key, label, children }
}

test('a terminal Orca has not started still has a menu, and so does a tab of an unknown kind', () => {
  const tab = (kind: 'terminal' | 'other') => ({ kind, id: kind, worktree: 'r::/x', title: kind })
  const nodes = shownTabs(ws('w', 'app'), { ...NO_TABS, byWorkspace: { w: [tab('terminal'), tab('other')] } })
  assert.deepEqual(nodes.map(hasRowActions), [true, true])
})

test('parseHidden validates stored keys as unique non-empty canonical strings', () => {
  assert.deepEqual(parseHidden(null), [])
  assert.deepEqual(parseHidden('p1'), [])
  assert.deepEqual(parseHidden(['p1', '', 42, 'hidden:p1', 'fav:p2', 'p2', 'hidden:']), ['p1', 'p2'])
})

test('addHidden and unhideWithGroups are idempotent and strip prefixes', () => {
  assert.deepEqual(addHidden(['p1'], 'p2'), ['p1', 'p2'])
  assert.deepEqual(addHidden(['p1'], 'hidden:p1'), ['p1'])
  assert.deepEqual(addHidden(['p1'], 'fav:p2'), ['p1', 'p2'])
  assert.deepEqual(unhideWithGroups(['p1', 'p2'], [], 'hidden:p1').hidden, ['p2'])
  assert.deepEqual(unhideWithGroups(['p1'], [], 'p3').hidden, ['p1'])
  assert.equal(isHiddenCopy('hidden:p1'), true)
  assert.equal(isHiddenCopy('p1'), false)
  assert.equal(canonicalHiddenKey('hidden:p1'), 'p1')
})

test('parseCollapsed defaults to collapsing Hidden when no stored state exists', () => {
  assert.deepEqual([...parseCollapsed(undefined)], [HIDDEN_SECTION_KEY])
  assert.deepEqual([...parseCollapsed(null)], [HIDDEN_SECTION_KEY])
  assert.deepEqual([...parseCollapsed([])], [])
  assert.deepEqual([...parseCollapsed(['dir:a', 123, HIDDEN_SECTION_KEY])], ['dir:a', HIDDEN_SECTION_KEY])
})

test('hideProject hides a project, removes it and its worktrees from favorites, and rejects non-projects', () => {
  const wt = ws('wt1', 'fix', { linked: true })
  const p1 = ws('p1', 'alpha', { children: [ws('p1:main', 'alpha', { primary: true }), wt] })
  const p2 = ws('p2', 'beta')
  const tree = [folder('f', 'work', [p1, p2])]

  const hid = hideProject([], ['p1', 'wt1', 'p2'], tree, 'p1')
  assert.deepEqual(hid.hidden, ['p1'])
  assert.deepEqual(hid.favorites, ['p2'])

  const rejected = hideProject([], ['wt1'], tree, 'wt1')
  assert.deepEqual(rejected.hidden, [])
  assert.deepEqual(rejected.favorites, ['wt1'])
})

test('buildHiddenSection returns null when empty and flat name-sorted projects when populated', () => {
  const pZ = ws('pz', 'Zebra')
  const pA = ws('pa', 'alpha')
  const pM = ws('pm', 'Middle')
  const tree = [folder('f1', 'work', [pZ]), folder('f2', 'other', [pM, pA])]

  assert.equal(buildHiddenSection(tree, []), null)
  assert.equal(buildHiddenSection(tree, ['missing']), null)

  const section = buildHiddenSection(tree, ['pz', 'pm', 'pa'])
  assert.ok(section)
  if (!section) return
  assert.equal(section.key, HIDDEN_SECTION_KEY)
  assert.equal(section.label, 'Hidden')
  assert.equal(section.section, true)
  assert.deepEqual(
    section.children.map((node) => node.label),
    ['alpha', 'Middle', 'Zebra']
  )
  assert.deepEqual(
    section.children.map((node) => node.key),
    ['hidden:pa', 'hidden:pm', 'hidden:pz']
  )
})

test('splitSections places hidden projects only in Hidden, not in Projects or Favorites, regardless of grouping', () => {
  const wt = ws('wt1', 'feat', { linked: true })
  const p1 = ws('p1', 'alpha', { attention: 'working', children: [ws('p1:main', 'alpha', { primary: true }), wt] })
  const p2 = ws('p2', 'beta', { attention: 'unread' })
  const raw = [folder('f1', 'work', [p1]), folder('f2', 'other', [p2])]
  const statusGrouped = groupTree(raw, 'status', 'name', 'asc')

  const { favSection, mainNodes, hiddenSection } = splitSections(raw, statusGrouped, ['p1', 'wt1'], ['p1'])
  assert.equal(favSection, null)
  assert.ok(hiddenSection)
  assert.deepEqual(
    hiddenSection?.children.map((node) => node.key),
    ['hidden:p1']
  )
  // Hidden project is not grouped by status and does not appear in mainNodes.
  assert.equal(mainNodes.length, 1)
  assert.equal(mainNodes[0].kind, 'group')
  assert.deepEqual(
    mainNodes[0].children.map((node) => node.key),
    ['p2']
  )
})

test('excludeHidden removes hidden projects and drops empty folders', () => {
  const tree = [folder('f1', 'work', [ws('p1', 'alpha')]), folder('f2', 'other', [ws('p2', 'beta')])]
  const remaining = excludeHidden(tree, new Set(['p1']))
  assert.deepEqual(
    remaining.map((node) => node.key),
    ['f2']
  )
})

test('filterNodes filters Hidden rows the same way as Favorites', () => {
  const tree = [folder('f', 'work', [ws('p1', 'alpha', { detail: 'main' }), ws('p2', 'beta', { detail: 'dev' })])]
  const section = buildHiddenSection(tree, ['p1', 'p2'])
  assert.ok(section)
  if (!section) return
  const matched = filterNodes(section.children, 'alp')
  assert.deepEqual(
    matched.map((node) => node.key),
    ['hidden:p1']
  )
})

test('hiddenHeaderAttention returns strongest attention when collapsed and none when expanded or empty', () => {
  const tree = [
    ws('p1', 'a', { attention: 'monitoring' }),
    ws('p2', 'b', { attention: 'working' }),
    ws('p3', 'c', { attention: 'unread' }),
    ws('p4', 'd', { attention: 'permission' }),
    ws('p5', 'e', { attention: 'none' })
  ]
  const perm = buildHiddenSection(tree, ['p1', 'p2', 'p3', 'p4'])
  const unread = buildHiddenSection(tree, ['p1', 'p2', 'p3'])
  const working = buildHiddenSection(tree, ['p1', 'p2'])
  const monitoring = buildHiddenSection(tree, ['p1', 'p5'])
  const none = buildHiddenSection(tree, ['p5'])

  assert.equal(hiddenHeaderAttention(perm, true), 'permission')
  assert.equal(hiddenHeaderAttention(unread, true), 'unread')
  assert.equal(hiddenHeaderAttention(working, true), 'working')
  assert.equal(hiddenHeaderAttention(monitoring, true), 'monitoring')
  assert.equal(hiddenHeaderAttention(none, true), 'none')
  assert.equal(hiddenHeaderAttention(perm, false), 'none')
  assert.equal(hiddenHeaderAttention(null, true), 'none')
})

test('resolveReveal does not expand Hidden or select a workspace belonging to a hidden project', () => {
  const wt = ws('wt1', 'feat', { linked: true })
  const p1 = ws('p1', 'alpha', { children: [ws('p1:main', 'alpha', { primary: true }), wt] })
  const p2 = ws('p2', 'beta')
  const raw = [folder('f', 'work', [p1, p2])]
  const collapsed = new Set([HIDDEN_SECTION_KEY, 'f'])

  const hiddenResult = resolveReveal(raw, raw, [], ['p1'], collapsed, 'p2', 'wt1')
  assert.equal(hiddenResult.found, false)
  assert.equal(hiddenResult.selectedKey, 'p2')
  assert.equal(hiddenResult.pendingReveal, null)
  assert.equal(hiddenResult.collapsed.has(HIDDEN_SECTION_KEY), true)

  const visibleResult = resolveReveal(raw, raw, [], ['p1'], collapsed, null, 'p2')
  assert.equal(visibleResult.found, true)
  assert.equal(visibleResult.selectedKey, 'p2')
  assert.equal(visibleResult.collapsed.has('f'), false)
  assert.equal(visibleResult.collapsed.has(HIDDEN_SECTION_KEY), true)
})
