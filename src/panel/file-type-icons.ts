// Orca's icon for a file by its name, drawn when no icon theme gives one. Copied from `FileTypeIcon`
// in the 1.4.317 renderer bundle.
import type { IconName } from './icons'

const BY_EXTENSION: Partial<Record<IconName, string>> = {
  fileArchive: '7z br bz2 dmg gz iso rar tar tar.bz2 tar.gz tar.xz tbz2 tgz txz xz zip',
  fileMusic: 'aac flac m4a mp3 ogg opus wav',
  file3d: 'fbx glb gltf obj stl',
  fileBox: 'blend',
  fileText: 'adoc doc docx log md mdx pdf qmd rmarkdown rmd rst rtf tex txt',
  fileImage: 'ai avif bmp eps gif heic ico jpeg jpg png psd svg tif tiff webp',
  fileKey: 'asc cer crt gpg key pem pub',
  fileCode: 'astro c cc cjs clj cpp cs cts cxx dart erl ex exs fs fsx go h hpp hrl hs htm html java js jsx kt kts lua mjs mts nim php pl pm py r rb rs scala sol svelte swift ts tsx vb vue xhtml xml zig',
  filePlay: 'avi m4v mkv mov mp4 mpeg mpg webm',
  fileTerminal: 'bash bat cmd fish nu ps1 sh zsh',
  fileSliders: 'cfg conf hcl ini properties tf tfvars toml yaml yml',
  fileStyle: 'css eot less otf sass scss ttf woff woff2',
  fileSheet: 'csv ods tsv xls xlsx',
  database: 'db duckdb prisma sql sqlite sqlite3',
  fileDiff: 'diff patch',
  fileBraces: 'gql graphql json json5 jsonc proto',
  fileCog: 'gradle',
  fileChart: 'ipynb mmd ppt pptx',
  fileLock: 'lock p12 pfx'
}

const BY_NAME: Partial<Record<IconName, string>> = {
  fileSliders: '.babelrc .dockerignore .editorconfig .eslintrc .eslintrc.cjs .eslintrc.js .eslintrc.yaml .eslintrc.yml .gitattributes .gitignore .npmrc .prettierrc .prettierrc.yaml .prettierrc.yml components.json postcss.config.cjs postcss.config.js postcss.config.mjs postcss.config.ts tailwind.config.cjs tailwind.config.js tailwind.config.mjs tailwind.config.ts tsconfig.json vite.config.js vite.config.mjs vite.config.ts vitest.config.js vitest.config.mjs vitest.config.ts',
  fileBraces: '.eslintrc.json .prettierrc.json',
  fileText: 'agents.md authors changelog changelog.md contributing contributing.md readme readme.md todo',
  fileBox: 'bun.lock bun.lockb cargo.lock cargo.toml composer.json composer.lock gemfile go.mod go.sum package-lock.json package.json pipfile pnpm-lock.yaml pnpm-workspace.yaml poetry.lock pom.xml pyproject.toml requirements-dev.txt requirements.txt yarn.lock',
  fileCog: 'cmakelists.txt dockerfile meson.build settings.gradle settings.gradle.kts',
  fileKey: 'codeowners copying license notice',
  fileTerminal: 'makefile',
  fileLock: 'security security.md'
}

const lookup = (table: Partial<Record<IconName, string>>): ReadonlyMap<string, IconName> =>
  new Map(Object.entries(table).flatMap(([icon, keys]) => keys.split(' ').map((key) => [key, icon as IconName] as const)))

const EXTENSIONS = lookup(BY_EXTENSION)
const NAMES = lookup(BY_NAME)

export function fileTypeIcon(fileName: string): IconName {
  const name = fileName.toLowerCase()
  const named = NAMES.get(name)
  if (named) return named
  if (name === '.env' || name.startsWith('.env.')) return 'fileLock'
  if (name.startsWith('dockerfile.')) return 'fileCog'
  if (name.startsWith('makefile.')) return 'fileTerminal'
  const compound = ['tar.bz2', 'tar.gz', 'tar.xz'].find((ext) => name.endsWith(`.${ext}`))
  const dot = name.lastIndexOf('.')
  return EXTENSIONS.get(compound ?? (dot > 0 ? name.slice(dot + 1) : '')) ?? 'file'
}
