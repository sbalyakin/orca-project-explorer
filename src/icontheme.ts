// File icons of the icon theme chosen in Orca (`pluginIconTheme`), as the data URIs the panel can draw.
// No theme, or anything that cannot be read, gives no icon: the tab keeps the plain file mark.
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { findPluginRoot, PLUGINS_DIR, readJsonFile, readSettings, record, THEME_SLOT, type ReadJson } from './apptheme'

/** The icon of a file by its path, or undefined. */
export type FileIcon = (path: string) => Promise<string | undefined>

const MIME: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png' }

/** A path named by a plugin's data must stay inside the plugin's own folder. */
function inside(root: string, path: unknown): string | null {
  if (typeof path !== 'string') return null
  const file = resolve(root, path)
  return file.startsWith(root + sep) ? file : null
}

/** As Orca matches: the whole name, then ever shorter extensions, then the theme's `file` icon. */
export function iconPath(theme: Record<string, unknown>, path: string): unknown {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const own = (table: unknown, key: string): unknown => {
    const entries = record(table)
    return entries && Object.hasOwn(entries, key) ? entries[key] : undefined
  }
  const parts = name.split('.')
  const extensions = parts.slice(1).map((_, i) => parts.slice(i + 1).join('.'))
  return own(theme.fileNames, name) ?? extensions.map((ext) => own(theme.fileExtensions, ext)).find((icon) => icon !== undefined) ?? own(theme.icons, 'file')
}

async function loadTheme(slot: unknown, pluginsDir: string, readJson: ReadJson): Promise<{ root: string; theme: Record<string, unknown> } | null> {
  const match = typeof slot === 'string' ? THEME_SLOT.exec(slot) : null
  if (!match) return null
  const [, pluginKey, themeId] = match
  const root = await findPluginRoot(pluginsDir, pluginKey, readJson)
  if (!root) return null
  const listed = record(record(await readJson(join(root, 'orca-plugin.json')))?.contributes)?.iconThemes
  const file = inside(root, Array.isArray(listed) ? listed.map(record).find((entry) => entry?.id === themeId)?.path : undefined)
  const theme = file ? record(await readJson(file)) : null
  return theme ? { root, theme } : null
}

/** The theme is loaded once per reader, when a file tab first asks; a failed load is tried again at the next ask. */
export function createFileIcons(
  slot: () => Promise<unknown> = async () => (await readSettings())?.icons,
  pluginsDir: string = join(homedir(), PLUGINS_DIR),
  readJson: ReadJson = readJsonFile,
  readBase64: (file: string) => Promise<string> = async (file) => (await readFile(file)).toString('base64')
): FileIcon {
  let loaded: ReturnType<typeof loadTheme> | undefined
  return async (path) => {
    try {
      const found = await (loaded ??= slot()
        .then((value) => loadTheme(value, pluginsDir, readJson))
        .catch((error: unknown) => {
          loaded = undefined
          throw error
        }))
      const file = found && inside(found.root, iconPath(found.theme, path))
      const mime = file && MIME[file.slice(file.lastIndexOf('.') + 1).toLowerCase()]
      return file && mime ? `data:${mime};base64,${await readBase64(file)}` : undefined
    } catch {
      return undefined
    }
  }
}
