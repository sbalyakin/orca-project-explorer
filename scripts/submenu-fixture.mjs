// Runs in the page of `menu-scenario.mjs`: a menu with several submenus, built as the panel builds its own. No product menu has two yet.
import { buildPlainMenu, openPopover } from '../src/panel/menu'

window.picked = []
const pick = (label) => ({ label, onPick: () => window.picked.push(label) })

const menu = buildPlainMenu(
  [
    ['edit', 'Rename', () => {}],
    ['folder', 'Color', [pick('Red'), pick('Blue')]],
    ['open', 'Size', [pick('Small'), pick('Large')]],
    ['copy', 'Copy', () => {}]
  ],
  [
    ['bell', 'Status', [{ ...pick('Todo'), checked: false }, { ...pick('Done'), checked: true }, 'separator', { ...pick('Clear'), disabled: true }, pick('Manage')]],
    ['branch', 'Parent', [{ ...pick('None'), disabled: true }]]
  ]
)
openPopover({ x: 8, y: 8, onClose: () => {} }, menu)
menu.querySelector('[data-autofocus]').focus()
