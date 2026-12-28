import { assert, test } from 'orca/testing'
import { buildTree, folderPath } from './tree'
import { isProjectFolder, type GroupNode, type TreeNode } from './types'

const HOME = '/Users/me'

test('folders: first folder under home is one root, a project outside home hangs off its parent', () => {
  assert.deepEqual(folderPath('/Users/me/Space/Dev/projects/app', HOME), ['~/Space', 'Dev', 'projects'])
  assert.deepEqual(folderPath('/Users/me/Space/app', HOME), ['~/Space'])
  assert.deepEqual(folderPath('/Users/me/app', HOME), ['~'])
  assert.deepEqual(folderPath('/Volumes/disk/Courses/Drumeo/', HOME), ['/Volumes/disk/Courses'])
  assert.deepEqual(folderPath('/app', HOME), ['/'])
})

const labels = (nodes: readonly TreeNode[]): string[] => nodes.map((node) => node.label)

test('builds the folder tree: folders first, then projects, each sorted', () => {
  const projects = [
    { id: 'p1', name: 'zeta', path: `${HOME}/Space/Dev/zeta` },
    { id: 'p2', name: 'Alpha', path: `${HOME}/Space/Dev/alpha` },
    { id: 'p3', name: 'nested', path: `${HOME}/Space/Dev/projects/nested` },
    { id: 'p4', name: 'drumeo', path: '/Volumes/disk/Courses/Drumeo' },
    { id: 'p5', name: 'secret', path: `${HOME}/Space/Dev/secret`, hidden: true }
  ]
  const workspaces = projects.map((project) => ({
    id: `w-${project.id}`,
    name: project.name,
    projectId: project.id,
    path: project.path,
    branch: 'main'
  }))
  const tree = buildTree(projects, workspaces, HOME)
  assert.deepEqual(labels(tree), ['/Volumes/disk/Courses', '~/Space'])
  const dev = (tree[1].children[0] as GroupNode).children
  assert.deepEqual(labels(dev), ['projects', 'Alpha', 'secret', 'zeta'])
  assert.deepEqual(dev.map((node) => node.kind === 'workspace' && node.hidden), [false, undefined, true, undefined])
})

test('a project with other worktrees folds: the main checkout is its first child, then the linked ones', () => {
  const projects = [{ id: 'p1', name: 'app', path: `${HOME}/Space/app` }]
  const workspaces = [
    { id: 'w2', name: 'feature', projectId: 'p1', path: `${HOME}/orca/app/feature`, branch: 'feature/x' },
    { id: 'w1', name: 'main', projectId: 'p1', path: `${HOME}/Space/app`, branch: 'main' }
  ]
  const [root] = buildTree(projects, workspaces, HOME)
  const [project] = root.children
  assert.equal(project.kind === 'workspace' && project.workspaceId, 'w1')
  assert.equal(project.kind === 'workspace' && project.detail, undefined)
  assert.equal(project.kind === 'workspace' && isProjectFolder(project), true)
  const [primary, linked] = project.children
  assert.equal(primary.kind === 'workspace' && primary.primary, true)
  assert.equal(primary.label, 'app')
  assert.equal(primary.kind === 'workspace' && primary.detail, 'main')
  assert.equal(primary.kind === 'workspace' && primary.workspaceId, 'w1')
  assert.notEqual(primary.key, project.key)
  assert.equal(linked.kind === 'workspace' && linked.linked, true)
  assert.equal(linked.kind === 'workspace' && linked.detail, 'feature/x')
})

test('a row whose label is not the workspace\'s own name carries that name', () => {
  const projects = [{ id: 'p1', name: 'app', path: `${HOME}/Space/app` }]
  const main = { id: 'w1', name: 'main', projectId: 'p1', path: `${HOME}/Space/app`, branch: 'main' }
  const linked = { id: 'w2', name: 'feature', projectId: 'p1', path: `${HOME}/orca/app/feature`, branch: 'feature/x' }
  const names = (nodes: readonly TreeNode[]) => nodes.map((node) => node.kind === 'workspace' && [node.label, node.name])
  assert.deepEqual(names(buildTree(projects, [main], HOME)[0].children), [['app', 'main']])
  const [project] = buildTree(projects, [main, linked], HOME)[0].children
  assert.deepEqual(names(project.children), [['app', 'main'], ['feature', undefined]])
})

test('the primary child stays first whatever the worktrees are called, and takes the status', () => {
  const projects = [{ id: 'p1', name: 'zz', path: `${HOME}/Space/zz` }]
  const workspaces = [
    { id: 'w2', name: 'aaa', projectId: 'p1', path: `${HOME}/orca/zz/aaa`, branch: 'a' },
    { id: 'w1', name: 'zz', projectId: 'p1', path: `${HOME}/Space/zz`, branch: 'main', status: { state: 'working', unread: false } }
  ]
  const [root] = buildTree(projects, workspaces, HOME)
  const [project] = root.children
  assert.deepEqual(labels(project.children), ['zz', 'aaa'])
  assert.equal(project.kind === 'workspace' && project.attention, 'none')
  assert.equal(project.children[0].kind === 'workspace' && project.children[0].attention, 'working')
})

test('a project without other worktrees is one row that opens its workspace', () => {
  const projects = [{ id: 'p1', name: 'app', path: `${HOME}/Space/app` }]
  const workspaces = [{ id: 'w1', name: 'app', projectId: 'p1', path: `${HOME}/Space/app`, branch: 'main' }]
  const [root] = buildTree(projects, workspaces, HOME)
  const [project] = root.children
  assert.equal(project.children.length, 0)
  assert.equal(project.kind === 'workspace' && isProjectFolder(project), false)
  assert.equal(project.kind === 'workspace' && project.detail, 'main')
})

