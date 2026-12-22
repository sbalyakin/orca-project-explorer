import { assert, test } from 'orca/testing'
import type { Attention, TreeNode } from '../types'
import { applyMonitoring, dropGoneFailedPanes, failedPaneKeys, prunePanes, recordChats, recordPane, workspaceIds, type PaneStates } from './monitoring'

function ws(id: string, attention: Attention): TreeNode {
  return { kind: 'workspace', key: `ws:${id}`, workspaceId: id, label: id, linked: false, attention, children: [] }
}
const attentionOf = (nodes: TreeNode[]): Attention[] => nodes.map((node) => (node.kind === 'workspace' ? node.attention : 'none'))

test('a working workspace whose only agent waits on background work is monitoring', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'working', mainAgent: { state: 'done' } })
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], panes)), ['monitoring'])
})

test('one agent that really works keeps the workspace working', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'working', mainAgent: { state: 'done' } })
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p2', state: 'working', mainAgent: { state: 'working' } })
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], panes)), ['working'])
})

test('nested rows share one pass over the panes, and a waiting pane cannot override a working one', () => {
  let reads = 0
  const panes: PaneStates = new Map([
    ['p1', { workspaceId: 'a', monitoring: false }],
    ['p2', { workspaceId: 'a', monitoring: true }]
  ])
  panes.set('p3', {
    workspaceId: 'b',
    get monitoring() {
      reads++
      return true
    }
  })
  const folder: TreeNode = { kind: 'group', key: 'g', label: 'g', children: [ws('a', 'working'), ws('b', 'working')] }
  const [marked] = applyMonitoring([folder], panes)
  assert.deepEqual(attentionOf(marked.children), ['working', 'monitoring'])
  assert.equal(reads, 1)
})

test('a workspace the panel has heard nothing about stays working', () => {
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], new Map())), ['working'])
})

test('a finished pane is forgotten, and other statuses are left alone', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'working', mainAgent: { state: 'done' } })
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'done', mainAgent: { state: 'done' } })
  assert.equal(panes.size, 0)
  recordPane(panes, { workspaceListId: 'b', paneKey: 'p2', state: 'working', mainAgent: { state: 'done' } })
  assert.deepEqual(attentionOf(applyMonitoring([ws('b', 'permission'), ws('c', 'unread')], panes)), ['permission', 'unread'])
})

test('without mainAgent the pane counts as working', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'working' })
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], panes)), ['working'])
})

test('a workspace inside a folder is marked too', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'working', mainAgent: { state: 'done' } })
  const folder: TreeNode = { kind: 'group', key: 'g', label: 'g', children: [ws('a', 'working')] }
  const [marked] = applyMonitoring([folder], panes)
  assert.deepEqual(attentionOf(marked.children), ['monitoring'])
})

test('panes of workspaces that left the tree are dropped, those not yet listed are kept', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'gone', paneKey: 'p1', state: 'working', mainAgent: { state: 'done' } })
  recordPane(panes, { workspaceListId: 'new', paneKey: 'p2', state: 'working', mainAgent: { state: 'done' } })
  const folder: TreeNode = { kind: 'group', key: 'g', label: 'g', children: [ws('a', 'none'), ws('gone', 'none')] }
  prunePanes(panes, workspaceIds([folder]), new Set(['a']))
  assert.deepEqual([...panes.keys()], ['p2'])
})

test('a failed or interrupted last turn marks the workspace failed until the next turn', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'done', mainAgent: { state: 'done', outcome: 'failure' } })
  recordPane(panes, { workspaceListId: 'b', paneKey: 'p2', state: 'done', mainAgent: { state: 'done', outcome: 'interruption' } })
  recordPane(panes, { workspaceListId: 'c', paneKey: 'p3', state: 'done', mainAgent: { state: 'done', outcome: 'cancellation' } })
  const tree = [ws('a', 'unread'), ws('b', 'none'), ws('c', 'unread')]
  assert.deepEqual(attentionOf(applyMonitoring(tree, panes)), ['failed', 'failed', 'unread'])
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'working', mainAgent: { state: 'working' } })
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], panes)), ['working'])
})

test('a permission request outranks a failed turn', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'done', mainAgent: { state: 'done', outcome: 'failure' } })
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'permission')], panes)), ['permission'])
})

