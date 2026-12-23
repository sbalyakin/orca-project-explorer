import { assert, test } from 'orca/testing'
import type { TreeNode } from '../types'
import { detailFor, parseDisplay, parseTexts, recordTitle, settingsWritable, type WorkspaceTexts } from './display'

test('settings may be saved only after they were read', () => {
  assert.equal(settingsWritable('loading'), false)
  assert.equal(settingsWritable({ failed: 'too many panel requests' }), false)
  assert.equal(settingsWritable('ready'), true)
})

const node: TreeNode = { kind: 'workspace', key: 'ws:a', workspaceId: 'a', label: 'a', linked: false, attention: 'none', detail: 'main', children: [] }

test('the saved choice is read, and anything else gives the branch', () => {
  assert.equal(parseDisplay({ detail: 'title' }).detail, 'title')
  assert.equal(parseDisplay({ detail: 'none' }).detail, 'none')
  assert.equal(parseDisplay({ detail: 'other' }).detail, 'branch')
  assert.equal(parseDisplay(null).detail, 'branch')
  assert.equal(parseDisplay('title').detail, 'branch')
})

test('the folder mark is read, and anything else gives arrows', () => {
  assert.equal(parseDisplay({ folders: 'icons' }).folders, 'icons')
  assert.equal(parseDisplay({ folders: 'both' }).folders, 'both')
  assert.equal(parseDisplay({ folders: 'none' }).folders, 'none')
  assert.equal(parseDisplay({ folders: 'x' }).folders, 'arrows')
  assert.equal(parseDisplay({ detail: 'title' }).folders, 'arrows')
  assert.equal(parseDisplay(null).folders, 'arrows')
})

test('sort and sortDir are read, with direction defaulting per sort mode', () => {
  assert.deepEqual({ sort: parseDisplay(null).sort, sortDir: parseDisplay(null).sortDir }, { sort: 'name', sortDir: 'asc' })
  assert.deepEqual({ sort: parseDisplay({ sort: 'recent' }).sort, sortDir: parseDisplay({ sort: 'recent' }).sortDir }, { sort: 'recent', sortDir: 'desc' })
  assert.deepEqual({ sort: parseDisplay({ sort: 'status' }).sort, sortDir: parseDisplay({ sort: 'status' }).sortDir }, { sort: 'status', sortDir: 'desc' })
  assert.deepEqual({ sort: parseDisplay({ sort: 'name', sortDir: 'desc' }).sort, sortDir: parseDisplay({ sort: 'name', sortDir: 'desc' }).sortDir }, { sort: 'name', sortDir: 'desc' })
  assert.deepEqual({ sort: parseDisplay({ sort: 'recent', sortDir: 'asc' }).sort, sortDir: parseDisplay({ sort: 'recent', sortDir: 'asc' }).sortDir }, { sort: 'recent', sortDir: 'asc' })
  assert.deepEqual({ sort: parseDisplay({ sort: 'manual' }).sort, sortDir: parseDisplay({ sort: 'manual' }).sortDir }, { sort: 'manual', sortDir: 'asc' })
  assert.deepEqual({ sort: parseDisplay({ sort: 'bad', sortDir: 'bad' }).sort, sortDir: parseDisplay({ sort: 'bad', sortDir: 'bad' }).sortDir }, { sort: 'name', sortDir: 'asc' })
})

test('each mode shows its own text', () => {
  const titles = new Map([['a', { title: 'Fix tests', message: 'All green.' }]])
  assert.equal(detailFor(node, 'none', titles), undefined)
  assert.equal(detailFor(node, 'branch', titles), 'main')
  assert.equal(detailFor(node, 'title', titles), 'Fix tests')
  assert.equal(detailFor(node, 'message', titles), 'All green.')
  assert.equal(detailFor(node, 'title', new Map()), undefined)
})

test('a folder shows nothing', () => {
  const folder: TreeNode = { kind: 'group', key: 'g', label: 'g', children: [] }
  assert.equal(detailFor(folder, 'branch', new Map()), undefined)
})

test('the latest title wins and an empty one is ignored', () => {
  const titles: WorkspaceTexts = new Map()
  recordTitle(titles, { workspaceListId: 'a', title: 'one' })
  recordTitle(titles, { workspaceListId: 'a', title: ' two ' })
  recordTitle(titles, { workspaceListId: 'a', title: '  ' })
  recordTitle(titles, { workspaceListId: 'b', title: 'x' })
  recordTitle(titles, { title: 'no workspace' })
  assert.deepEqual([...titles], [['a', { title: 'two' }], ['b', { title: 'x' }]])
})

