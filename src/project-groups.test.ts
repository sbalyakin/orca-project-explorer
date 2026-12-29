import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { OrcaLink } from './orca-link'
import { activateWith } from './worker'

type Raw = Record<string, unknown>

const group = (id: string, rest: Raw = {}): Raw => ({ id, name: id.toUpperCase(), parentPath: null, parentGroupId: null, color: null, ...rest })
const repo = (id: string, projectGroupId: string | null = null): Raw => ({ id, projectGroupId })
const move = (id: string, groupId: string | null) => ['projectGroup.moveProject', { repo: `id:${id}`, groupId }]
const remove = (groupId: string) => ['projectGroup.delete', { groupId }]

/** The worker over an Orca with these groups and projects. Projects `a`, `b` and `c` have a workspace each, `w-a` and so on; any other is absent from the tree. */
async function mounted(groups: Raw[], repos: Raw[], folders: Raw[] = []) {
  const orca = { groups, repos, folders }
  /** The changes asked of Orca, in order; the host's `project.setHidden` too. */
  const changes: unknown[] = []
  /** What Orca answers instead, by method: an error to throw, or a promise to wait for first. */
  const instead: Record<string, unknown> = {}
  const link: OrcaLink = {
    cli: async () => '{}',
    runtime: async (method, params) => {
      const other = instead[method]
      if (other instanceof Error) {
        if (!method.endsWith('.list')) changes.push([method, params])
        throw other
      }
      if (method === 'projectGroup.list') return 'projectGroup.list' in instead ? other : { groups: orca.groups }
      if (method === 'repo.list') return { repos: orca.repos }
      if (method === 'folderWorkspace.list') return { folderWorkspaces: orca.folders }
      if (method.endsWith('.list')) return {}
      changes.push([method, params])
      await other
      const { groupId, updates } = params as { groupId: string; updates: Raw }
      if (method === 'projectGroup.create') {
        const made = group('made', { name: params.name })
        orca.groups = [...orca.groups, made]
        return { group: made }
      }
      if (method === 'projectGroup.update') return { group: orca.groups.some(({ id }) => id === groupId) ? { ...updates } : null }
      if (method === 'projectGroup.moveProject') orca.repos = orca.repos.map((item) => (`id:${item.id}` === params.repo ? { ...item, projectGroupId: groupId } : item))
      if (method === 'projectGroup.delete') {
        const gone = new Set<unknown>([groupId])
        for (const above of gone) for (const { id, parentGroupId } of orca.groups) if (parentGroupId === above) gone.add(id)
        orca.groups = orca.groups.filter(({ id }) => !gone.has(id))
        orca.repos = orca.repos.map((item) => (gone.has(item.projectGroupId) ? { ...item, projectGroupId: null } : item))
      }
      return {}
    }
  }
  const ids = ['a', 'b', 'c']
  const host = mockHost({
    capabilities: ['workspace:read', 'workspace:write', 'storage:own'],
    results: {
      // `kept` has no workspace either, and is hidden in Orca.
      'project.list': { projects: [...ids, 'kept'].map((id) => ({ id, name: id, kind: 'git', hostId: 'local', path: `/p/${id}`, ...(id === 'kept' ? { hidden: true } : {}) })), truncated: false },
      'workspace.list': { workspaces: ids.map((id) => ({ id: `w-${id}`, kind: 'worktree', name: 'main', project: id, projectId: id, path: `/p/${id}`, branch: 'main', hostId: 'local' })), truncated: false },
      'project.setHidden': (input: { projectId: string; hidden: boolean }) => {
        changes.push(['project.setHidden', input])
        const error = instead[`${input.hidden ? 'hide' : 'show'} ${input.projectId}`]
        if (error) throw error
        return { hostId: 'local', hidden: input.hidden }
      }
    }
  })
  const worker = await mountWorker({ default: (api) => activateWith(api, link, async () => 0) }, { host })
  return { worker, orca, changes, instead }
}

