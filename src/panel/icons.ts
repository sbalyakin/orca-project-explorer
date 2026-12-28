import { AGENT_PNGS, AGENT_SVGS } from './agent-icon-data'
import { LUCIDE } from './lucide-data'
import { lettersFontScale, markColors } from './mark'
import { DEFAULT_BADGE_COLOR } from '../repo-mark'
import type { ProjectIcon } from '../types'

// Panel icon name -> the Lucide component Orca imports for it. Shapes are generated into lucide-data.ts.
const PANEL_ICONS = {
  chevron: 'ChevronRight',
  folder: 'Folder',
  folderOpen: 'FolderOpen',
  repo: 'Book',
  branch: 'GitBranch',
  home: 'House',
  chevronDown: 'ChevronDown',
  terminal: 'Terminal',
  open: 'ExternalLink',
  tabsFolded: 'ChevronsRight',
  tabsOpen: 'ChevronsDown',
  collapseAll: 'ChevronsDownUp',
  expandAll: 'ChevronsUpDown',
  more: 'Ellipsis',
  back: 'ArrowLeft',
  check: 'Check',
  chat: 'MessageSquare',
  search: 'Search',
  filter: 'ListFilter',
  squareTerminal: 'SquareTerminal',
  enter: 'CornerDownLeft',
  close: 'X',
  settings: 'SlidersHorizontal',
  add: 'Plus',
  edit: 'Pencil',
  permission: 'MessageCircleQuestion',
  monitoring: 'Activity',
  failed: 'CircleX',
  clock: 'Clock',
  timer: 'Timer',
  sparkles: 'Sparkles',
  bell: 'Bell',
  bellOff: 'BellOff',
  mute: 'BellMinus',
  unmute: 'BellRing',
  sleep: 'Moon',
  trash: 'Trash2',
  arrowUp: 'ArrowUp',
  arrowDown: 'ArrowDown',
  reset: 'ListX',
  star: 'Star',
  eye: 'Eye',
  'eye-off': 'EyeOff',
  group: 'Folder',
  folderPlus: 'FolderPlus',
  folderInput: 'FolderInput',
  folderOutput: 'FolderOutput',
  folderX: 'FolderX',
  browser: 'Globe',
  fileText: 'FileText',
  file: 'File',
  fileArchive: 'FileArchive',
  fileMusic: 'FileMusic',
  file3d: 'FileAxis3d',
  fileBox: 'FileBox',
  fileImage: 'FileImage',
  fileKey: 'FileKey',
  fileCode: 'FileCode',
  filePlay: 'FilePlay',
  fileTerminal: 'FileTerminal',
  fileSliders: 'FileSliders',
  fileStyle: 'FileType',
  fileSheet: 'FileSpreadsheet',
  database: 'Database',
  fileDiff: 'FileDiff',
  fileBraces: 'FileBraces',
  fileCog: 'FileCog',
  fileChart: 'FileChartColumn',
  fileLock: 'FileLock',
  appWindow: 'AppWindow',
  fork: 'GitFork',
  pin: 'Pin',
  unpin: 'PinOff',
  copy: 'Copy',
  diff: 'GitCompareArrows',
  board: 'Kanban',
  showWindow: 'ArrowUpRight'
} as const

export type IconName = keyof typeof PANEL_ICONS

const SVG_NS = 'http://www.w3.org/2000/svg'

/** A Lucide icon as an SVG node built from shapes, so no markup is parsed from strings. */
function lucideSvg(name: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  for (const [tag, attributes] of LUCIDE[name]) {
    const shape = document.createElementNS(SVG_NS, tag)
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value)
    svg.appendChild(shape)
  }
  return svg
}

export function icon(name: IconName): SVGSVGElement {
  return lucideSvg(PANEL_ICONS[name])
}

// ---------------------------------------------------------------- agents

/** Only for static icons (Orca's from build.py, and those below), parsed as XML, never built from user input. */
function staticSvg(svg: string): Element {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  const node = document.importNode(parsed, true)
  node.setAttribute('class', 'agent-icon')
  return node
}

/** Orca's `GenericTerminalIcon` (`ShellIcon.tsx`), the mark of a terminal in its tab bar: black in both themes. */
const TERMINAL_TILE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="1.5" y="3" width="21" height="18" rx="2.5" fill="#000" stroke="none"/><path d="M6 7.5 L11.5 12 L6 16.5" stroke-width="3.2"/><path d="M12.5 16.5 L18 16.5" stroke-width="2.6"/></svg>'

export function terminalIcon(): Element {
  return staticSvg(TERMINAL_TILE)
}

/** Something runs in a terminal: three equalizer bars, the panel's own drawing. */
const RUNNING_BARS =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" aria-hidden="true">' +
  '<path d="M4 9v6M12 4v16M20 7v10"/></svg>'

export function runningIcon(): Element {
  const mark = staticSvg(RUNNING_BARS)
  mark.setAttribute('class', 'running-mark')
  return mark
}

/** A browser tab's site icon; Orca's blue globe without one, or when its image is broken. */
export function browserIcon(favicon: string | undefined): Element {
  const globe = icon('browser')
  globe.classList.add('browser-globe')
  if (!favicon) return globe
  return imageIcon(favicon, globe)
}

