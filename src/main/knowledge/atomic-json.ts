import { randomUUID } from 'node:crypto'
import { open, mkdir, readFile, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { ZodType } from 'zod'

export async function readValidatedJson<T>(filePath: string, schema: ZodType<T>, fallback: T): Promise<T> {
  try {
    const content = await readFile(filePath, 'utf8')
    return schema.parse(JSON.parse(content) as unknown)
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException
    if (nodeError.code === 'ENOENT') {
      return fallback
    }
    throw error
  }
}

/** Writes JSON through a synced temp file, rename, then a best-effort directory sync. */
export async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const directory = dirname(filePath)
  await mkdir(directory, { recursive: true })
  const temporaryPath = join(directory, `.${basename(filePath)}.${randomUUID()}.tmp`)
  let temporaryCreated = false

  try {
    const file = await open(temporaryPath, 'wx', 0o600)
    temporaryCreated = true
    try {
      await file.writeFile(`${JSON.stringify(value)}\n`, 'utf8')
      await file.sync()
    } finally {
      await file.close()
    }

    await rename(temporaryPath, filePath)
    temporaryCreated = false

    try {
      const directoryHandle = await open(directory, 'r')
      try {
        await directoryHandle.sync()
      } finally {
        await directoryHandle.close()
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (!['EINVAL', 'EISDIR', 'ENOTSUP', 'EPERM', 'EACCES'].includes(code ?? '')) {
        throw error
      }
    }
  } finally {
    if (temporaryCreated) {
      await unlink(temporaryPath).catch(() => undefined)
    }
  }
}

