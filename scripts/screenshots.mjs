#!/usr/bin/env node
// Draws the store images: six slides and the cover in `images/`, from the real panel in headless Chromium on demo data.
//   node scripts/screenshots.mjs              all of them
//   node scripts/screenshots.mjs tabs cover   only these
// Orca lists at most 6 screenshots per plugin. Their order, captions and alt texts are in `orca-plugin.json`.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { demoAgents, demoInstalled, demoModels, demoTabs, demoTexts, demoTree } from '../src/demo.ts'
import { openPanel } from './panel.mjs'
import { demo, frames, rowRect, WAIT } from './scenario.mjs'

const OUT_DIR = resolve(import.meta.dirname, '..', 'images')

const REPLIES = {
  'tabs.load': demoTabs(),
  'agents.text': { texts: demoTexts(), agents: demoAgents() },
  'agents.installed': demoInstalled(),
  'models.get': demoModels()
}
const GROUPS = [
  { id: 'product', name: 'Product', projects: ['web-platform', 'mobile-app', 'design-system'].map(demo), color: '#3b82f6' },
  { id: 'backend', name: 'Backend', projects: ['api-gateway', 'analytics-db'].map(demo), color: '#22c55e' },
  { id: 'oss', name: 'Open source', projects: ['tiny-router', 'cli-tools'].map(demo), color: '#f97316' }
]
const AUTH = demo('web-platform:auth')

/** Six more projects for the scene with a long list; the others keep the short demo tree. */
const MORE = [
  ['billing', 'Briefcase', '#22c55e', 'none'],
  ['search-service', 'Search', '#eab308', 'working'],
  ['email-templates', 'Shapes', '#a855f7', 'none'],
  ['infra', 'Cpu', '#0ea5e9', 'none'],
  ['data-pipeline', 'Gauge', '#ef4444', 'none'],
  ['landing-page', 'Sparkles', '#f472b6', 'none']
].map(([name, icon, color, attention]) => ({
  kind: 'workspace', key: demo(name), workspaceId: demo(name), label: name, linked: false, icon: { type: 'lucide', name: icon }, color, attention, children: []
}))
const MANY = { nodes: [...demoTree().nodes, ...MORE] }
// Without its worktrees the row has no fold chevron; the mark is the one they gave it.
Object.assign(MANY.nodes[0].children.find(({ key }) => key === demo('web-platform')), { attention: 'permission', children: [] })
const ORDER = [
  'web-platform', 'mobile-app', 'design-system', 'api-gateway', 'search-service', 'analytics-db', 'data-pipeline', 'ai-copilot',
  'billing', 'landing-page', 'docs-site', 'email-templates', 'infra', 'orca-project-explorer', 'tiny-router', 'cli-tools'
].map(demo)

const row = (page, key) => page.locator(`.row[data-key="${key}"]`)

/** The cover shows this one in both themes. */
const COVER = { groups: GROUPS, storage: { 'display:v1': { detail: 'message' }, 'favorites:v1': ['ai-copilot', 'orca-project-explorer'].map(demo) } }

/**
 * `replies`: worker answers of its own, over `REPLIES`. `hidden`: the projects hidden in Orca. `groups`: its project groups. `storage`: the saved settings the scene starts with. `current`: the open workspace. `steps`: what the user does before the picture.
 * `size` and `shotWidth`: the panel in its own pixels and its width on the slide, when the usual narrow panel is not enough.
 */
