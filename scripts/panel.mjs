#!/usr/bin/env node
// The real panel in headless Chromium with a stand-in `orca` host: rows, menus, dragging and styles without the live panel.
//   node scripts/panel.mjs [shot.png] [dark|light]     opens the demo tree, prints its rows, exits 1 on a page error
//   import { openPanel } from '<repo>/scripts/panel.mjs'   for your own steps, see `openPanel`
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const URL_ROOT = 'http://panel.test/'

export function findChromium() {
  const cache = join(homedir(), 'Library', 'Caches', 'ms-playwright')
  if (existsSync(cache)) {
    const dirs = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()
    for (const dir of dirs) {
      const sub = join(cache, dir)
      for (const arch of readdirSync(sub)) {
        const bin = join(sub, arch, 'chrome-headless-shell')
        if (existsSync(bin)) return bin
      }
    }
  }
  throw new Error('chrome-headless-shell not found in ~/Library/Caches/ms-playwright')
}

let found
/** esbuild and playwright-core from npx's cache: the plugin itself has no dependencies. Pinned, like TypeScript in check.sh. */
function tools() {
  // Once per process: the synchronous npx call stalls the scenario cases that run at the same time.
  return (found ??= findTools())
}

function findTools() {
  const bin = execFileSync('npx', ['--yes', '-p', 'esbuild@0.25.12', '-p', 'playwright-core@1.57.0', '-c', 'command -v esbuild'], { encoding: 'utf8' })
  const require = createRequire(join(bin.trim(), '..', '..', 'x.js'))
  return { esbuild: require('esbuild'), chromium: require('playwright-core').chromium }
}

/** A module of the repo with everything it imports, as one script. */
export async function bundle(...path) {
  const { esbuild } = tools()
  const built = await esbuild.build({ entryPoints: [join(ROOT, ...path)], bundle: true, format: 'esm', write: false, logLevel: 'error', tsconfigRaw: '{}' })
  return built.outputFiles[0].text
}

// Orca's built-in themes, copied from its `main.css` (1.4.321, 2026-12-25); the live panel gets the user's own theme.
const COLORS = {
  dark: { background: '#0a0a0a', foreground: '#f0f0f0', card: '#171717', 'card-foreground': '#f0f0f0', popover: '#171717', 'popover-foreground': '#f0f0f0', primary: '#e5e5e5', 'primary-foreground': '#171717', secondary: '#262626', 'secondary-foreground': '#f0f0f0', muted: '#262626', 'muted-foreground': '#acacac', accent: '#404040', 'accent-foreground': '#f0f0f0', destructive: '#ff6568', border: '#ffffff12', input: '#ffffff26', ring: '#737373' },
  light: { background: '#fff', foreground: '#0a0a0a', card: '#fff', 'card-foreground': '#0a0a0a', popover: '#fff', 'popover-foreground': '#0a0a0a', primary: '#171717', 'primary-foreground': '#fafafa', secondary: '#f5f5f5', 'secondary-foreground': '#171717', muted: '#f5f5f5', 'muted-foreground': '#696969', accent: '#f5f5f5', 'accent-foreground': '#171717', destructive: '#e40014', border: '#e5e5e5', input: '#e5e5e5', ring: '#a1a1a1' }
}

/** Orca's left sidebar under those themes, as the worker's `theme.get` answers. */
const SIDEBAR = {
  dark: { background: '#2a2a2a', accent: '#353535', active: null, activeBorder: null },
  light: { background: '#f5f5f5', accent: '#eaeaea', active: null, activeBorder: null }
}

/** Runs in the page before the panel's modules. */
function standInHost({ replies, storage }) {
  const handlers = {}
  const on = (name, handler) => {
    ;(handlers[name] ??= []).push(handler)
    return { dispose: () => handlers[name].splice(handlers[name].indexOf(handler), 1) }
  }
  const setHidden = ({ workspaceId, hidden }) => {
    const mark = (nodes) =>
      nodes.map((node) => {
        const { hidden: was, ...rest } = { ...node, children: mark(node.children) }
        return (node.key === workspaceId ? hidden : was) ? { ...rest, hidden: true } : rest
      })
    for (const name of ['tree.load', 'tree.status']) replies[name] = { ...replies[name], nodes: mark(replies[name].nodes) }
  }
  const place = (workspaceIds, groupId) => {
    const move = (nodes) => nodes.map(({ groupId: was, ...node }) => ({ ...node, children: move(node.children), ...((workspaceIds.includes(node.key) ? groupId : was) ? { groupId: workspaceIds.includes(node.key) ? groupId : was } : {}) }))
    for (const name of ['tree.load', 'tree.status']) replies[name] = { ...replies[name], nodes: move(replies[name].nodes) }
  }
  const editGroups = (edit) => {
    for (const name of ['tree.load', 'tree.status']) replies[name] = { ...replies[name], groups: edit(replies[name].groups) }
  }
  let created = 0
  // Orca keeps the groups, so the next trees must say what became of them. An emptied one stays here; the panel does not draw it.
  const groupChanges = {
    'project.setGroup': ({ workspaceId, groupId }) => {
      place([workspaceId], groupId)
      return { ok: true }
    },
    'group.create': ({ name, color, workspaceIds }) => {
      const id = `new-${++created}`
      editGroups((groups) => [...groups, { id, name, ...(color ? { color } : {}) }])
      place(workspaceIds, id)
      return { groupId: id }
    },
    'group.update': ({ groupId, ...change }) => {
      editGroups((groups) =>
        groups.map((group) => {
          if (group.id !== groupId) return group
          const { color, ...rest } = { ...group, ...change }
          return { ...rest, ...(color ? { color } : {}) }
        })
      )
      return { ok: true }
    },
    'group.ungroup': ({ groupId }) => {
      const { nodes, groups } = replies['tree.load']
      const gone = [groupId, ...(groups.find(({ id }) => id === groupId).inside ?? [])]
      const inside = (all) => all.flatMap((node) => [...(gone.includes(node.groupId) ? [node.key] : []), ...inside(node.children)])
      place(inside(nodes), null)
      editGroups((all) => all.filter(({ id }) => !gone.includes(id)))
      return { ok: true }
    }
  }
  window.panelTest = { calls: [], replies, storage, emit: (name, payload) => (handlers[name] ?? []).forEach((handler) => handler(payload)) }
  window.orca = {
    on,
    plugin: {
      on,
      request: async (name, input) => {
        window.panelTest.calls.push([name, structuredClone(input ?? null)])
        // Orca keeps what is hidden, so the next trees must say it.
        if (name === 'project.setHidden') setHidden(input)
        const answer = groupChanges[name]?.(input)
        return structuredClone(window.panelTest.replies[name] ?? answer ?? null)
      }
    },
    storage: {
      get: async (key) => structuredClone(storage[key] ?? null),
      set: async (key, value) => void (storage[key] = structuredClone(value)),
      delete: async (key) => void delete storage[key]
    }
  }
}

