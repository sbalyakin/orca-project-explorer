import { assert, test } from 'orca/testing'
import { demoAgents, demoTabs, demoTexts, demoTree } from './demo'
import { isOpenable, type TreeNode, type WorkspaceNode } from './types'

function collectOpenable(nodes: TreeNode[]): WorkspaceNode[] {
  const out: WorkspaceNode[] = []
  for (const node of nodes) {
    if (isOpenable(node)) out.push(node)
    if (node.children.length > 0) out.push(...collectOpenable(node.children))
  }
  return out
}

test('demoTree and demoTexts cover all openable workspaces with relative timestamps', () => {
  const now = 1_700_000_000_000
  const tree = demoTree(now)
  const texts = demoTexts()
  const openable = collectOpenable(tree.nodes)

  assert.ok(openable.length >= 5)
  for (const ws of openable) {
    assert.ok(texts[ws.workspaceId]?.title, `missing title for ${ws.workspaceId}`)
    assert.ok(texts[ws.workspaceId]?.message, `missing message for ${ws.workspaceId}`)
    assert.ok(typeof ws.activeAt === 'number' && ws.activeAt <= now)
  }
})

test('demo tabs stand under workspaces of the demo tree, and every demo agent has its terminal', () => {
  const ids = new Set(collectOpenable(demoTree().nodes).map((ws) => ws.workspaceId))
  const tabs = demoTabs()
  for (const id of Object.keys(tabs)) assert.ok(ids.has(id), `no workspace ${id}`)
  const panes = Object.values(tabs).flat().map((tab) => tab.paneKey)
  for (const { paneKey } of demoAgents()) assert.ok(panes.includes(paneKey), `no terminal for ${paneKey}`)
})