test('the tree has the groups of Orca and the group of each project, and reading it changes nothing', async () => {
  const { worker, changes } = await mounted(
    [
      group('red', { color: '#EF4444' }),
      group('own', { color: '#123456', parentGroupId: 'red' }),
      group('short', { color: '#fff' }),
      group('word', { color: 'red' }),
      group('number', { color: 42 }),
      group('none'),
      group('low', { parentGroupId: 'own' }),
      // The parents close a loop.
      group('loop-a', { parentGroupId: 'loop-b' }),
      group('loop-b', { parentGroupId: 'loop-a' }),
      group('lost', { parentGroupId: 'gone' }),
      { id: 7, name: 'No id' },
      { id: 'nameless' },
      group('none', { name: 'Again' })
    ],
    [repo('a', 'own'), repo('b'), repo('gone', 'red'), { id: 'c' }]
  )
  for (const name of ['tree.load', 'tree.status'] as const) {
    const { nodes, groups } = await worker.request(name)
    assert.deepEqual(groups, [
      { id: 'red', name: 'RED', color: '#ef4444', inside: ['own', 'low'] },
      { id: 'own', name: 'OWN', color: '#123456', inside: ['low'] },
      { id: 'short', name: 'SHORT', color: '#ffffff' },
      { id: 'word', name: 'WORD' },
      { id: 'number', name: 'NUMBER' },
      { id: 'none', name: 'Again' },
      { id: 'low', name: 'LOW' },
      { id: 'loop-a', name: 'LOOP-A', inside: ['loop-b'] },
      { id: 'loop-b', name: 'LOOP-B', inside: ['loop-a'] },
      { id: 'lost', name: 'LOST' }
    ])
    const placed: unknown[] = []
    const walk = (list: typeof nodes): void => {
      for (const node of list) {
        if (node.kind === 'workspace') placed.push([node.workspaceId, node.groupId])
        walk(node.children)
      }
    }
    walk(nodes)
    assert.deepEqual(placed, [['w-a', 'own'], ['w-b', undefined], ['w-c', undefined]])
  }
  assert.deepEqual(changes, [])
  await worker.deactivate()
})

test('groups that cannot be read leave the projects and the last groups known, and a run of failures is logged once', async () => {
  const { worker, instead } = await mounted([group('g')], [repo('a', 'g')])
  const { warn } = console
  const logged: string[] = []
  console.warn = (text: string) => {
    if (text.includes('project groups')) logged.push(text)
  }
  try {
    const read = async () => {
      const { nodes, groups } = await worker.request('tree.status')
      return [JSON.stringify(nodes).includes('"w-a"'), JSON.stringify(nodes).includes('"groupId":"g"'), groups?.map(({ id }) => id)]
    }
    instead['projectGroup.list'] = new Error('no answer')
    assert.deepEqual([await read(), await read()], [[true, false, undefined], [true, false, undefined]])
    assert.equal(logged.length, 1)
    assert.ok(logged[0]!.includes('no answer'))
    delete instead['projectGroup.list']
    assert.deepEqual(await read(), [true, true, ['g']])
    instead['repo.list'] = new Error('no projects')
    assert.deepEqual([await read(), logged.length], [[true, true, ['g']], 2])
    delete instead['repo.list']
    await read()
    instead['projectGroup.list'] = { groups: 'none' }
    assert.deepEqual([await read(), logged.length], [[true, true, ['g']], 3])
  } finally {
    console.warn = warn
  }
  await worker.deactivate()
})

