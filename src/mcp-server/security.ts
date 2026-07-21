import { mkdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'

export async function getExistingRoot(root: string): Promise<string> {
  await mkdir(root, { recursive: true })
  return realpath(root)
}

export async function resolveInsideRoot(root: string, relativePath: string): Promise<string> {
  const canonicalRoot = await getExistingRoot(root)
  const candidate = path.resolve(canonicalRoot, relativePath)
  if (candidate !== canonicalRoot && !candidate.startsWith(`${canonicalRoot}${path.sep}`)) {
    throw new Error('路径超出授权目录')
  }
  const canonicalCandidate = await realpath(candidate)
  if (canonicalCandidate !== canonicalRoot && !canonicalCandidate.startsWith(`${canonicalRoot}${path.sep}`)) {
    throw new Error('符号链接指向授权目录之外')
  }
  return canonicalCandidate
}

export async function assertReadableTextFile(root: string, relativePath: string): Promise<string> {
  const filePath = await resolveInsideRoot(root, relativePath)
  const fileStat = await stat(filePath)
  if (!fileStat.isFile()) throw new Error('目标不是文件')
  if (fileStat.size > 2 * 1024 * 1024) throw new Error('文件超过 2 MB 限制')
  if (!['.md', '.txt'].includes(path.extname(filePath).toLowerCase())) {
    throw new Error('只允许读取 .md 和 .txt 文件')
  }
  return filePath
}
