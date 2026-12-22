import { assert, test } from 'orca/testing'
import { fileTypeIcon } from './file-type-icons'

test('a file gets the icon of its name, else of its extension, else the plain one', () => {
  const names = ['README.md', 'package.json', 'a.json', '.env.local', 'Dockerfile.dev', 'a.tar.gz', 'a.ts', '.ts', 'a.constructor']
  assert.deepEqual(names.map(fileTypeIcon), ['fileText', 'fileBox', 'fileBraces', 'fileLock', 'fileCog', 'fileArchive', 'fileCode', 'file', 'file'])
})
