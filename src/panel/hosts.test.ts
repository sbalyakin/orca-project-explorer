import { assert, test } from 'orca/testing'
import type { GroupNode, TreeNode, WorkspaceNode } from '../types'
import { dropLineDepth, resolveDropAction } from './drag-drop'
import { groupTree } from './grouping'
import { splitSections } from './hidden'
import { groupDropContainer, hostIcon, hostSectionIcon, hostsIn, isTopContainer, splitByHost, topLevelKeys } from './hosts'
import { sectionCount, visibleRows } from './rows'

function ws(key: string, host?: string): WorkspaceNode {
  return { kind: 'workspace', key, workspaceId: key, label: key, linked: false, attention: 'none', children: [], ...(host ? { host } : {}) }
}

function folder(key: string, children: TreeNode[], extra: Partial<GroupNode> = {}): GroupNode {
  return { kind: 'group', key, label: key, children, ...extra }
}

// Names sort the other way from ids, so a sort by id fails the tests.
const names = { local: 'Mac', 'ssh:a': 'zeta', 'ssh:b': 'alpha' }

test('a tree on one host has no host sections', () => {
  const nodes = [folder('g/~', [ws('p1'), ws('p2')])]
  assert.deepEqual(splitByHost(nodes, { names, hidden: [] }), nodes)
  const remote = [ws('r1', 'ssh:a')]
  assert.deepEqual(splitByHost(remote, { names, hidden: [] }), remote)
})

test('host headers and switches share icons; nested status sections have none', () => {
  const nodes = [ws('here'), ws('ssh', 'ssh:a'), ws('paired', 'runtime:win')]
  const sections = splitByHost(groupTree(nodes, 'status'), { names, hidden: [] })
  assert.deepEqual(sections.map((section) => hostSectionIcon(section.key)), ['monitor', 'server', 'server'])
  assert.deepEqual(['local', 'ssh:a', 'runtime:win'].map(hostIcon), ['monitor', 'server', 'server'])
  assert.deepEqual(sections.map((section) => hostSectionIcon(section.children[0].key)), [null, null, null])
})

test('each host gets its own tree, this machine first, then by name; remote folder keys carry the host', () => {
  const nodes = [folder('g/~', [ws('p1'), ws('r1', 'ssh:b')]), ws('r2', 'ssh:a')]
  const split = splitByHost(nodes, { names, hidden: [] })
  assert.deepEqual(split.map((node) => [node.key, node.label]), [['host:local', 'Mac'], ['host:ssh:b', 'alpha'], ['host:ssh:a', 'zeta']])
  assert.deepEqual(split[0].children, [folder('g/~', [ws('p1')])])
  assert.deepEqual(split[1].children, [folder('host:ssh:b/g/~', [ws('r1', 'ssh:b')], { label: 'g/~' })])
  assert.deepEqual(split[2].children, [ws('r2', 'ssh:a')])
  assert.ok(split.every((node) => node.kind === 'group' && node.section))
})

test('a turned-off host leaves Projects; a user group goes whole to the host of most of its projects', () => {
  const group = folder('group:g1', [ws('p1'), ws('r1', 'ssh:a'), ws('r2', 'ssh:a')], { userGroup: true })
  const nodes = [group, ws('p2')]
  const split = splitByHost(nodes, { names, hidden: [] })
  assert.deepEqual(split.map((node) => [node.key, node.children.map((child) => child.key)]), [['host:local', ['p2']], ['host:ssh:a', ['group:g1']]])
  assert.deepEqual(splitByHost(nodes, { names, hidden: ['local'] }).map((node) => node.key), ['host:ssh:a'])
  assert.deepEqual(splitByHost(nodes, { names, hidden: ['local', 'ssh:a'] }), [])
  assert.deepEqual(hostsIn(nodes, names), ['local', 'ssh:a'])
})

test('Favorites stay one list across hosts and a turned-off host keeps its favorites', () => {
  const raw = [ws('p1'), ws('r1', 'ssh:a'), ws('r2', 'ssh:a')]
  const { favSection, mainNodes } = splitSections(raw, raw, ['r1', 'p1'], [], [], { names, hidden: ['ssh:a'] })
  assert.deepEqual(favSection?.children.map((node) => node.key), ['fav:r1', 'fav:p1'])
  // p1 is a favorite, so this machine has nothing left in Projects; r2's host is turned off.
  assert.deepEqual(mainNodes, [])
  assert.deepEqual(splitSections(raw, raw, ['r1'], [], [], { names, hidden: [] }).mainNodes.map((node) => node.key), ['host:local', 'host:ssh:a'])
  // Sections and the filter follow the whole tree, even when Projects is left with one host.
  assert.deepEqual(splitSections(raw, raw, ['p1'], [], [], { names, hidden: [] }).mainNodes.map((node) => node.key), ['host:ssh:a'])
})

