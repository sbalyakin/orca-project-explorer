import { assert, test } from 'orca/testing'
import { createFileIcons } from './icontheme'

test('a file takes its icon from the chosen theme: by name, by extension, else the plain one; never from outside', async () => {
  const files: Record<string, unknown> = {
    '/p/plugins.lock.json': { plugins: { 'a.pack': { contentHash: 'abc' } } },
    '/p/a.pack/abc/orca-plugin.json': { contributes: { iconThemes: [{ id: 't', path: 'theme.json' }] } },
    '/p/a.pack/abc/theme.json': {
      icons: { file: 'file.svg' },
      fileNames: { 'readme.md': 'readme.svg' },
      fileExtensions: { md: 'md.svg', 'test.ts': 'test.svg', evil: '../../plugins.lock.json' }
    }
  }
  const icons = (slot: unknown) => createFileIcons(async () => slot, '/p', async (path) => files[path], async (file) => file.slice('/p/a.pack/abc/'.length))
  const read = async (path: string) => (await icons('plugin:a.pack/t')(path))?.replace('data:image/svg+xml;base64,', '')
  assert.deepEqual(await Promise.all(['d/README.md', 'a.md', 'a.test.ts', 'a.constructor', 'a.evil'].map(read)), ['readme.svg', 'md.svg', 'test.svg', 'file.svg', undefined])
  assert.equal(await icons(null)('a.md'), undefined)
})