/**
 * Opens the panel. `replies`: the worker's answer per request name (`src/protocol.ts`), over the demo tree, its menu states and no tabs;
 * a request without one gets `null`. `hidden`: keys of the demo projects hidden in Orca. `groups`: Orca's project groups, as `{ id, name, projects, color?, inside? }` with the keys of the projects and the ids of the groups inside; null when the worker could not read them. `storage`: saved settings, for example `{ 'display:v1': { density: 'compact' } }`.
 * Returns Playwright's `page`, `errors` (page errors) and `close()`. In the page, `panelTest` has `calls` ([name, input]),
 * `replies` and `storage` (both can be changed between steps) and `emit(event, payload)` for host events.
 */
export async function openPanel({ theme = 'dark', width = 360, height = 700, scale = 2, replies = {}, hidden = [], groups = [], storage = {}, context = {} } = {}) {
  const { chromium } = tools()
  const { demoMenuState, demoTree } = await import(join(ROOT, 'src', 'demo.ts'))
  const tree = demoTree()
  const hide = (nodes) => {
    for (const node of nodes) {
      if (hidden.includes(node.key)) node.hidden = true
      hide(node.children)
    }
  }
  hide(tree.nodes)
  const grouped = (tree) => {
    if (!groups) return tree
    const place = (all) => all.map((node) => {
      const groupId = groups.find(({ projects }) => projects.includes(node.key))?.id
      return { ...node, ...(groupId ? { groupId } : {}), children: place(node.children) }
    })
    return { nodes: place(tree.nodes), groups: groups.map(({ projects, ...group }) => group) }
  }
  const script = await bundle('src', 'panel', 'main.ts')
  const colors = Object.entries(COLORS[theme]).map(([name, value]) => `--orca-${name}:${value}`).join(';')
  const head = readFileSync(join(ROOT, 'src', 'panel', 'index.html'), 'utf8').replace('./main.ts', './main.js')
  const html = `<!doctype html><html class="${theme}" style="${colors};--orca-radius:.625rem"><head><meta charset="utf-8">${head}</head><body></body></html>`

  const browser = await chromium.launch({ executablePath: findChromium() })
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale, ...context })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.stack ?? String(error)))
    await page.route(`${URL_ROOT}**`, (route) =>
      route.request().url().endsWith('main.js')
        ? route.fulfill({ contentType: 'text/javascript', body: script })
        : route.fulfill({ contentType: 'text/html', body: html })
    )
    const defaults = { 'tree.load': tree, 'tree.status': tree, 'tabs.load': {}, 'agents.text': { texts: {}, agents: [] }, 'agents.installed': [], 'theme.get': SIDEBAR, 'workspace.menuState': demoMenuState() }
    const answers = { ...defaults, ...replies }
    for (const name of ['tree.load', 'tree.status']) answers[name] = grouped(answers[name])
    await page.addInitScript(standInHost, { replies: answers, storage })
    await page.goto(URL_ROOT)
    await page.locator('.row').first().waitFor({ timeout: 10_000 }).catch((error) => {
      throw new Error([...errors, error.message].join('\n'))
    })
    return { page, errors, close: () => browser.close() }
  } catch (error) {
    await browser.close()
    throw error
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const [shot, theme = 'dark'] = process.argv.slice(2)
  const { page, errors, close } = await openPanel({ theme })
  console.log((await page.locator('.row').allInnerTexts()).map((text) => text.replace(/\s*\n\s*/g, ' | ')).join('\n'))
  if (shot) await page.screenshot({ path: shot })
  await close()
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
}