test('rows under a host section count as top level for drag-and-drop', () => {
  assert.ok(isTopContainer(''))
  assert.ok(isTopContainer('host:ssh:a'))
  assert.ok(!isTopContainer('group:g1'))
  assert.ok(!isTopContainer('host:ssh:a/g/~'))
  assert.ok(!isTopContainer('host:ssh:a/status:none'))
  const split = splitByHost([folder('group:g1', [ws('p1')], { userGroup: true }), ws('p2'), ws('r1', 'ssh:a')], { names, hidden: [] })
  const rows = visibleRows(split, new Set(), '')
  const p2 = rows.find((row) => row.node.key === 'p2')
  assert.equal(p2?.parentKey, 'host:local')
  const fromGroup = resolveDropAction(
    { key: 'p1', container: 'group:g1', section: 'projects', isProject: true, canReorder: false, canFavorite: true },
    { zone: 'outside-favorites', row: { key: 'p2', container: 'host:local', canReorder: false, position: 'before', isProject: true } }
  )
  assert.equal(fromGroup.kind, 'remove-from-group')
  assert.equal(dropLineDepth(fromGroup, rows), 1)
  const create = resolveDropAction(
    { key: 'r1', container: 'host:ssh:a', section: 'projects', isProject: true, canReorder: false, canFavorite: true },
    { zone: 'outside-favorites', row: { key: 'p2', container: 'host:local', canReorder: false, position: 'before', isProject: true, inMiddleBand: true } }
  )
  assert.equal(create.kind, 'create-group')
})

test('in Folder and Status modes a remote project dropped on another offers no new group', () => {
  const nodes = [folder('g/~', [ws('p1'), ws('r1', 'ssh:a'), ws('r2', 'ssh:a')])]
  for (const mode of ['folder', 'status'] as const) {
    const rows = visibleRows(splitByHost(groupTree(nodes, mode), { names, hidden: [] }), new Set(), '')
    const container = (key: string): string => rows.find((row) => row.node.key === key)?.parentKey ?? ''
    assert.ok(container('r1').startsWith('host:ssh:a/'), mode)
    const action = resolveDropAction(
      { key: 'r1', container: container('r1'), section: 'projects', isProject: true, canReorder: false, canFavorite: true },
      { zone: 'outside-favorites', row: { key: 'r2', container: container('r2'), canReorder: false, position: 'before', isProject: true, inMiddleBand: true } }
    )
    assert.equal(action.kind, 'none', mode)
  }
})

test('a project leaves its group only within its own host section', () => {
  const source = { key: 'p1', container: 'group:g1', groupContainer: 'host:local', section: 'projects', isProject: true, canReorder: false, canFavorite: true } as const
  const toOtherHost = resolveDropAction(source, { zone: 'outside-favorites', row: { key: 'r1', container: 'host:ssh:a', canReorder: false, position: 'before', isProject: true } })
  assert.equal(toOtherHost.kind, 'none')
  const toOwnHost = resolveDropAction(source, { zone: 'outside-favorites', row: { key: 'p2', container: 'host:local', canReorder: false, position: 'before', isProject: true } })
  assert.equal(toOwnHost.kind, 'remove-from-group')
})

test('top-level keys of a split list are the rows inside the host sections', () => {
  const nodes = [ws('p1'), folder('group:g1', [ws('p2')], { userGroup: true }), ws('p3'), ws('r1', 'ssh:a')]
  assert.deepEqual(topLevelKeys(splitByHost(nodes, { names, hidden: [] })), ['p1', 'group:g1', 'p3', 'r1'])
  assert.deepEqual(topLevelKeys(nodes), ['p1', 'group:g1', 'p3', 'r1'])
})

test('a mixed group takes the host most of its projects are on, whatever their order', () => {
  const host = (children: TreeNode[]): string | undefined =>
    splitByHost([folder('group:g1', children, { userGroup: true }), ws('p9'), ws('r9', 'ssh:b')], { names, hidden: [] })
      .find((section) => section.children.some((child) => child.key === 'group:g1'))?.key
  assert.equal(host([ws('r1', 'ssh:a'), ws('p1'), ws('p2')]), 'host:local')
  assert.equal(host([ws('p1'), ws('r1', 'ssh:a'), ws('r2', 'ssh:a')]), 'host:ssh:a')
  // A tie goes to this machine, then to the smaller id.
  assert.equal(host([ws('r1', 'ssh:a'), ws('p1')]), 'host:local')
  assert.equal(host([ws('r1', 'ssh:b'), ws('r2', 'ssh:a')]), 'host:ssh:a')
})

test('a project leaving a mixed group lands in its own host section', () => {
  assert.equal(groupDropContainer('host:ssh:a', undefined), 'host:local')
  assert.equal(groupDropContainer('host:local', 'ssh:a'), 'host:ssh:a')
  assert.equal(groupDropContainer('', 'ssh:a'), '')
  assert.equal(groupDropContainer('host:ssh:a/status:none', undefined), 'host:ssh:a/status:none')
})

test('host headers omit counts while status sections keep theirs on every host', () => {
  const nodes = [ws('p1'), ws('p2'), ws('r1', 'ssh:a')]
  const sections = splitByHost(groupTree(nodes, 'status'), { names, hidden: [] })
  assert.deepEqual(sections.map(sectionCount), [null, null])
  assert.deepEqual(sections.map((section) => sectionCount(section.children[0])), [2, 1])
})