test('a project carries the colour Orca draws and the one it stores', () => {
  const projects = [{ id: 'p1', name: 'app', path: `${HOME}/app` }]
  const workspaces = [{ id: 'w1', name: 'app', projectId: 'p1', path: `${HOME}/app`, branch: 'main' }]
  const [project] = buildTree(projects, workspaces, HOME, new Map([['p1', { color: '#ef4444', badgeColor: '#737373' }]]))[0].children
  assert.deepEqual(project.kind === 'workspace' && [project.color, project.badgeColor], ['#ef4444', '#737373'])
})

test('folder workspaces have no branch, and the tree stays plain JSON', () => {
  const projects = [{ id: 'p1', name: 'notes', path: `${HOME}/Space/notes` }]
  const workspaces = [{ id: 'w1', name: 'notes', projectId: 'p1', path: `${HOME}/Space/notes`, branch: null }]
  const tree = buildTree(projects, workspaces, HOME)
  assert.deepEqual(JSON.parse(JSON.stringify(tree)), tree)
})

test('status becomes the strongest need: permission over working over unread', () => {
  const projects = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, path: `${HOME}/Space/${id}` }))
  const statuses = [
    { state: 'working', unread: true },
    { state: 'permission', unread: true },
    { state: 'working', unread: false },
    { state: 'inactive', unread: false }
  ]
  const workspaces = projects.map((project, index) => ({
    id: `w-${project.id}`,
    name: project.id,
    projectId: project.id,
    path: project.path,
    branch: null,
    status: statuses[index]
  }))
  const [root] = buildTree(projects, workspaces, HOME)
  const attention = root.children.map((node) => (node.kind === 'workspace' ? node.attention : null))
  assert.deepEqual(attention, ['working', 'permission', 'working', 'none'])
})

test('a workspace carries its last activity time; none or zero leaves it out', () => {
  const projects = [{ id: 'p1', name: 'app', path: `${HOME}/app` }]
  const row = { id: 'w1', name: 'app', projectId: 'p1', path: `${HOME}/app`, branch: 'main' }
  const find = (lastActivityAt?: number | null): TreeNode => {
    const [group] = buildTree(projects, [{ ...row, status: { state: 'done', unread: false, lastActivityAt } }], HOME)
    return (group as GroupNode).children[0]
  }
  assert.equal((find(1234) as { activeAt?: number }).activeAt, 1234)
  assert.equal('activeAt' in find(null), false)
  assert.equal('activeAt' in find(0), false)
})

test('a main checkout and a linked worktree are marked as git, a folder workspace and a workspace of a folder project are not', () => {
  const projects = [{ id: 'p1', name: 'app', path: '/app' }, { id: 'p2', name: 'notes', path: '/notes' }]
  const row = (projectId: string, id: string, path: string) => ({ id, name: id, projectId, path, branch: null })
  const rows = [row('p1', 'identity:wt2:local:a', '/app'), row('p1', 'identity:wt2:local:b', '/fix'), row('p1', 'folder:f1', '/app'), row('p2', 'r2::/notes', '/notes'), row('p2', 'r2::/notes::workspace:u1', '/notes')]
  const nodes = buildTree(projects, rows, HOME)[0].children.flatMap(({ children }) => children)
  const marked = nodes.flatMap((node) => (node.kind === 'workspace' && node.git ? [node.workspaceId] : []))
  assert.deepEqual([nodes.length, marked], [5, ['identity:wt2:local:a', 'identity:wt2:local:b']])
})

test('a workspace has its folder, and only one on this Mac is marked local', () => {
  const projects = [{ id: 'p1', name: 'app', path: '/app' }]
  const at = (hostId: string | null) => {
    const node = buildTree(projects, [{ id: 'w1', name: 'app', projectId: 'p1', path: '/app', branch: null, hostId }], HOME)[0].children[0]
    return node.kind === 'workspace' && [node.path, node.local]
  }
  assert.deepEqual(at('local'), ['/app', true])
  assert.deepEqual(at('ssh:mac'), ['/app', undefined])
  assert.deepEqual(at(null), ['/app', undefined])
})

test('a worktree stands under its parent; one with a parent of another project, or in a loop, under its project', () => {
  const projects = [{ id: 'p1', name: 'app', path: `${HOME}/app` }, { id: 'p2', name: 'other', path: `${HOME}/other` }]
  const linked = (id: string) => ({ id, name: id, projectId: 'p1', path: `/ws/${id}`, branch: id })
  const workspaces = [
    ...projects.map(({ id, name, path }) => ({ id: name, name, projectId: id, path, branch: 'main' })),
    ...['child', 'grandchild', 'foreign', 'loop-a', 'loop-b', 'under-loop'].map(linked)
  ]
  const parents = new Map([['child', 'app'], ['grandchild', 'child'], ['foreign', 'other'], ['loop-a', 'loop-b'], ['loop-b', 'loop-a'], ['under-loop', 'loop-a'], ['app', 'child']])
  const outline = (nodes: readonly TreeNode[]): string => nodes.map(({ label, children }) => (children.length > 0 ? `${label}(${outline(children)})` : label)).join(' ')
  const drawn = (links?: Map<string, string>) => outline(buildTree(projects, workspaces, HOME, new Map(), links))
  assert.equal(drawn(), '~(app(app child foreign grandchild loop-a loop-b under-loop) other)')
  // The main checkout stays first whatever its own parent is.
  assert.equal(drawn(parents), '~(app(app(child(grandchild)) foreign loop-a(under-loop) loop-b) other)')
})
