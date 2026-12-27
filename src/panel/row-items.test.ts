import { assert, test } from 'orca/testing'
import type { WorkspaceMenuState, WorkspaceNode } from '../types'
import { rowItems, severalItems, type RowItemsPanel } from './row-items'

const ws = (id: string, rest: Partial<WorkspaceNode> = {}): WorkspaceNode => ({ kind: 'workspace', key: id, workspaceId: id, path: `/w/${id}`, local: true, git: true, label: id, linked: false, attention: 'none', children: [], ...rest })
const linked = ws('fix', { linked: true })
const main = ws('app', { key: 'app:main', primary: true, name: 'trunk' })
const folding = ws('app', { children: [main, linked] })
const alone = ws('solo')
const folder = ws('folder:f1', { linked: true, git: undefined })

const PANEL: RowItemsPanel = { nodes: [folding, alone], groups: [], hidden: [], favorites: [], groupBy: 'none', isAwake: () => true }
const BOARD = [{ id: 'todo', label: 'Todo' }, { id: 'done', label: 'Done' }]
const IN_MAIN = { owner: 'main', canOpenNew: true, destinations: [] }
const IN_OWN = { owner: 'win-1', canOpenNew: false, destinations: [{ label: 'Main Window', windowKey: 'main', action: 'release' as const, releaseWindowKey: 'win-1' }] }
const STATE: WorkspaceMenuState = { pinned: false, muted: true, status: { board: BOARD, current: 'todo' }, comment: '', issue: null, pullRequest: null, descendants: [], windows: IN_MAIN, parents: { allowed: [{ workspaceId: 'solo', name: 'solo' }] }, openIn: [{ id: 'zed', label: 'Zed' }] }

const present = (items: object): string[] => Object.entries(items).filter(([, item]) => item).map(([name]) => name)
const itemsOf = (node: WorkspaceNode, state: WorkspaceMenuState = {}, panel: Partial<RowItemsPanel> = {}, parentKey: string | null = null) => rowItems(node, parentKey, state, { ...PANEL, ...panel })

/** The items that name nothing of the menu state, and those that do. */
const PROJECT = ['newWorkspace', 'newGroup', 'favorite', 'hidden']
const OPENS = ['sleep', 'markRead', 'mute', 'edit', 'pin', 'moveToStatus', 'openInNewWindow', 'openIn', 'reveal', 'copyPath', 'copyName', 'parentAndChildren']

test('each kind of row has its items', () => {
  assert.deepEqual(present(itemsOf(alone, STATE)), [...PROJECT, ...OPENS, 'removeProject'])
  assert.deepEqual(present(itemsOf(folding)), [...PROJECT, 'reveal', 'copyPath', 'removeProject'], 'a project that only folds')
  assert.deepEqual(present(itemsOf(main, STATE)), ['newWorkspace', 'favorite', ...OPENS])
  assert.deepEqual(present(itemsOf(linked, STATE)), ['favorite', ...OPENS, 'delete'])
  const { parents, issue, pullRequest, ...ofFolder } = STATE
  assert.deepEqual(present(itemsOf(folder, ofFolder)), ['favorite', ...OPENS.filter((item) => item !== 'parentAndChildren'), 'delete'])
  assert.deepEqual(itemsOf(linked, { muted: false }).mute, { active: false })
})

test('without the menu state a row keeps the items that do not need it', () => {
  assert.deepEqual(present(itemsOf(linked)), ['favorite', 'sleep', 'markRead', 'edit', 'reveal', 'copyPath', 'copyName', 'parentAndChildren', 'delete'])
  assert.deepEqual(present(itemsOf(alone)), [...PROJECT, 'sleep', 'markRead', 'reveal', 'copyPath', 'copyName', 'parentAndChildren', 'removeProject'])
  assert.deepEqual(present(itemsOf(linked).parentAndChildren || {}), ['newChild'])
})

test('a missing part of the menu state removes only its own items', () => {
  const all = present(itemsOf(alone, STATE))
  const without = (part: keyof WorkspaceMenuState): string[] => {
    const left = present(itemsOf(alone, { ...STATE, [part]: undefined }))
    return all.filter((item) => !left.includes(item))
  }
  const parts = ['pinned', 'muted', 'status', 'windows', 'openIn', 'comment', 'descendants', 'parents'] as const
  assert.deepEqual(parts.map(without), [['pin'], ['mute'], ['moveToStatus'], ['openInNewWindow'], ['openIn'], [], [], []])
})

