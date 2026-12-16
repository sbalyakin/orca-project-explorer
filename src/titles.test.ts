import { assert, test } from 'orca/testing'
import { latestByPath, parseCliAgents, parseCliPaneKeys, titleOf } from './titles'

test('the newest agent with a title gives it', () => {
  assert.equal(titleOf([{ title: null }, { title: '  Fix tests ' }, { title: 'old' }]), 'Fix tests')
})

test('an open task names an agent that has no title', () => {
  assert.equal(titleOf([{ title: '', task: { title: 'Review PR' } }]), 'Review PR')
})

test('no agents or no titles give nothing', () => {
  assert.equal(titleOf([]), undefined)
  assert.equal(titleOf([{ title: null, task: null }, { title: ' ', task: { title: '' } }]), undefined)
})

const cli = JSON.stringify({
  result: {
    agents: [
      { worktreeId: 'r1::/a/b', title: 'old', updatedAt: 1 },
      { worktreeId: 'r1::/a/b', title: ' new ', lastAssistantMessage: '**Hi**\n\nthere `x`', updatedAt: 5 },
      { worktreeId: 'r2::/c', title: null, lastAssistantMessage: '', updatedAt: 9 },
      { worktreeId: 'r4::/e/', lastAssistantMessage: 'only reply', updatedAt: 3 },
      { worktreeId: 'no-separator', title: 'x', updatedAt: 9 },
      { worktreeId: 'r3::/d', title: 'chat', updatedAt: 2 }
    ]
  }
})

test('CLI agents are tied to a folder by the path in their worktree id, the newest title wins', () => {
  assert.deepEqual([...latestByPath(parseCliAgents(cli))], [
    ['/a/b', { title: 'new', message: 'Hi there x', messageAt: 5 }],
    ['/e', { message: 'only reply', messageAt: 3 }],
    ['/d', { title: 'chat' }]
  ])
})

test('unreadable CLI output gives no agents', () => {
  assert.deepEqual(parseCliAgents('not json'), [])
  assert.deepEqual(parseCliAgents('{}'), [])
})

test('title and reply come from the newest agent that has each, even when they are two agents', () => {
  const agents = [
    { path: '/a', title: 'old chat', message: 'An old reply', updatedAt: 1 },
    { path: '/a', title: 'new terminal', updatedAt: 9 }
  ]
  assert.deepEqual([...latestByPath(agents)], [['/a', { title: 'new terminal', message: 'An old reply', messageAt: 1 }]])
})

test('native chats are counted per workspace even without a title or reply', () => {
  const raw = JSON.stringify({
    result: {
      agents: [
        { worktreeId: 'r1::/a', kind: 'chat', title: '', lastAssistantMessage: '', updatedAt: 1 },
        { worktreeId: 'r1::/a', kind: 'chat', title: 'Hi', updatedAt: 2 },
        { worktreeId: 'r1::/a', kind: 'terminal', title: 'Term', updatedAt: 3 }
      ]
    }
  })
  assert.deepEqual([...latestByPath(parseCliAgents(raw))], [['/a', { title: 'Term', chats: 2 }]])
})

test('pane keys come from every listed agent; unreadable output gives null, not an empty list', () => {
  const cli = JSON.stringify({ result: { agents: [{ paneKey: 'p1' }, { paneKey: 'p2', title: 'x' }, { title: 'no pane' }] } })
  assert.deepEqual(parseCliPaneKeys(cli), ['p1', 'p2'])
  assert.equal(parseCliPaneKeys('not json'), null)
  assert.equal(parseCliPaneKeys('{}'), null)
})
