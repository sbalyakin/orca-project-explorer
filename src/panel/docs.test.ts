import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { SETTING_TITLES } from './display'

declare module 'node:fs/promises' {
  export function readdir(path: string, options?: { recursive: boolean }): Promise<string[]>
}

const ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname)
const read = (file: string) => readFile(join(ROOT, file), 'utf8')

/** This repo's paths in inline code and code blocks. One inside a longer path (`~/…/orca/docs/a.md`) is another project's; `<`, `*` and `…` mark a placeholder. */
function repoPaths(markdown: string): string[] {
  const code = markdown.match(/^[ \t]*```.*?^[ \t]*```|`[^`\n]+`/gms) ?? []
  return code.flatMap((span) => span.match(/(?<![\w./~-])(?:src|docs|scripts)\/[^\s`'",;:()]*/g) ?? []).filter((path) => !/[<*…]/.test(path))
}

// A setting added to the Display options window must be described for the next agent; `SETTING_TITLES` lists them all.
test('the docs have a heading for every Display options setting', async () => {
  const docs = (await read('docs/display-options.md')) + (await read('docs/details.md'))
  for (const title of Object.values(SETTING_TITLES)) {
    assert.ok(docs.includes(`## \`${title}\`\n`), `docs/display-options.md and docs/details.md have no "## \`${title}\`" heading`)
  }
})

test('repoPaths finds this repo\'s paths in code and skips placeholders and other projects', () => {
  const text = 'src/prose.ts `src/a.ts` `run scripts/b.sh <x>` `docs/<topic>.md` `docs/*.md` `~/orca/docs/c.md`\n```sh\nscripts/d.sh  # note\n```\n`docs/e/`'
  assert.deepEqual(repoPaths(text), ['src/a.ts', 'scripts/b.sh', 'scripts/d.sh', 'docs/e/'])
  assert.deepEqual(repoPaths('- x\n  ```sh\n  scripts/gone.sh\n  ```'), ['scripts/gone.sh'])
})

test('every path of this repo named in AGENTS.md, README.md and docs/ exists', async () => {
  const docs = (await readdir(join(ROOT, 'docs'), { recursive: true })).filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)
  assert.ok(docs.includes('docs/agents/domain.md'), 'docs/agents/ was not read')
  const missing: string[] = []
  for (const file of ['AGENTS.md', 'README.md', ...docs]) {
    for (const path of repoPaths(await read(file))) if (!existsSync(join(ROOT, path))) missing.push(`${file} names ${path}`)
  }
  assert.ok(missing.length === 0, `these paths do not exist (docs/writing.md says how to name a path in Orca's checkout):\n${missing.join('\n')}`)
})

test('every file directly in docs/ is at most 8192 bytes', async () => {
  const names = (await readdir(join(ROOT, 'docs'))).filter((name) => name.endsWith('.md'))
  assert.ok(names.length > 0, 'docs/ was not read')
  for (const name of names) {
    const size = (await readFile(join(ROOT, 'docs', name))).length
    assert.ok(size <= 8192, `docs/${name} is ${size} bytes, over 8192: split it by section (docs/writing.md)`)
  }
})