const SCENES = [
  {
    name: 'clean',
    theme: 'dark',
    title: 'All your projects,\nnothing else',
    bullets: [
      'One flat list, even with dozens of projects',
      'Drag projects into the order you want',
      'Add groups, tabs, and details when you need them'
    ],
    replies: { 'tree.load': MANY, 'tree.status': MANY },
    storage: {
      'display:v1': { sort: 'manual', detail: 'none', time: 'hide', tabs: 'hide' },
      'manualOrder:v1': { folder: [], flat: ORDER }
    }
  },
  {
    name: 'tabs',
    theme: 'dark',
    title: 'All your tabs,\nright in the tree',
    bullets: [
      'Chats, terminals, browser pages, and files under each workspace',
      'Agent status, running terminals, git marks, and unsaved files',
      'Pin, color, rename, or close a tab without leaving the tree'
    ],
    groups: GROUPS,
    storage: { 'favorites:v1': [AUTH, demo('ai-copilot')], collapsed: [`tabs-open:fav:${AUTH}`, `tabs-open:${demo('api-gateway')}`] },
    current: AUTH
  },
  {
    name: 'launch',
    theme: 'dark',
    title: 'Launch an agent\nfrom any row',
    bullets: [
      'Right-click a workspace to open a terminal or start an agent',
      'Pick the model and reasoning effort, and write the first prompt',
      'One click starts it again with your last choice'
    ],
    groups: GROUPS,
    storage: { 'favorites:v1': [AUTH, demo('ai-copilot')] },
    // Wide enough for the agent's setup to open beside the menu.
    size: { width: 760, height: 660 },
    shotWidth: 780,
    steps: async (page) => {
      await row(page, `fav:${AUTH}`).click({ button: 'right', position: { x: 24, y: 24 } })
      await page.locator('.popover').getByRole('menuitem', { name: 'New tab' }).click()
      await page.locator('.launch-row[data-agent="claude"] .launch-segment').click()
      await page.locator('.setup .seg').first().waitFor()
      await page.getByRole('textbox', { name: 'Prompt' }).fill('Add tests for expired refresh tokens')
    }
  },
  {
    name: 'groups',
    theme: 'light',
    title: 'Arrange projects\nyour way',
    bullets: [
      'Drag projects into groups, and give each group a color',
      'Drop one project onto another to start a new group',
      'Move projects you rarely open to the Hidden section'
    ],
    hidden: [demo('docs-site')],
    groups: GROUPS,
    storage: { collapsed: [demo('web-platform')] },
    steps: async (page) => {
      const from = await rowRect(page, demo('ai-copilot'))
      await page.mouse.move(from.left + 60, from.top + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(from.left + 60, from.top + from.height / 2 + 4)
      const to = await rowRect(page, 'group:backend')
      await page.mouse.move(to.left + 110, to.top + to.height / 2, { steps: 5 })
    }
  },
  {
    name: 'status',
    theme: 'light',
    title: 'Start with what\nneeds you',
    bullets: [
      'Group workspaces by status: permission, unread, working, idle',
      'Agents waiting for your answer are always at the top',
      'Status updates live while agents work'
    ],
    storage: { 'display:v1': { group: 'status', detail: 'title' } }
  },
  {
    name: 'options',
    theme: 'light',
    title: 'Tune the view\nto your taste',
    bullets: [
      'Choose the row density and the details after each name',
      'Show or hide activity time and animation',
      'Hide all tabs, or only terminals, browser pages, or files'
    ],
    storage: { 'display:v1': { group: 'folder', folders: 'icons', guides: 'visible' } },
    steps: (page) => page.getByRole('button', { name: 'Display options' }).click()
  }
]

const DARK_BG = `
  radial-gradient(circle at 82% 22%, rgba(226, 152, 102, 0.24) 0%, transparent 50%),
  radial-gradient(circle at 18% 82%, rgba(168, 142, 202, 0.20) 0%, transparent 52%),
  linear-gradient(135deg, #241f29 0%, #2f2833 52%, #28212b 100%)
`

function slideHtml({ theme, title, bullets, iconSrc, panelSrc, shotWidth = 520 }) {
  const dark = theme === 'dark'
  const bg = dark
    ? DARK_BG
    : 'radial-gradient(circle at 82% 22%, #f5e6d8 0%, #f3eef8 48%, #faf8f6 100%)'
  const fg = dark ? '#faf6f2' : '#18141f'
  const muted = dark ? '#d3c8c2' : '#433c52'
  const brand = dark ? '#a69894' : '#655c78'
  const accent = dark ? '#e59a54' : '#c2590a'
  const cardBorder = dark ? 'rgba(255,244,234,0.14)' : 'rgba(24,20,31,0.12)'
  const shadow = dark
    ? '18px 32px 80px rgba(0,0,0,0.68), 0 0 0 1px rgba(255,255,255,0.05)'
    : '18px 32px 72px rgba(32,20,48,0.16), 0 0 0 1px rgba(24,20,31,0.06)'

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1600px; height: 1000px; overflow: hidden; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif;
    background: ${bg};
    color: ${fg};
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 84px 104px;
    gap: 72px;
  }
  .copy { flex: 1; max-width: 710px; }
  .brand {
    display: flex; align-items: center; gap: 16px;
    margin-bottom: 36px;
    font-size: 24px; font-weight: 500; color: ${brand};
  }
  .brand img { width: 46px; height: 46px; border-radius: 11px; box-shadow: 0 6px 18px rgba(0,0,0,0.28); }
  h1 {
    font-size: 74px; line-height: 1.06; font-weight: 700; letter-spacing: -0.03em;
    white-space: pre-line; margin-bottom: 44px;
  }
  ul { list-style: none; display: flex; flex-direction: column; gap: 26px; }
  li {
    display: flex; align-items: flex-start; gap: 18px;
    font-size: 28px; line-height: 1.38; color: ${muted};
  }
  li::before {
    content: ""; flex: 0 0 12px; width: 12px; height: 12px; margin-top: 13px;
    border-radius: 3px; background: ${accent};
  }
  .shot-wrap {
    flex: 0 0 auto;
    display: flex; align-items: center; justify-content: center;
    perspective: 1400px;
  }
  .shot {
    width: ${shotWidth}px;
    border-radius: 18px;
    border: 1px solid ${cardBorder};
    box-shadow: ${shadow};
    transform: rotateY(-7deg) rotateX(2.5deg) rotateZ(0.5deg);
    transform-style: preserve-3d;
    display: block;
  }
</style>
</head>
<body>
  <div class="copy">
    <div class="brand"><img src="${iconSrc}" alt="" /><span>Project Explorer for Orca</span></div>
    <h1>${title}</h1>
    <ul>${bullets.map((b) => `<li>${b}</li>`).join('')}</ul>
  </div>
  <div class="shot-wrap">
    <img class="shot" src="${panelSrc}" alt="" />
  </div>
</body>
</html>`
}

function coverHtml({ iconSrc, lightSrc, darkSrc }) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1600px; height: 1000px; overflow: hidden; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif;
    background: ${DARK_BG};
    color: #f4faf8;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 84px 92px;
    position: relative;
  }
  .copy { width: 630px; z-index: 2; }
  .icon { width: 112px; height: 112px; border-radius: 26px; box-shadow: 0 18px 44px rgba(0,0,0,0.45); margin-bottom: 36px; display: block; }
  h1 { font-size: 86px; line-height: 1.02; font-weight: 700; letter-spacing: -0.03em; margin-bottom: 28px; }
  p { font-size: 32px; line-height: 1.4; color: rgba(226,245,240,0.82); font-weight: 400; }
  .panels { position: relative; width: 770px; height: 840px; perspective: 1500px; }
  .panel {
    position: absolute;
    width: 435px;
    max-height: 760px;
    object-fit: cover;
    object-position: top;
    border-radius: 18px;
    display: block;
  }
  .panel.light {
    left: 16px; top: 84px;
    transform: rotateY(-8deg) rotateX(3deg) rotateZ(-2.5deg);
    border: 1px solid rgba(255,255,255,0.35);
    box-shadow: 18px 30px 72px rgba(0,0,0,0.42);
  }
  .panel.dark {
    right: 6px; top: 22px;
    transform: rotateY(-6deg) rotateX(2.5deg) rotateZ(0.8deg);
    border: 1px solid rgba(226,245,240,0.16);
    box-shadow: 22px 36px 86px rgba(0,0,0,0.68);
  }
</style>
</head>
<body>
  <div class="copy">
    <img class="icon" src="${iconSrc}" alt="" />
    <h1>Project Explorer</h1>
    <p>Navigate projects and worktrees as a folder tree, track live agent status, and launch sessions from Orca's sidebar.</p>
  </div>
  <div class="panels">
    <img class="panel light" src="${lightSrc}" alt="" />
    <img class="panel dark" src="${darkSrc}" alt="" />
  </div>
</body>
</html>`
}