test('the groups known before a change are not shown after it, though the next read fails', async () => {
  const { worker, instead } = await mounted([group('old'), group('next')], [repo('a', 'old')])
  const shown = async () => (await worker.request('tree.load')).groups?.map(({ id }) => id)
  const both = ['old', 'next']
  const setGroup = () => worker.request('project.setGroup', { workspaceId: 'w-a', groupId: 'next' })

  assert.deepEqual(await shown(), both)
  instead['projectGroup.delete'] = new Error('busy')
  await setGroup()
  instead['repo.list'] = new Error('no answer')
  assert.equal(await shown(), undefined, 'after a change')

  delete instead['repo.list']
  assert.deepEqual(await shown(), both)
  instead['projectGroup.moveProject'] = new Error('no')
  await assert.rejects(setGroup, /no/)
  instead['repo.list'] = new Error('no answer')
  assert.equal(await shown(), undefined, 'after a refused change')

  // A read that began before the change ends after it.
  delete instead['repo.list']
  let asked = () => {}
  let answer = (_: unknown) => {}
  const reading = new Promise<void>((done) => (asked = done))
  const held = new Promise((done) => (answer = done))
  Object.defineProperty(instead, 'projectGroup.list', { configurable: true, enumerable: true, get: () => (asked(), held) })
  const early = shown()
  await reading
  await worker.request('group.update', { groupId: 'old', name: 'Crew' })
  answer({ groups: both.map((id) => group(id)) })
  assert.deepEqual(await early, both)
  delete instead['projectGroup.list']
  instead['repo.list'] = new Error('no answer')
  assert.equal(await shown(), undefined, 'after a read begun before the change')
  await worker.deactivate()
})

test('a group that the last project leaves is deleted, unless something of it is left', async () => {
  const left: [string, Raw[], Raw[], Raw[], boolean][] = [
    ['nothing', [group('g')], [], [], true],
    ['a project absent from the tree', [group('g')], [repo('gone', 'g')], [], false],
    ['a folder workspace', [group('g')], [], [{ id: 'f', projectGroupId: 'g' }], false],
    ['a group in it', [group('g'), group('in', { parentGroupId: 'g' })], [], [], false],
    ['a folder of its own', [group('g', { parentPath: '/p' })], [], [], false]
  ]
  for (const [what, groups, repos, folders, deleted] of left) {
    const { worker, changes } = await mounted([...groups, group('other')], [repo('a', 'g'), ...repos], folders)
    assert.deepEqual(await worker.request('project.setGroup', { workspaceId: 'w-a', groupId: null }), { ok: true }, what)
    assert.deepEqual(changes, [move('a', null), ...(deleted ? [remove('g')] : [])], what)
    await worker.deactivate()
  }
})

test('a project moves between groups; one that had no group or stays in it leaves nothing to delete', async () => {
  const { worker, changes } = await mounted([group('g'), group('to')], [repo('a', 'g'), repo('b')])
  await worker.request('project.setGroup', { workspaceId: 'w-a', groupId: 'to' })
  assert.deepEqual(changes.splice(0), [move('a', 'to'), remove('g')])
  await worker.request('project.setGroup', { workspaceId: 'w-a', groupId: 'to' })
  await worker.request('project.setGroup', { workspaceId: 'w-b', groupId: null })
  assert.deepEqual(changes.splice(0), [move('a', 'to'), move('b', null)])
  // Orca would take it out of its group instead.
  await assert.rejects(() => worker.request('project.setGroup', { workspaceId: 'w-a', groupId: 'g' }), /no longer has this group/)
  assert.deepEqual(changes, [])
  await worker.deactivate()
})

test('a move is done though the emptied group could not be deleted, which is told', async () => {
  const { worker, instead } = await mounted([group('g')], [repo('a', 'g')])
  instead['projectGroup.delete'] = new Error('busy')
  const { ok, warning } = await worker.request('project.setGroup', { workspaceId: 'w-a', groupId: null })
  assert.deepEqual([ok, warning], [true, 'The empty group stays in Orca. Could not change the group: busy'])
  await worker.deactivate()
})

test('a new group is created, coloured only with a colour, and filled in order', async () => {
  const { worker, changes } = await mounted([group('g')], [repo('a', 'g'), repo('b')])
  assert.deepEqual(await worker.request('group.create', { name: ' New ', color: '#ef4444', workspaceIds: ['w-b', 'w-a'] }), { groupId: 'made' })
  assert.deepEqual(changes, [
    ['projectGroup.create', { name: 'New' }],
    ['projectGroup.update', { groupId: 'made', updates: { color: '#ef4444' } }],
    move('b', 'made'),
    move('a', 'made'),
    remove('g')
  ])
  await worker.deactivate()
  const plain = await mounted([], [repo('a')])
  await plain.worker.request('group.create', { name: 'New', color: null, workspaceIds: ['w-a'] })
  assert.deepEqual(plain.changes, [['projectGroup.create', { name: 'New' }], move('a', 'made')])
  await plain.worker.deactivate()
})