test('a workspace on another host has no item that needs this Mac', () => {
  const far = ws('far', { linked: true, local: undefined })
  const deletion = { goes: [{ workspaceId: 'far', name: 'far' }], stays: [] }
  assert.deepEqual(present(itemsOf(far, { ...STATE, windows: IN_OWN, deletion })), ['favorite', 'markRead', 'mute', 'edit', 'pin', 'moveToStatus', 'copyPath', 'copyName', 'delete'])
  assert.equal(itemsOf(ws('far', { local: undefined })).removeProject, false)
})

test('the plugin\'s own items follow the group, Favorites and Hidden', () => {
  const own = (node: WorkspaceNode, panel: Partial<RowItemsPanel>, parentKey?: string): string[] => present(itemsOf(node, {}, panel, parentKey)).filter((item) => ['newGroup', 'removeFromGroup', 'moveToGroup', 'favorite', 'hidden'].includes(item))
  const groups = [{ id: 'a', name: 'A', projects: ['solo'] }, { id: 'b', name: 'B', projects: ['app'] }]
  assert.deepEqual(own(alone, { groups }), ['removeFromGroup', 'moveToGroup', 'favorite', 'hidden'])
  assert.deepEqual(own(alone, { groups, hidden: ['group:b'] }), ['removeFromGroup', 'favorite', 'hidden'], 'a hidden group is no target')
  assert.deepEqual(own(alone, { groups, groupBy: 'folder' }), ['favorite', 'hidden'])
  assert.deepEqual(own({ ...alone, key: 'fav:solo' }, { groups }, 'fav:group:a'), ['removeFromGroup', 'moveToGroup', 'hidden'], 'in Favorites through its group')
  assert.deepEqual(own({ ...alone, key: 'hidden:solo' }, { groups }), ['hidden'])
  assert.deepEqual([itemsOf(alone).favorite, itemsOf({ ...alone, key: 'fav:solo' }, {}, { favorites: ['solo'] }).favorite], [{ active: false }, { active: true }])
  assert.deepEqual([itemsOf(alone).hidden, itemsOf({ ...alone, key: 'hidden:solo' }).hidden], [{ active: false }, { active: true }])
})

test('Sleep is off with nothing open and tells the descendants apart', () => {
  const awake = (...ids: string[]) => ({ isAwake: (id: string) => ids.includes(id) })
  assert.deepEqual(itemsOf(linked, {}, awake('fix')).sleep, { isOn: true, descendants: undefined })
  assert.deepEqual(itemsOf(linked, { descendants: [] }, awake()).sleep, { isOn: false, descendants: undefined })
  assert.deepEqual(itemsOf(linked, { descendants: ['x', 'y'] }, awake('fix')).sleep, { isOn: true, descendants: { count: 2, isOn: true } })
  assert.deepEqual(itemsOf(linked, { descendants: ['x', 'y'] }, awake('y')).sleep,{ isOn: false, descendants: { count: 2, isOn: true } })
  assert.deepEqual(itemsOf(linked, { descendants: ['x', 'y'] }, awake()).sleep, { isOn: false, descendants: { count: 2, isOn: false } })
})

test('the window, naming error and deletion items follow what Orca answered', () => {
  const added = (state: WorkspaceMenuState): string[] => {
    const plain = present(itemsOf(linked))
    return present(itemsOf(linked, state)).filter((item) => !plain.includes(item))
  }
  assert.deepEqual(added({ windows: IN_OWN }), ['showWindow', 'moveToWindow'])
  assert.deepEqual(added({ renameError: 'No model' }), ['copyRenameError'])
  const deletion = { goes: [{ workspaceId: 'x', name: 'x' }, { workspaceId: 'fix', name: 'fix' }], stays: [] }
  const family = itemsOf(linked, { descendants: ['x'], deletion })
  assert.deepEqual([family.delete, family.deleteWithDescendants], [false, deletion])
})