/** A tab's own image in place of its mark: a site's favicon or a file's icon. */
export function imageIcon(src: string, fallback: Element): HTMLImageElement {
  const image = document.createElement('img')
  // `agent-icon` gives it the size of the other tab icons, in the row and in the tooltip.
  image.className = 'agent-icon favicon'
  image.alt = ''
  image.draggable = false
  image.addEventListener('error', () => image.replaceWith(fallback), { once: true })
  image.src = src
  return image
}

/** The mark for an agent, drawn as Orca draws it: its own glyph, its bundled favicon, or a letter. */
export function agentIcon(agent: string, label: string): Element {
  const svg = AGENT_SVGS[agent]
  if (svg) {
    return staticSvg(svg)
  }
  const png = AGENT_PNGS[agent]
  if (png) {
    const image = document.createElement('img')
    image.className = 'agent-icon'
    image.src = png
    image.alt = ''
    return image
  }
  const letter = document.createElementNS(SVG_NS, 'svg')
  letter.setAttribute('viewBox', '0 0 14 14')
  letter.setAttribute('class', 'agent-icon')
  letter.setAttribute('aria-hidden', 'true')
  const box = document.createElementNS(SVG_NS, 'rect')
  for (const [name, value] of Object.entries({ width: '14', height: '14', rx: '3', fill: 'currentColor', 'fill-opacity': '0.2' })) box.setAttribute(name, value)
  const text = document.createElementNS(SVG_NS, 'text')
  for (const [name, value] of Object.entries({ x: '7', y: '10.5', 'text-anchor': 'middle', 'font-size': '8.5', 'font-weight': '700', fill: 'currentColor' })) text.setAttribute(name, value)
  text.textContent = (label.charAt(0) || '?').toUpperCase()
  letter.append(box, text)
  return letter
}

// ---------------------------------------------------------------- projects

/** For a project without looks (none from the CLI yet, or an image that fails to load); a folder would look like a group row. */
const DEFAULT_PROJECT_ICON = 'Box'
/** `.project-badge` height in `style.ts`. */
const BADGE_SIZE = 16

function lucideIcon(name: string, color: string | undefined): SVGSVGElement {
  // Orca falls back to its Folder for a name it does not know.
  const svg = lucideSvg(name in LUCIDE ? name : 'Folder')
  svg.setAttribute('class', 'project-icon')
  if (color) svg.style.color = color
  return svg
}

/** Tinted 16x16 rounded-square badge matching Orca 1.4.279's RepoBadgeLabel (16% bg / 8% default, 25% 0.5px inset ring). */
function tintedBadge(color: string | undefined, child: Element): HTMLSpanElement {
  const badge = document.createElement('span')
  badge.className = 'project-badge'
  const isDefault = !color || color.toLowerCase() === DEFAULT_BADGE_COLOR
  const tint = isDefault ? 'var(--orca-foreground)' : color
  badge.style.backgroundColor = `color-mix(in srgb, ${tint} ${isDefault ? 8 : 16}%, transparent)`
  badge.style.boxShadow = `inset 0 0 0 0.5px color-mix(in srgb, ${tint} 25%, transparent)`
  badge.appendChild(child)
  return badge
}

/**
 * A project's icon as Orca draws it: its own picture, monogram, emoji or Lucide shape, else the
 * default box in the badge colour. Lucide, emoji and default icons sit inside Orca's tinted 16px
 * rounded-square badge; a picture that cannot be loaded falls back to the default badge.
 */
export function projectIcon(chosen: ProjectIcon | undefined, color: string | undefined): Element {
  if (chosen?.type === 'emoji') {
    const emoji = document.createElement('span')
    emoji.className = 'project-emoji'
    emoji.textContent = chosen.emoji
    return tintedBadge(color, emoji)
  }
  if (chosen?.type === 'letters') {
    // Orca 1.4.304 `RepoIcon` letters: theme picked in CSS by the `dark` class on <html>.
    const badge = document.createElement('span')
    badge.className = 'project-badge project-letters'
    for (const scheme of ['light', 'dark'] as const) {
      const colors = markColors(color, scheme)
      badge.style.setProperty(`--mark-bg-${scheme}`, colors.background)
      badge.style.setProperty(`--mark-fg-${scheme}`, colors.foreground)
    }
    const text = chosen.text.slice(0, 2)
    badge.style.fontSize = `${(lettersFontScale(text) * BADGE_SIZE).toFixed(2)}px`
    badge.textContent = text
    return badge
  }
  if (chosen?.type === 'image') {
    const badge = document.createElement('span')
    badge.className = 'project-badge'
    const image = document.createElement('img')
    image.className = 'project-image'
    image.alt = ''
    image.draggable = false
    image.addEventListener('error', () => badge.replaceWith(tintedBadge(color, lucideIcon(DEFAULT_PROJECT_ICON, color))), { once: true })
    image.src = chosen.src
    badge.appendChild(image)
    return badge
  }
  return tintedBadge(color, lucideIcon(chosen?.type === 'lucide' ? chosen.name : DEFAULT_PROJECT_ICON, color))
}