test('a group that could not be filled is deleted again, one with a project stays', async () => {
  const failed = await mounted([], [repo('a')])
  failed.instead['projectGroup.moveProject'] = new Error('no')
  await assert.rejects(() => failed.worker.request('group.create', { name: 'New', color: null, workspaceIds: ['w-a'] }), /Could not change the group: no/)
  assert.deepEqual(failed.changes.at(-1), remove('made'))
  await failed.worker.deactivate()

  const half = await mounted([], [repo('a'), repo('b')])
  // The second move fails: the first one's answer waits until then.
  let answer = () => {}
  half.instead['projectGroup.moveProject'] = new Promise<void>((done) => (answer = done))
  const created = half.worker.request('group.create', { name: 'New', color: null, workspaceIds: ['w-a', 'w-b'] })
  while (half.changes.length < 2) await new Promise((done) => setTimeout(done, 0))
  half.instead['projectGroup.moveProject'] = new Error('no')
  answer()
  await assert.rejects(() => created, /no/)
  assert.deepEqual(half.changes, [['projectGroup.create', { name: 'New' }], move('a', 'made'), move('b', 'made')])
  await half.worker.deactivate()
})

test('a new group that could be neither filled nor deleted again is told of, one with a project is not called empty', async () => {
  const empty = await mounted([], [repo('a')])
  empty.instead['projectGroup.moveProject'] = new Error('no')
  empty.instead['projectGroup.delete'] = new Error('busy')
  await assert.rejects(
    () => empty.worker.request('group.create', { name: 'New', color: null, workspaceIds: ['w-a'] }),
    /^Error: Could not change the group: no \(The empty group stays in Orca\. Could not change the group: busy\)$/
  )
  await empty.worker.deactivate()

  const half = await mounted([], [repo('a'), repo('b')])
  half.instead['folderWorkspace.list'] = new Error('busy')
  let answer = () => {}
  half.instead['projectGroup.moveProject'] = new Promise<void>((done) => (answer = done))
  const created = half.worker.request('group.create', { name: 'New', color: null, workspaceIds: ['w-a', 'w-b'] })
  while (half.changes.length < 2) await new Promise((done) => setTimeout(done, 0))
  half.instead['projectGroup.moveProject'] = new Error('no')
  answer()
  await assert.rejects(() => created, /^Error: Could not change the group: no$/)
  assert.deepEqual(half.changes.slice(1), [move('a', 'made'), move('b', 'made')])
  await half.worker.deactivate()
})

test('a new group filled only in part tells of the group that its first project emptied and that could not be deleted', async () => {
  const { worker, changes, instead } = await mounted([group('g')], [repo('a', 'g'), repo('b')])
  instead['projectGroup.delete'] = new Error('busy')
  let answer = () => {}
  instead['projectGroup.moveProject'] = new Promise<void>((done) => (answer = done))
  const created = worker.request('group.create', { name: 'New', color: null, workspaceIds: ['w-a', 'w-b'] })
  while (changes.length < 2) await new Promise((done) => setTimeout(done, 0))
  instead['projectGroup.moveProject'] = new Error('no')
  answer()
  await assert.rejects(() => created, /^Error: Could not change the group: no \(The empty group stays in Orca\. Could not change the group: busy\)$/)
  assert.deepEqual(changes.slice(1), [move('a', 'made'), remove('g'), move('b', 'made')])
  await worker.deactivate()
})

test('a group is renamed and coloured with only what is given; one Orca no longer has is refused', async () => {
  const { worker, changes } = await mounted([group('g')], [])
  await worker.request('group.update', { groupId: 'g', name: ' Crew ' })
  await worker.request('group.update', { groupId: 'g', color: '#ef4444' })
  await worker.request('group.update', { groupId: 'g', color: null })
  assert.deepEqual(changes.splice(0), [{ name: 'Crew' }, { color: '#ef4444' }, { color: null }].map((updates) => ['projectGroup.update', { groupId: 'g', updates }]))
  await assert.rejects(() => worker.request('group.update', { groupId: 'gone', name: 'Crew' }), /no longer has this group/)
  await worker.deactivate()
})

