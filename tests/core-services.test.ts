import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatStreamEvent, Citation } from '../src/shared/types'
import { AtomicJsonStore } from '../src/main/services/atomic-json-store'
import { ArtifactService } from '../src/main/services/artifact-service'
import { ChatService } from '../src/main/services/chat-service'
import { MockProvider, type ChatProvider, type ProviderMessage } from '../src/main/services/provider'
import { SessionService } from '../src/main/services/session-service'
import {
  SettingsService,
  type SafeStorageAdapter,
  type SettingsStorage
} from '../src/main/services/settings-service'

const temporaryDirectories: string[] = []

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'kivo-core-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  )
})

class MemorySettingsStorage implements SettingsStorage {
  readonly values = new Map<string, unknown>()

  get<T>(key: string, defaultValue: T): T {
    return (this.values.has(key) ? this.values.get(key) : defaultValue) as T
  }

  set(key: string, value: unknown): void {
    this.values.set(key, structuredClone(value))
  }

  delete(key: string): void {
    this.values.delete(key)
  }
}

const fakeSafeStorage: SafeStorageAdapter = {
  isEncryptionAvailable: () => true,
  encryptString: (plainText) => Buffer.from([...plainText].reverse().join(''), 'utf8'),
  decryptString: (encrypted) => [...encrypted.toString('utf8')].reverse().join('')
}

describe('AtomicJsonStore', () => {
  it('serializes concurrent updates and atomically replaces the JSON file', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'state.json')
    const store = new AtomicJsonStore<{ count: number }>(filePath, {
      defaultValue: { count: 0 },
      parse: (value) => value as { count: number }
    })

    await Promise.all(
      Array.from({ length: 20 }, () =>
        store.update((state) => {
          state.count += 1
        })
      )
    )

    expect(await store.read()).toEqual({ count: 20 })
    expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual({ count: 20 })
    expect((await readdir(directory)).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })
})

describe('SettingsService', () => {
  it('stores encrypted secrets while exposing only hasApiKey to the renderer contract', () => {
    const storage = new MemorySettingsStorage()
    const service = new SettingsService({ storage, safeStorage: fakeSafeStorage })

    service.setApiKey({ provider: 'chat', apiKey: 'sk-sensitive-value' })
    const publicSettings = service.getPublicSettings()
    const encrypted = storage.values.get('secrets.chat')

    expect(publicSettings.chat.hasApiKey).toBe(true)
    expect(publicSettings.chat).not.toHaveProperty('apiKey')
    expect(encrypted).not.toContain('sk-sensitive-value')
    expect(service.getApiKey('chat')).toBe('sk-sensitive-value')
    expect(service.getProviderRuntimeConfig('embedding').apiKey).toBe('')
  })

  it('refuses to persist a key when operating-system encryption is unavailable', () => {
    const storage = new MemorySettingsStorage()
    const service = new SettingsService({
      storage,
      safeStorage: { ...fakeSafeStorage, isEncryptionAvailable: () => false }
    })

    expect(() => service.setApiKey({ provider: 'chat', apiKey: 'secret' })).toThrow('安全存储')
    expect(storage.values.has('secrets.chat')).toBe(false)
  })

  it('tests chat and embedding configurations independently', async () => {
    const service = new SettingsService({
      storage: new MemorySettingsStorage(),
      safeStorage: fakeSafeStorage
    })

    expect((await service.testConnection('chat')).ok).toBe(true)
    await expect(service.testConnection('embedding')).resolves.toMatchObject({
      ok: false,
      message: '请先配置 Embedding API Key'
    })
  })
})

describe('session and artifact persistence', () => {
  it('persists session messages and supports rename/delete after reconstruction', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'sessions.json')
    const first = new SessionService(filePath)
    const session = await first.create({ title: '初始会话', mode: 'knowledge' })
    await first.appendMessage(session.id, {
      id: crypto.randomUUID(),
      sessionId: session.id,
      role: 'user',
      content: '问题',
      status: 'complete',
      createdAt: Date.now()
    })

    const restored = new SessionService(filePath)
    expect((await restored.require(session.id)).messages).toHaveLength(1)
    expect((await restored.rename({ id: session.id, title: '重命名会话' })).title).toBe('重命名会话')
    expect(await restored.delete(session.id)).toBe(true)
    expect(await restored.list()).toEqual([])
  })

  it('persists artifact CRUD independently of sessions', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'artifacts.json')
    const service = new ArtifactService(filePath)
    const artifact = await service.create({ title: '学习笔记', content: '# 初稿', skillId: 'study-notes' })
    await service.update({ id: artifact.id, title: '最终笔记', content: '# 定稿' })

    const restored = new ArtifactService(filePath)
    expect(await restored.get(artifact.id)).toMatchObject({ title: '最终笔记', content: '# 定稿' })
    expect(await restored.delete(artifact.id)).toBe(true)
    expect(await restored.list()).toEqual([])
  })
})

