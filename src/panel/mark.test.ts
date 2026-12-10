import { assert, test } from 'orca/testing'
import { lettersFontScale, markColors } from './mark'

// Expected values were obtained 2026-12-10 by running Orca 1.4.304's own `mj` (`Dye` in
// `store-Dsraigr8.js`) and `H` (`repo-icon-Drchgzmi.js`) in node.

test('letters colours match Orca for red and the default grey in both themes', () => {
  assert.deepEqual(markColors('#ef4444', 'light'), { background: 'rgba(239, 68, 68, 0.2)', foreground: '#601b1b' })
  assert.deepEqual(markColors('#ef4444', 'dark'), { background: 'rgba(239, 68, 68, 0.2)', foreground: '#f9bebe' })
  assert.deepEqual(markColors('#737373', 'light'), { background: 'rgba(115, 115, 115, 0.2)', foreground: '#2e2e2e' })
  assert.deepEqual(markColors('#737373', 'dark'), { background: 'rgba(115, 115, 115, 0.2)', foreground: '#c7c7c7' })
})

test('a missing colour paints as the default grey', () => {
  assert.deepEqual(markColors(undefined, 'dark'), markColors('#737373', 'dark'))
})

test('letters font scale matches Orca for one and two letters', () => {
  assert.equal(lettersFontScale('H'), 0.72)
  assert.equal(lettersFontScale('HA'), 0.5673758865248226)
  assert.equal(lettersFontScale('II'), 0.8)
  assert.equal(lettersFontScale('MW'), 0.4395604395604396)
})