test('the parent items follow the link Orca has', () => {
  const allowed = [{ workspaceId: 'solo', name: 'solo' }, { workspaceId: 'app', name: 'app' }]
  const family = (parents: WorkspaceMenuState['parents']) => itemsOf(linked, { parents }).parentAndChildren || {}
  assert.deepEqual(present(family({ allowed })), ['newChild', 'chooseParent'])
  assert.deepEqual(present(family({ current: 'solo', allowed })), ['newChild', 'chooseParent', 'openParent', 'removeFromParent'])
  assert.deepEqual(present(family({ current: null, allowed })), ['newChild', 'chooseParent', 'removeFromParent'], 'a link to a parent that is gone')
  const isOn = (parents: WorkspaceMenuState['parents']): unknown => (itemsOf(linked, { parents }).parentAndChildren || undefined)?.chooseParent
  assert.deepEqual([{ allowed }, { allowed: [] }, { current: 'solo', allowed: allowed.slice(0, 1) }].map(isOn), [{ isOn: true }, { isOn: false }, { isOn: false }])
})

const far = ws('far', { local: undefined })
const several = (nodes: WorkspaceNode[], states: Record<string, WorkspaceMenuState>, awake: string[] = []) => severalItems(nodes, states, (id) => awake.includes(id))
const ids = (nodes: readonly WorkspaceNode[] | false | undefined): string[] => (nodes || []).map(({ workspaceId }) => workspaceId)

test('several workspaces: each item takes only those it can act on', () => {
  const items = several([alone, linked, far], { solo: STATE, fix: { ...STATE, parents: { current: null, allowed: [] } }, far: { ...STATE, parents: { current: 'solo', allowed: [] } } }, ['fix', 'far'])
  assert.deepEqual(present(items), ['sleep', 'moveStatuses', 'openInNewWindow', 'removeFromParent', 'deletion'])
  assert.deepEqual([ids(items.sleep), ids(items.openInNewWindow), ids(items.removeFromParent)], [['fix'], ['solo', 'fix'], ['fix']])
  assert.deepEqual((items.deletion || undefined)?.goes, [{ workspaceId: 'fix', name: 'fix' }])
  assert.deepEqual(present(several([alone, linked], {})), ['sleep'], 'without an answer from Orca')
  assert.deepEqual(present(several([far], {})), ['deletion'], 'on another host, a main checkout')
})

test('several workspaces: a status is marked only when all share it', () => {
  const at = (current: string): WorkspaceMenuState => ({ status: { board: BOARD, current } })
  const statuses = (states: Record<string, WorkspaceMenuState>): unknown => several([alone, linked], states).moveStatuses
  assert.deepEqual(statuses({ solo: at('done'), fix: at('done') }), { board: BOARD, current: 'done' })
  assert.deepEqual(statuses({ solo: at('done'), fix: at('todo') }), { board: BOARD, current: undefined })
  assert.deepEqual(statuses({ fix: at('todo') }), { board: BOARD, current: undefined }, 'one is not known')
})

test('several workspaces: the window items follow the windows that hold them', () => {
  const own = { windows: IN_OWN }
  const child = { windows: { ...IN_OWN, canOpenNew: true } }
  const elsewhere = { windows: { ...IN_OWN, owner: 'win-2' } }
  const windows = (solo: WorkspaceMenuState, fix: WorkspaceMenuState) => {
    const { sharedWindow, openInNewWindow } = several([alone, linked], { solo, fix })
    return [sharedWindow, ids(openInNewWindow)]
  }
  assert.deepEqual(windows({ windows: IN_MAIN }, { windows: IN_MAIN }), [undefined, ['solo', 'fix']])
  assert.deepEqual(windows(child, child), ['win-1', ['solo', 'fix']], 'one window holds both')
  assert.deepEqual(windows(own, child), ['win-1', []], 'a new window would only replace theirs')
  assert.deepEqual(windows(own, elsewhere), [undefined, ['solo', 'fix']])
  assert.deepEqual(windows({ windows: { ...IN_MAIN, canOpenNew: false } }, own), [undefined, []], 'only one can have a window, and it has its own')
  assert.deepEqual(windows(own, {}), [undefined, []], 'one is not known')
  assert.equal(several([alone, far], { solo: own, far: own }).sharedWindow, undefined, 'one on another host')
})
