import { assert, test } from 'orca/testing'
import {
  contrastRatio,
  groupNameShade,
  groupNameShift,
  groupPaint,
  hexChannels,
  normalizeGroupColor,
  shiftedColor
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

test('the name shade uses the smallest 0.05 shift that reaches contrast 4.5', () => {
  for (const { value } of COLORS) {
    for (const scheme of SCHEMES) {
      const shift = groupNameShift(value, scheme)
      assert.equal(groupNameShade(value, scheme), shiftedColor(value, scheme, shift), `${value} ${scheme}`)
      assert.ok(Math.abs(shift * 20 - Math.round(shift * 20)) < 1e-9, `${value} ${scheme}: shift ${shift} is not a 0.05 step`)
      if (shift === 0) continue
      const lessShifted = hexChannels(shiftedColor(value, scheme, shift - 0.05))
      const ratio = contrastRatio(lessShifted, SURFACE[scheme])
      assert.ok(ratio < 4.5, `${value} ${scheme}: shift ${shift - 0.05} already gives ${ratio.toFixed(2)}`)
    }
  }
})

test('a colour already readable on the surface is returned unchanged', () => {
  assert.ok(contrastRatio(hexChannels('#eab308'), SURFACE.dark) >= 4.5)
  assert.equal(groupNameShift('#eab308', 'dark'), 0)
  assert.equal(groupNameShade('#eab308', 'dark'), '#eab308')
})

test('red in the light theme is shifted lightly, not to the near-black badge-letter shade', () => {
  assert.ok(groupNameShift('#ef4444', 'light') <= 0.3)
  assert.notEqual(groupNameShade('#ef4444', 'light'), '#601b1b')
  assert.equal(groupNameShade('#ef4444', 'light'), '#bf3636')
})

test('groupPaint gives the raw colour for the icon and both shades, and nothing for no colour', () => {
  assert.deepEqual(groupPaint('#EF4444'), { icon: '#ef4444', nameLight: '#bf3636', nameDark: '#f47c7c' })
  assert.equal(groupPaint('#737373'), null)
  assert.equal(groupPaint(undefined), null)
  assert.equal(groupPaint('#123456'), null)
})
