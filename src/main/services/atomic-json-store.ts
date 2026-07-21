import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

export type JsonValueParser<T> = (value: unknown) => T

export interface AtomicJsonStoreOptions<T> {
  defaultValue: T | (() => T)
  parse?: JsonValueParser<T>
  pretty?: boolean
}

function clone<T>(value: T): T {
  return structuredClone(value)
}

/**
 * A small serialized JSON store that never exposes a partially-written file.
 * All operations are queued so read-modify-write updates cannot lose data inside
 * one application process.
 */
export class AtomicJsonStore<T> {
  private queue: Promise<void> = Promise.resolve()
  private readonly defaultValue: () => T
  private readonly parseValue: JsonValueParser<T>
  private readonly pretty: boolean

  constructor(
    readonly filePath: string,
    options: AtomicJsonStoreOptions<T>
  ) {
    if (typeof options.defaultValue === 'function') {
      this.defaultValue = options.defaultValue as () => T
    } else {
      const defaultValue = options.defaultValue
      this.defaultValue = () => clone(defaultValue)
    }
    this.parseValue = options.parse ?? ((value) => value as T)
    this.pretty = options.pretty ?? true
  }

  read(): Promise<T> {
    return this.enqueue(() => this.readUnlocked())
  }

  write(value: T): Promise<T> {
    return this.enqueue(async () => {
      const parsed = this.parseValue(clone(value))
      await this.writeUnlocked(parsed)
      return clone(parsed)
    })
  }

  update(mutator: (current: T) => T | void | Promise<T | void>): Promise<T> {
    return this.enqueue(async () => {
      const current = await this.readUnlocked()
      const draft = clone(current)
      const result = await mutator(draft)
      const next = this.parseValue(result === undefined ? draft : result)
      await this.writeUnlocked(next)
      return clone(next)
    })
  }

  private enqueue<R>(operation: () => Promise<R>): Promise<R> {
    const result = this.queue.then(operation, operation)
    this.queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  private async readUnlocked(): Promise<T> {
    try {
      const serialized = await readFile(this.filePath, 'utf8')
      return clone(this.parseValue(JSON.parse(serialized) as unknown))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return clone(this.parseValue(this.defaultValue()))
      }
      throw error
    }
  }

  private async writeUnlocked(value: T): Promise<void> {
    const directory = dirname(this.filePath)
    await mkdir(directory, { recursive: true, mode: 0o700 })

    const temporaryPath = join(directory, `.${basename(this.filePath)}.${process.pid}.${randomUUID()}.tmp`)
    const serialized = `${JSON.stringify(value, null, this.pretty ? 2 : undefined)}\n`
    let handle: Awaited<ReturnType<typeof open>> | undefined

    try {
      handle = await open(temporaryPath, 'wx', 0o600)
      await handle.writeFile(serialized, 'utf8')
      await handle.sync()
      await handle.close()
      handle = undefined
      await rename(temporaryPath, this.filePath)
    } catch (error) {
      await handle?.close().catch(() => undefined)
      await unlink(temporaryPath).catch(() => undefined)
      throw error
    }
  }
}