describe('ChatService', () => {
  it('persists continuous rounds and keeps every stream event request-scoped', async () => {
    const directory = await createTemporaryDirectory()
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const session = await sessions.create()
    const provider = new MockProvider({
      responseFactory: (messages) => `回答：${messages.filter((item) => item.role === 'user').at(-1)?.content}`,
      chunkSize: 2,
      delayMs: 0
    })
    const service = new ChatService({ sessions, provider })

    for (const content of ['第一问', '第二问']) {
      const requestId = crypto.randomUUID()
      const events: ChatStreamEvent[] = []
      const answer = await service.send(
        { requestId, sessionId: session.id, content, mode: 'chat' },
        (event) => events.push(event)
      )
      expect(answer.content).toBe(`回答：${content}`)
      expect(events.every((event) => event.requestId === requestId && event.sessionId === session.id)).toBe(true)
      expect(events.map((event) => event.type)).toContain('complete')
    }

    const restored = new SessionService(join(directory, 'sessions.json'))
    expect((await restored.require(session.id)).messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant'
    ])
  })

  it('aborts a stream without emitting completion and persists the partial answer as stopped', async () => {
    const directory = await createTemporaryDirectory()
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const session = await sessions.create()
    const service = new ChatService({
      sessions,
      provider: new MockProvider({ response: '这是一个会被立即停止的长回答', chunkSize: 1, delayMs: 0 })
    })
    const requestId = crypto.randomUUID()
    const events: ChatStreamEvent[] = []
    const answer = await service.send(
      { requestId, sessionId: session.id, content: '停止测试', mode: 'chat' },
      (event) => {
        events.push(event)
        if (event.type === 'token') service.stop({ requestId, sessionId: session.id })
      }
    )

    expect(answer.status).toBe('stopped')
    expect(answer.content).toHaveLength(1)
    expect(events.some((event) => event.type === 'stopped')).toBe(true)
    expect(events.some((event) => event.type === 'complete')).toBe(false)
    expect(service.getActiveRequests()).toEqual([])
  })

  it('retries an errored response without duplicating its user message', async () => {
    const directory = await createTemporaryDirectory()
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const session = await sessions.create()
    let attempts = 0
    const provider: ChatProvider = {
      kind: 'mock',
      async *stream() {
        attempts += 1
        if (attempts === 1) throw new Error('临时服务错误')
        yield '重试成功'
      },
      async testConnection() {
        return { ok: true, latencyMs: 0, message: 'ok' }
      }
    }
    const service = new ChatService({ sessions, provider })

    await expect(
      service.send({
        requestId: crypto.randomUUID(),
        sessionId: session.id,
        content: '请回答',
        mode: 'chat'
      })
    ).rejects.toThrow('临时服务错误')

    const retried = await service.retry({ sessionId: session.id, requestId: crypto.randomUUID() })
    expect(retried.content).toBe('重试成功')
    expect((await sessions.require(session.id)).messages.map((message) => message.role)).toEqual([
      'user',
      'assistant'
    ])
  })

  it('injects versioned skill instructions and Top-4 knowledge citations', async () => {
    const directory = await createTemporaryDirectory()
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const knowledgeBaseId = crypto.randomUUID()
    const session = await sessions.create({ knowledgeBaseId })
    const citation: Citation = {
      id: crypto.randomUUID(),
      sourceName: 'notes.md',
      sourceType: 'file',
      snippet: '原子写入先写临时文件。',
      score: 0.9,
      chunkIndex: 0
    }
    let captured: ProviderMessage[] = []
    const provider: ChatProvider = {
      kind: 'mock',
      async *stream(input) {
        captured = input.messages
        yield '已根据资料生成学习笔记。'
      },
      async testConnection() {
        return { ok: true, latencyMs: 0, message: 'ok' }
      }
    }
    const service = new ChatService({
      sessions,
      provider,
      knowledge: {
        retrieve: async (input) => {
          expect(input.topK).toBe(4)
          return { context: '', citations: [citation] }
        }
      }
    })

    const answer = await service.send({
      requestId: crypto.randomUUID(),
      sessionId: session.id,
      content: '整理成笔记',
      mode: 'knowledge',
      knowledgeBaseId,
      skillId: 'study-notes'
    })

    expect(answer.citations).toEqual([citation])
    expect(captured.filter((message) => message.role === 'system').map((message) => message.content).join('\n'))
      .toContain('模板版本 1.0.0')
    expect(captured.map((message) => message.content).join('\n')).toContain('[来源 1] notes.md')
  })
})
