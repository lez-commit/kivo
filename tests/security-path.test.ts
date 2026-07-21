import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  resolveExistingWithinRoot,
  resolveNewPathWithinRoot
} from '../src/main/security/path-guard'

const temporaryDirectories: string[] = []

async function makeTemporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('path guard', () => {
  it('accepts a real file below the authorized root', async () => {
    const root = await makeTemporaryDirectory('kivo-path-root-')
    const nested = join(root, 'notes')
    await mkdir(nested)
    const file = join(nested, 'one.md')
    await writeFile(file, '# note')

    await expect(resolveExistingWithinRoot(root, 'notes/one.md')).resolves.toBe(await realpath(file))
  })

  it('rejects traversal and absolute paths outside the root', async () => {
    const parent = await makeTemporaryDirectory('kivo-path-parent-')
    const root = join(parent, 'root')
    await mkdir(root)
    const outside = join(parent, 'secret.txt')
    await writeFile(outside, 'secret')

    for (const candidate of ['../secret.txt', outside]) {
      await expect(resolveExistingWithinRoot(root, candidate)).rejects.toMatchObject({
        code: 'PATH_OUTSIDE_ROOT'
      })
    }
  })

  it('rejects a symlink whose real target escapes the root', async () => {
    const parent = await makeTemporaryDirectory('kivo-path-link-')
    const root = join(parent, 'root')
    await mkdir(root)
    const outside = join(parent, 'secret.txt')
    await writeFile(outside, 'secret')
    await symlink(outside, join(root, 'shortcut.txt'))

    await expect(resolveExistingWithinRoot(root, 'shortcut.txt')).rejects.toMatchObject({
      code: 'PATH_OUTSIDE_ROOT'
    })
  })

  it('validates the real parent before allowing a new destination', async () => {
    const parent = await makeTemporaryDirectory('kivo-write-link-')
    const root = join(parent, 'root')
    const outside = join(parent, 'outside')
    await Promise.all([mkdir(root), mkdir(outside)])
    await symlink(outside, join(root, 'linked-directory'))

    await expect(resolveNewPathWithinRoot(root, 'linked-directory/note.md')).rejects.toMatchObject({
      code: 'PATH_OUTSIDE_ROOT'
    })
    await expect(resolveNewPathWithinRoot(root, 'safe-note.md')).resolves.toBe(join(await realpath(root), 'safe-note.md'))
  })
})
