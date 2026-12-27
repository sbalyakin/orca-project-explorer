import { assert, test } from 'orca/testing'
import type { WorkspaceMenuState, WorkspaceNode } from '../types'
import { severalItems } from './row-items'

const ws = (id: string, rest: Partial<WorkspaceNode> = {}): WorkspaceNode => ({ kind: 'workspace', key: id, workspaceId: id, path: `/w/${id}`, local: true, git: true, label: id, linked: false, attention: 'none', children: [], ...rest })
const linked = ws('fix', { linked: true })
const alone = ws('solo')
const far = ws('far', { local: undefined })
const IN_MAIN = { owner: 'main', canOpenNew: true, destinations: [] }
const IN_OWN = { owner: 'win-1', canOpenNew: false, destinations: [{ label: 'Main Window', windowKey: 'main', action: 'release' as const, releaseWindowKey: 'win-1' }] }
const several = (nodes: WorkspaceNode[], states: Record<string, WorkspaceMenuState>) => severalItems(nodes, states, () => false)
const ids = (nodes: readonly WorkspaceNode[] | false | undefined): string[] => (nodes || []).map(({ workspaceId }) => workspaceId)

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
