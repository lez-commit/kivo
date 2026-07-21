import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertReadableTextFile,
  resolveInsideRoot
} from '../src/mcp-server/security'

const temporaryDirectories: string[] = []

async function makeTemporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('MCP path security', () => {
  it('rejects traversal and absolute paths outside the authorized root', async () => {
    const parent = await makeTemporaryDirectory('kivo-mcp-traversal-')
    const root = join(parent, 'root')
    const outside = join(parent, 'outside.txt')
    await mkdir(root)
    await writeFile(outside, 'private')

    await expect(resolveInsideRoot(root, '../outside.txt')).rejects.toThrow('路径超出授权目录')
    await expect(resolveInsideRoot(root, outside)).rejects.toThrow('路径超出授权目录')
  })

  it('rejects a symlink whose real target escapes the authorized root', async () => {
    const parent = await makeTemporaryDirectory('kivo-mcp-symlink-')
    const root = join(parent, 'root')
    const outside = join(parent, 'outside.txt')
    await mkdir(root)
    await writeFile(outside, 'private')
    await symlink(outside, join(root, 'linked.txt'))

    await expect(resolveInsideRoot(root, 'linked.txt')).rejects.toThrow('符号链接指向授权目录之外')
  })

  it('allows only Markdown and text files', async () => {
    const root = await makeTemporaryDirectory('kivo-mcp-extension-')
    await writeFile(join(root, 'note.md'), '# note')
    await writeFile(join(root, 'data.json'), '{}')

    await expect(assertReadableTextFile(root, 'note.md')).resolves.toBe(await realpath(join(root, 'note.md')))
    await expect(assertReadableTextFile(root, 'data.json')).rejects.toThrow('只允许读取 .md 和 .txt 文件')
  })

  it('rejects text files larger than 2 MB', async () => {
    const root = await makeTemporaryDirectory('kivo-mcp-size-')
    await writeFile(join(root, 'large.txt'), Buffer.alloc(2 * 1024 * 1024 + 1, 0x61))

    await expect(assertReadableTextFile(root, 'large.txt')).rejects.toThrow('文件超过 2 MB 限制')
  })
})