test('broken input is refused before Orca is asked', async () => {
  const { worker, changes } = await mounted([group('g')], [repo('a', 'g')])
  await assert.rejects(() => worker.request('group.update', { groupId: 'g' }), /nothing to change/)
  await assert.rejects(() => worker.request('group.update', { groupId: 'g', name: '  ' }), /name is required/)
  await assert.rejects(() => worker.request('group.update', { groupId: 'g', color: '#123456' }), /not a group color/)
  await assert.rejects(() => worker.request('group.create', { name: ' ', color: null, workspaceIds: ['w-a'] }), /name is required/)
  await assert.rejects(() => worker.request('group.create', { name: 'New', color: 'red', workspaceIds: ['w-a'] }), /not a group color/)
  await assert.rejects(() => worker.request('group.create', { name: 'New', color: null, workspaceIds: [] }), /needs a project/)
  await assert.rejects(() => worker.request('project.setGroup', { workspaceId: 'w-a', groupId: '' }), /groupId is required/)
  await assert.rejects(() => worker.request('group.ungroup', { groupId: '', inside: [], hidden: false }), /groupId is required/)
  assert.deepEqual(changes, [])
  await worker.deactivate()
})

test('ungrouping is one deletion of the group, which takes its projects out', async () => {
  // The parents close a loop, which must not hang the search for the groups below.
  const groups = [group('g', { parentGroupId: 'in' }), group('in', { parentGroupId: 'g' }), group('other')]
  const repos = [repo('a', 'g'), repo('gone', 'g'), repo('b', 'in'), repo('c', 'other')]
  const { worker, orca, changes } = await mounted(groups, repos, [{ id: 'f', projectGroupId: 'other' }])
  await worker.request('group.ungroup', { groupId: 'g', inside: ['in'], hidden: false })
  assert.deepEqual([changes, orca.repos], [[remove('g')], [repo('a'), repo('gone'), repo('b'), repo('c', 'other')]])
  await worker.deactivate()
})

const setHidden = (projectId: string, hidden: boolean) => ['project.setHidden', { projectId, hidden }]

test('ungrouping a hidden group first hides its own projects, also one that Orca lists with a workspace', async () => {
  const groups = [group('g'), group('in', { parentGroupId: 'g' })]
  const repos = [repo('b', 'g'), repo('gone', 'g'), repo('gone-in', 'in'), repo('elsewhere')]
  for (const hidden of [true, false]) {
    const { worker, changes } = await mounted(groups, repos)
    await worker.request('group.ungroup', { groupId: 'g', inside: ['in'], hidden })
    assert.deepEqual(changes, [...(hidden ? ['b', 'gone'] : []).map((id) => setHidden(id, true)), remove('g')], `hidden: ${hidden}`)
    await worker.deactivate()
  }
})

test('a refused ungrouping changes nothing: the projects it hid are shown again, one hidden before stays hidden', async () => {
  const groups = [group('g')]
  const repos = [repo('a', 'g'), repo('gone', 'g'), repo('kept', 'g')]
  const hides = [setHidden('a', true), setHidden('gone', true)]
  const shows = [setHidden('a', false), setHidden('gone', false)]
  const { worker, orca, changes, instead } = await mounted(groups, repos)
  const ungroup = () => worker.request('group.ungroup', { groupId: 'g', inside: [], hidden: true })
  instead['projectGroup.delete'] = new Error('busy')
  await assert.rejects(ungroup, /^Error: Could not change the group: busy$/)
  assert.deepEqual([changes.splice(0), orca.repos], [[...hides, remove('g'), ...shows], repos])
  // Hiding one is refused: the group is not touched, and the other one is shown again.
  instead['hide gone'] = new Error('no')
  await assert.rejects(ungroup, /no$/)
  assert.deepEqual([changes.splice(0), orca.repos], [[...hides, ...shows], repos])
  delete instead['hide gone']
  instead['show gone'] = new Error('no')
  await assert.rejects(ungroup, /busy \(some projects may stay hidden in Orca\)/)
  await worker.deactivate()
})