const dataUri = (type, bytes) => `data:image/${type};base64,${bytes.toString('base64')}`
const iconSrc = dataUri('png', readFileSync(join(OUT_DIR, 'icon.png')))

/** Playwright saves only PNG and JPEG, so the page itself encodes WebP: about 40% smaller than JPEG here. */
async function toWebp(page, png) {
  const base64 = await page.evaluate(async (src) => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas.toDataURL('image/webp', 0.9).split(',')[1]
  }, dataUri('png', png))
  return Buffer.from(base64, 'base64')
}

/** The panel in the state of the scene, as a PNG data URI; `draw` gets it with a function that saves a page of HTML as an image. */
async function shoot({ replies, hidden, groups, storage, steps, current, size = { width: 400, height: 638 } }, theme, draw) {
  const { page, errors, close } = await openPanel({ theme, ...size, scale: 3, replies: { ...REPLIES, ...replies }, hidden, groups, storage: structuredClone(storage) })
  try {
    page.setDefaultTimeout(WAIT.timeout)
    await page.waitForFunction(() => window.panelTest.storage['texts:v1'], null, WAIT)
    if (current) await page.evaluate((workspaceId) => window.panelTest.emit('workspace.changed', { context: { workspaceId } }), current)
    await steps?.(page)
    await frames(page, 30)
    const src = dataUri('png', await page.screenshot())
    if (errors.length) throw new Error(errors.join('\n'))
    return await draw(src, async (html, file) => {
      const slide = await page.context().browser().newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.6 })
      await slide.setContent(html)
      writeFileSync(join(OUT_DIR, file), await toWebp(slide, await slide.screenshot()))
      console.log(`images/${file}`)
    })
  } finally {
    await close()
  }
}

const wanted = process.argv.slice(2)
const names = [...SCENES.map((scene) => scene.name), 'cover']
const unknown = wanted.filter((name) => !names.includes(name))
if (unknown.length) throw new Error(`no scene ${unknown.join(', ')}; there are ${names.join(', ')}`)

for (const scene of SCENES.filter(({ name }) => !wanted.length || wanted.includes(name))) {
  await shoot(scene, scene.theme, (panelSrc, save) => save(slideHtml({ ...scene, iconSrc, panelSrc }), `screenshot-${scene.name}.webp`))
}
if (!wanted.length || wanted.includes('cover')) {
  const lightSrc = await shoot(COVER, 'light', (src) => src)
  await shoot(COVER, 'dark', (darkSrc, save) => save(coverHtml({ iconSrc, lightSrc, darkSrc }), 'cover.webp'))
}
