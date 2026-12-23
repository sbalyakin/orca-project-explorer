import { assert, test } from 'orca/testing'
import { assignMarks, type MarkRow } from './repo-mark'

const row = (id: string, createdAt: number, extra: Partial<MarkRow> = {}): MarkRow => ({ id, displayName: id, createdAt, ...extra })
const marksOf = (rows: MarkRow[]) => Object.fromEntries([...assignMarks(rows)].map(([id, mark]) => [id, mark]))
/** The letters an icon-less project `name` gets beside projects whose user letters are `taken`. */
const lettersOf = (name: string, taken: string[] = []): string | null => {
  const { icon } = marksOf([row(name, 0), ...taken.map((text, i) => row(`taken-${i}`, 1, { icon: { type: 'letters', text } }))])[name]
  return icon.type === 'letters' ? icon.text : null
}

// Expected letters were obtained by running Orca 1.4.304's own `F` from `repo-icon-Drchgzmi.js` in node.

test('generated letters: the first letters of the name, of camelCase words, and `?` without letters or digits', () => {
  assert.equal(lettersOf('hacks'), 'HA')
  assert.equal(lettersOf('projectExplorer'), 'PE')
  assert.equal(lettersOf('my2app'), 'M2')
  assert.equal(lettersOf('--'), '?')
})

test('generated letters: a taken candidate (any case) gives the next one in Orca order, consonants first', () => {
  assert.equal(lettersOf('hacks', ['HA']), 'HC')
  assert.equal(lettersOf('hacks', ['ha', 'HC']), 'HK')
  assert.equal(lettersOf('notes', ['NO', 'NT']), 'NS')
})

test('generated letters fall back to the first candidate when all are taken', () => {
  assert.equal(lettersOf('hacks', ['HA', 'HC', 'HK', 'HS', 'H']), 'HA')
})

test('generated letters: stop words are skipped unless the name has nothing else', () => {
  assert.equal(lettersOf('the-orca-js'), 'OR')
  assert.equal(lettersOf('the'), 'TH')
})

test('two icon-less projects whose first candidate collides: the older one keeps it', () => {
  const marks = marksOf([row('hackathon', 2), row('hacks', 1)])
  assert.deepEqual(marks.hacks.icon, { type: 'letters', text: 'HA' })
  assert.deepEqual(marks.hackathon.icon, { type: 'letters', text: 'HC' })
})

test('generated letters avoid both user letters and earlier generated ones in the same batch', () => {
  const marks = marksOf([row('hacks', 2), row('hackathon', 1), row('mine', 3, { icon: { type: 'letters', text: 'ha' } })])
  assert.deepEqual(marks.hackathon.icon, { type: 'letters', text: 'HC' })
  assert.deepEqual(marks.hacks.icon, { type: 'letters', text: 'HK' })
})

test('equal createdAt is ordered by id', () => {
  const marks = marksOf([row('hacks', 1), row('hackathon', 1)])
  assert.deepEqual(marks.hackathon.icon, { type: 'letters', text: 'HA' })
  assert.deepEqual(marks.hacks.icon, { type: 'letters', text: 'HC' })
})

test('user letters are reserved (uppercased) before any are generated, even from a newer project', () => {
  const marks = marksOf([row('hacks', 1), row('mine', 2, { icon: { type: 'letters', text: 'ha' } })])
  assert.deepEqual(marks.hacks.icon, { type: 'letters', text: 'HC' })
  assert.deepEqual(marks.mine.icon, { type: 'letters', text: 'ha' })
})

test('letters colours: default ones get the palette round-robin, skipping colours others chose; chosen ones stay', () => {
  const marks = marksOf([
    row('a', 1, { badgeColor: '#737373' }),
    row('b', 2),
    row('c', 3, { badgeColor: '#F97316' }),
    row('d', 4, { badgeColor: 'nonsense' }),
    row('e', 5, { badgeColor: '#123' })
  ])
  assert.equal(marks.a.color, '#ef4444')
  assert.equal(marks.b.color, '#eab308')
  assert.equal(marks.c.color, '#f97316')
  assert.equal(marks.d.color, '#22c55e')
  assert.equal(marks.e.color, '#112233')
})

test('the first two default-coloured letters projects get red, then orange', () => {
  const marks = marksOf([row('a', 1, { badgeColor: '#737373' }), row('b', 2, { badgeColor: '#737373' })])
  assert.equal(marks.a.color, '#ef4444')
  assert.equal(marks.b.color, '#f97316')
})

test('emoji and image projects are not grouped: they keep their colour or the default', () => {
  const marks = marksOf([
    row('emoji', 1, { icon: { type: 'emoji', emoji: '📚' }, badgeColor: '#737373' }),
    row('image', 2, { icon: { type: 'image', src: 'data:x' } }),
    row('letters', 3)
  ])
  assert.equal(marks.emoji.color, '#737373')
  assert.equal(marks.image.color, '#737373')
  assert.equal(marks.letters.color, '#ef4444')
})

test('lucide projects are grouped by name: each name starts its own round-robin', () => {
  const rocket = { type: 'lucide', name: 'Rocket' } as const
  const marks = marksOf([
    row('r1', 1, { icon: rocket, badgeColor: '#737373' }),
    row('r2', 2, { icon: rocket }),
    row('box', 3, { icon: { type: 'lucide', name: 'Box' } }),
    row('letters', 4)
  ])
  assert.equal(marks.r1.color, '#ef4444')
  assert.equal(marks.r2.color, '#f97316')
  assert.equal(marks.box.color, '#ef4444')
  assert.equal(marks.letters.color, '#ef4444')
})