test('an ungrouping that failed but was done is a success; without a list to tell, it is a failure', async () => {
  const { worker, orca, changes, instead } = await mounted([group('g'), group('other')], [repo('gone', 'g')])
  const ungroup = () => worker.request('group.ungroup', { groupId: 'g', inside: [], hidden: true })
  const late = Object.assign(new Error('timed out'), { code: 'runtime_timeout' })
  /** Orca answers the deletion with an error, after `then`. */
  const answerLate = (then: () => void) => {
    let fail = () => {}
    instead['projectGroup.delete'] = new Promise((_, reject) => (fail = () => reject(late)))
    return async () => {
      while (changes.length < 2) await new Promise((done) => setTimeout(done, 0))
      then()
      fail()
    }
  }
  const unknown = answerLate(() => (instead['projectGroup.list'] = new Error('no answer')))
  await Promise.all([assert.rejects(ungroup, /may still have changed the group/), unknown()])
  assert.deepEqual(changes.splice(0), [setHidden('gone', true), remove('g'), setHidden('gone', false)])
  delete instead['projectGroup.list']
  const done = answerLate(() => (orca.groups = orca.groups.filter(({ id }) => id !== 'g')))
  assert.deepEqual((await Promise.all([ungroup(), done()]))[0], { ok: true })
  assert.deepEqual(changes, [setHidden('gone', true), remove('g')])
  await worker.deactivate()
})

test('a group with folder workspaces, of a project or not, is not ungrouped', async () => {
  for (const folder of [{ projectGroupId: 'g' }, { projectGroupId: 'in' }, { projectGroupId: 'g', projectId: 'a' }, { projectGroupId: 'in', projectId: 'a' }]) {
    const { worker, changes } = await mounted([group('g'), group('in', { parentGroupId: 'g' })], [repo('a', 'g')], [{ id: 'f', ...folder }])
    await assert.rejects(() => worker.request('group.ungroup', { groupId: 'g', inside: ['in'], hidden: true }), /has folder workspaces/)
    assert.deepEqual(changes, [], JSON.stringify(folder))
    await worker.deactivate()
  }
})

test('a group that got a group in it which the person was not asked about is not ungrouped', async () => {
  const { worker, changes } = await mounted([group('g'), group('in', { parentGroupId: 'g' }), group('low', { parentGroupId: 'in' })], [repo('a', 'g')])
  for (const inside of [[], ['in']]) {
    await assert.rejects(() => worker.request('group.ungroup', { groupId: 'g', inside, hidden: true }), /now has other groups in it/)
    assert.deepEqual(changes, [], `asked about: ${inside}`)
  }
  await worker.deactivate()
})

test('a change that ran out of time says that it may have happened, and is not repeated', async () => {
  const { worker, changes, instead } = await mounted([group('g')], [repo('a', 'g')])
  instead['projectGroup.update'] = Object.assign(new Error('timed out'), { code: 'runtime_timeout' })
  await assert.rejects(() => worker.request('group.update', { groupId: 'g', name: 'Crew' }), /may still have changed the group/)
  assert.equal(changes.length, 1)
  await worker.deactivate()
})

test('the groups are changed one at a time, so a project cannot enter a group that is being deleted', async () => {
  const { worker, changes, instead } = await mounted([group('g')], [repo('a', 'g'), repo('b')])
  let deleted = () => {}
  instead['projectGroup.delete'] = new Promise<void>((done) => (deleted = done))
  const leaves = worker.request('project.setGroup', { workspaceId: 'w-a', groupId: null })
  while (changes.length < 2) await new Promise((done) => setTimeout(done, 0))
  const enters = worker.request('project.setGroup', { workspaceId: 'w-b', groupId: 'g' })
  const refused = assert.rejects(() => enters, /no longer has this group/)
  await new Promise((done) => setTimeout(done, 20))
  assert.deepEqual(changes, [move('a', null), remove('g')])
  deleted()
  await leaves
  await refused
  // A refused change does not stop the next one.
  await worker.request('project.setGroup', { workspaceId: 'w-b', groupId: null })
  assert.deepEqual(changes.slice(2), [move('b', null)])
  await worker.deactivate()
})
