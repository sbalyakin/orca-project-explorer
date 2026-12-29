import { assert, test } from 'orca/testing'
import {
  contrastRatio,
  groupNameShade,
  groupPaint,
  hexChannels,
  normalizeGroupColor,
  projectPaint
} from './group-color'
import { TAB_COLORS } from '../tab-colors'

// Orca's sidebar card surfaces (--worktree-sidebar-accent), written out here so the test does not trust the module.
const SURFACE = { light: hexChannels('#eaeaea'), dark: hexChannels('#353535') }
const SCHEMES = ['light', 'dark'] as const

const COLORS = TAB_COLORS.flatMap(({ value }) => (value ? [{ value }] : []))

test('every tab colour is a group colour, and the project purple saved before becomes the tab purple', () => {
  for (const { value } of COLORS) assert.equal(normalizeGroupColor(value), value)
  assert.equal(normalizeGroupColor('#8B5CF6'), '#a855f7')
  assert.equal(normalizeGroupColor('#737373'), null)
  assert.equal(normalizeGroupColor(null), null)
})

test('the name shade of every colour reaches contrast 4.5 against the plain row surface', () => {
  for (const { value } of COLORS) {
    for (const scheme of SCHEMES) {
      const ratio = contrastRatio(hexChannels(groupNameShade(value, scheme)), SURFACE[scheme])
      assert.ok(ratio >= 4.5, `${value} ${scheme}: contrast ${ratio.toFixed(2)}`)
    }
  }
})

test('groupPaint gives the raw colour for the icon and both shades, and nothing for no colour', () => {
  assert.deepEqual(groupPaint('#EF4444'), { icon: '#ef4444', nameLight: '#bf3636', nameDark: '#f47c7c' })
  assert.equal(groupPaint('#737373'), null)
  assert.equal(groupPaint(undefined), null)
  assert.equal(groupPaint('#123456'), null)
})

test('projectPaint takes any hex, unlike a group, and gives nothing for what is no colour', () => {
  assert.equal(projectPaint('#123456')?.icon, '#123456')
  assert.equal(projectPaint('nonsense'), null)
})