test('a failed pane Orca no longer lists loses its mark; a live one keeps it', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'gone', state: 'done', mainAgent: { state: 'done', outcome: 'failure' } })
  recordPane(panes, { workspaceListId: 'b', paneKey: 'live', state: 'done', mainAgent: { state: 'done', outcome: 'failure' } })
  recordPane(panes, { workspaceListId: 'c', paneKey: 'busy', state: 'working', mainAgent: { state: 'done' } })
  const asked = failedPaneKeys(panes)
  assert.deepEqual([...asked], ['gone', 'live'])
  assert.equal(dropGoneFailedPanes(panes, asked, new Set(['live'])), true)
  assert.deepEqual([...panes.keys()], ['live', 'busy'])
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'unread'), ws('b', 'unread')], panes)), ['unread', 'failed'])
  assert.equal(dropGoneFailedPanes(panes, failedPaneKeys(panes), new Set(['live'])), false)
})

test('a pane that failed after the pane list was requested keeps its mark', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'old', state: 'done', mainAgent: { state: 'done', outcome: 'failure' } })
  const asked = failedPaneKeys(panes)
  recordPane(panes, { workspaceListId: 'b', paneKey: 'new', state: 'done', mainAgent: { state: 'done', outcome: 'failure' } })
  dropGoneFailedPanes(panes, asked, new Set())
  assert.deepEqual([...panes.keys()], ['new'])
})

test('a failed pane that started a new turn before the pane list arrived keeps its new state', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'done', mainAgent: { state: 'done', outcome: 'failure' } })
  const asked = failedPaneKeys(panes)
  assert.deepEqual([...asked], ['p1'])
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'working', mainAgent: { state: 'done' } })
  assert.equal(dropGoneFailedPanes(panes, asked, new Set()), false)
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], panes)), ['monitoring'])
})

test('a person-needed state never counts as a failed turn', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'blocked', mainAgent: { state: 'done', outcome: 'failure' } })
  assert.equal(panes.has('p1'), false)
})

const chat = (paneKey: string, rest: object) => ({ kind: 'chat' as const, id: paneKey, worktree: 'r::/x', title: paneKey, paneKey, ...rest })

test('the tab list tells which chats only wait, clears finished ones and leaves a failed mark', () => {
  const panes: PaneStates = new Map([
    ['ended', { workspaceId: 'b', monitoring: true }],
    ['failed', { workspaceId: 'c', monitoring: false, failed: true as const }]
  ])
  recordChats(panes, {
    a: [chat('waits', { state: 'working', monitoring: true })],
    b: [chat('ended', { state: 'done' }), chat('busy', { state: 'working' })],
    c: [chat('failed', { state: 'done' })]
  })
  assert.deepEqual([...panes.keys()].sort(), ['busy', 'failed', 'waits'])
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working'), ws('b', 'working'), ws('c', 'unread')], panes)), ['monitoring', 'working', 'failed'])
})

test('a tab list read before a turn failed does not clear the failed mark; a later turn does', () => {
  const panes: PaneStates = new Map()
  const list = (state: string, activeAt: number) => ({ a: [chat('p1', { state, activeAt })] })
  recordPane(panes, { workspaceListId: 'a', paneKey: 'p1', state: 'done', receivedAt: 100, mainAgent: { state: 'done', outcome: 'failure' } })
  recordChats(panes, list('working', 90))
  recordChats(panes, list('done', 100))
  assert.equal(panes.get('p1')?.failed, true)
  recordChats(panes, list('working', 110))
  assert.deepEqual(panes.get('p1'), { workspaceId: 'a', monitoring: false })
})

test('a chat gone from the tab list no longer keeps its workspace working; a failed chat and a terminal agent stay', () => {
  const panes: PaneStates = new Map()
  const closed = 'structured-agent-session-s1:x'
  const failed = 'structured-agent-session-s2:x'
  recordPane(panes, { workspaceListId: 'a', paneKey: 'terminal', state: 'working', mainAgent: { state: 'done' } })
  recordChats(panes, { a: [chat(closed, { state: 'working' })] })
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], panes)), ['working'])
  recordPane(panes, { workspaceListId: 'a', paneKey: failed, state: 'done', receivedAt: 100, mainAgent: { state: 'done', outcome: 'failure' } })
  recordChats(panes, {})
  assert.deepEqual([...panes.keys()], ['terminal', failed])
})

test('a chat only events told of is forgotten when the tab list lacks it', () => {
  const panes: PaneStates = new Map()
  recordPane(panes, { workspaceListId: 'a', paneKey: 'terminal', state: 'working', mainAgent: { state: 'done' } })
  recordPane(panes, { workspaceListId: 'a', paneKey: 'structured-agent-session-s1:x', state: 'working', mainAgent: { state: 'working' } })
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], panes)), ['working'])
  recordChats(panes, { a: [] })
  assert.deepEqual(attentionOf(applyMonitoring([ws('a', 'working')], panes)), ['monitoring'])
})
