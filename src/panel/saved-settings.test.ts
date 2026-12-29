// Reading the saved settings: anything broken or from an older version must neither crash the panel nor lose what is still good.
import { assert, test } from 'orca/testing'
import { DEFAULT_DISPLAY, parseDisplay, parseTexts, settingsWritable } from './display'
import { parseFavorites } from './favorites'
import { parseGroups } from './groups'
import { HIDDEN_SECTION_KEY, parseCollapsed, parseHidden } from './hidden'
import { parseManualOrder } from './manual-order'

test('settings may be saved only after they were read', () => {
  assert.equal(settingsWritable('loading'), false)
  assert.equal(settingsWritable({ failed: 'too many panel requests' }), false)
  assert.equal(settingsWritable('ready'), true)
})

test('Display options: a known choice is read, anything else gives the default', () => {
  const chosen = {
    group: 'status', sort: 'recent', sortDir: 'asc', detail: 'title', folders: 'both', guides: 'subtle', density: 'compact', projectColor: 'block', time: 'hide', wave: 'hide', cacheTimer: 'hide',
    tabs: 'hide', tabIcons: 'hide', terminalTabs: 'hide', browserTabs: 'hide', fileTabs: 'hide'
  } as const
  assert.deepEqual(parseDisplay(chosen), chosen)
  const broken = Object.fromEntries(Object.keys(chosen).map((name) => [name, 'x']))
  for (const stored of [null, 'title', {}, broken]) assert.deepEqual(parseDisplay(stored), DEFAULT_DISPLAY)
  const direction = (sort: string) => parseDisplay({ sort }).sortDir
  assert.deepEqual(['name', 'recent', 'status', 'manual'].map(direction), ['asc', 'desc', 'desc', 'asc'])
})

test('saved texts keep only well-formed entries', () => {
  const stored = { a: { title: 'T', message: 'M' }, b: { title: 5 }, c: null, d: { message: 'only' } }
  assert.deepEqual(parseTexts(stored), [['a', { title: 'T', message: 'M' }], ['d', { message: 'only' }]])
  assert.deepEqual(parseTexts([1]), [])
  assert.deepEqual(parseTexts('x'), [])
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

test('parseFavorites filters invalid entries and deduplicates canonical keys', () => {
  assert.deepEqual(parseFavorites(null), [])
  assert.deepEqual(parseFavorites(['a', '', 42, 'fav:a', 'b']), ['a', 'b'])
})

test('parseHidden validates stored keys as unique non-empty canonical strings', () => {
  assert.deepEqual(parseHidden(null), [])
  assert.deepEqual(parseHidden('p1'), [])
  assert.deepEqual(parseHidden(['p1', '', 42, 'hidden:p1', 'fav:p2', 'p2', 'hidden:']), ['p1', 'p2'])
})

test('parseCollapsed defaults to collapsing Hidden when no stored state exists', () => {
  assert.deepEqual([...parseCollapsed(undefined)], [HIDDEN_SECTION_KEY])
  assert.deepEqual([...parseCollapsed(null)], [HIDDEN_SECTION_KEY])
  assert.deepEqual([...parseCollapsed([])], [])
  assert.deepEqual([...parseCollapsed(['dir:a', 123, HIDDEN_SECTION_KEY])], ['dir:a', HIDDEN_SECTION_KEY])
})

test('parseManualOrder keeps unique non-empty strings and defaults to empty', () => {
  assert.deepEqual(parseManualOrder(null), { folder: [], flat: [] })
  assert.deepEqual(parseManualOrder(['a']), { folder: [], flat: [] })
  assert.deepEqual(parseManualOrder({ folder: ['a', '', 'b', 'a', 42], flat: ['c'] }), { folder: ['a', 'b'], flat: ['c'] })
})

test('parseGroups drops invalid entries and keeps a project key only in the first group that lists it', () => {
  const parsed = parseGroups([
    null,
    'bad',
    { id: '', name: 'No id', projects: ['p1'] },
    { id: 'g-empty-name', name: '   ', projects: ['p1'] },
    { id: 'g-empty-projects', name: 'Empty', projects: [] },
    { id: 'g-bad-keys', name: 'Only bad keys', projects: [123, '', null] },
    { id: 'g1', name: '  Work  ', projects: ['p1', 42, '', 'p2', 'p1'] },
    { id: 'g1', name: 'Duplicate id', projects: ['p3'] },
    { id: 'g2', name: 'Work', projects: ['p2', 'p3'] },
    { id: 'g3', name: 'All duped', projects: ['p1', 'p2'] }
  ])
  assert.deepEqual(parsed, [
    { id: 'g1', name: 'Work', projects: ['p1', 'p2'] },
    { id: 'g2', name: 'Work', projects: ['p3'] }
  ])
})

test('parseGroups keeps a palette colour (any case) and drops any other colour but keeps the group', () => {
  const parsed = parseGroups([
    { id: 'g1', name: 'Red', projects: ['p1'], color: '#EF4444' },
    { id: 'g2', name: 'Neutral', projects: ['p2'], color: '#737373' },
    { id: 'g3', name: 'Off palette', projects: ['p3'], color: '#123456' },
    { id: 'g4', name: 'Number', projects: ['p4'], color: 42 },
    { id: 'g5', name: 'Garbage', projects: ['p5'], color: 'red' },
    { id: 'g6', name: 'Short', projects: ['p6'], color: '#fff' },
    { id: 'g7', name: 'Null', projects: ['p7'], color: null }
  ])
  assert.deepEqual(parsed, [
    { id: 'g1', name: 'Red', projects: ['p1'], color: '#ef4444' },
    { id: 'g2', name: 'Neutral', projects: ['p2'] },
    { id: 'g3', name: 'Off palette', projects: ['p3'] },
    { id: 'g4', name: 'Number', projects: ['p4'] },
    { id: 'g5', name: 'Garbage', projects: ['p5'] },
    { id: 'g6', name: 'Short', projects: ['p6'] },
    { id: 'g7', name: 'Null', projects: ['p7'] }
  ])
})