test('status events report only real title changes and keep the last message', () => {
  const titles: WorkspaceTexts = new Map([['a', { title: 'One', message: 'Done' }]])
  assert.equal(recordTitle(titles, { workspaceListId: 'a', title: ' One ' }), false)
  assert.equal(recordTitle(titles, { workspaceListId: 'a' }), false)
  assert.equal(recordTitle(titles, { title: 'Two' }), false)
  assert.equal(recordTitle(titles, { workspaceListId: 'a', title: 'Two' }), true)
  assert.deepEqual(titles.get('a'), { title: 'Two', message: 'Done' })
})

test('saved texts keep only well-formed entries', () => {
  const stored = { a: { title: 'T', message: 'M' }, b: { title: 5 }, c: null, d: { message: 'only' } }
  assert.deepEqual(parseTexts(stored), [['a', { title: 'T', message: 'M' }], ['d', { message: 'only' }]])
  assert.deepEqual(parseTexts([1]), [])
  assert.deepEqual(parseTexts('x'), [])
})

test('a project that only folds shows no text, the primary child shows it', () => {
  const primary: TreeNode = { ...node, key: 'ws:a:primary', linked: true, primary: true }
  const project: TreeNode = { ...node, children: [primary] }
  const titles = new Map([['a', { title: 'Fix tests' }]])
  assert.equal(detailFor(project, 'branch', titles), undefined)
  assert.equal(detailFor(project, 'title', titles), undefined)
  assert.equal(detailFor(primary, 'title', titles), 'Fix tests')
  assert.equal(detailFor(primary, 'branch', titles), 'main')
})

test('parseDisplay reads the tree guides and defaults to none', () => {
  assert.equal(parseDisplay({ guides: 'visible' }).guides, 'visible')
  assert.equal(parseDisplay({ guides: 'subtle' }).guides, 'subtle')
  assert.equal(parseDisplay({ guides: 'x' }).guides, 'none')
  assert.equal(parseDisplay(null).guides, 'none')
})

test('parseDisplay reads the grouping and defaults to folder', () => {
  assert.equal(parseDisplay({ group: 'none' }).group, 'none')
  assert.equal(parseDisplay({ group: 'status' }).group, 'status')
  assert.equal(parseDisplay({ group: 'x' }).group, 'none')
  assert.equal(parseDisplay(null).group, 'none')
})

test('parseDisplay reads the density and defaults to comfort', () => {
  assert.equal(parseDisplay({ density: 'compact' }).density, 'compact')
  assert.equal(parseDisplay({ density: 'spacious' }).density, 'spacious')
  assert.equal(parseDisplay({ density: 'x' }).density, 'comfort')
  assert.equal(parseDisplay(null).density, 'comfort')
})

test('parseDisplay reads the activity animation setting and defaults to show', () => {
  assert.equal(parseDisplay({ wave: 'hide' }).wave, 'hide')
  assert.equal(parseDisplay({ wave: 'x' }).wave, 'show')
  assert.equal(parseDisplay({ time: 'hide' }).wave, 'show')
})

test('parseDisplay reads the time setting and defaults to show', () => {
  assert.equal(parseDisplay({ time: 'hide' }).time, 'hide')
  assert.equal(parseDisplay({ time: 'x' }).time, 'show')
  assert.equal(parseDisplay(null).time, 'show')
})

test('parseDisplay reads the tabs setting; settings saved before it read as on', () => {
  assert.equal(parseDisplay({ tabs: 'hide' }).tabs, 'hide')
  assert.equal(parseDisplay({ tabs: 'x' }).tabs, 'show')
  assert.equal(parseDisplay({ detail: 'title', time: 'show' }).tabs, 'show')
  assert.equal(parseDisplay(null).tabs, 'show')
})

test('parseDisplay reads what the tab rows show, all on by default', () => {
  for (const key of ['tabIcons', 'terminalTabs', 'browserTabs', 'fileTabs'] as const) {
    assert.equal(parseDisplay({ [key]: 'hide' })[key], 'hide')
    assert.equal(parseDisplay({ tabs: 'show' })[key], 'show')
  }
})

test('parseTexts keeps messageAt and chats, including chat-only entries, and drops zero or invalid values', () => {
  assert.deepEqual(
    parseTexts({
      a: { title: 'Hi', message: 'Body', messageAt: 1000, chats: 2 },
      b: { chats: 1 },
      c: { chats: 0, messageAt: 0 },
      d: { chats: '2', messageAt: -5 }
    }),
    [
      ['a', { title: 'Hi', message: 'Body', messageAt: 1000, chats: 2 }],
      ['b', { chats: 1 }]
    ]
  )
})
