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

  it('only changes the authorized root through the main-process-only setter', () => {
    const storage = new MemorySettingsStorage()
    const service = new SettingsService({ storage, safeStorage: fakeSafeStorage })

    service.setAuthorizedRoot('/tmp/kivo-authorized')
    service.saveSettings({
      chat: { baseUrl: 'https://api.example.com/v1', model: 'chat-model' },
      embedding: { baseUrl: 'https://embed.example.com/v1', model: 'embed-model' },
      temperature: 0.2,
      theme: 'light'
    })

    expect(service.getPublicSettings().authorizedRoot).toBe('/tmp/kivo-authorized')
    expect(() => service.saveSettings({
      chat: { baseUrl: '', model: '' },
      embedding: { baseUrl: '', model: '' },
      temperature: 0.2,
      theme: 'light',
      authorizedRoot: '/tmp/renderer-injected'
    })).toThrow()
  })

  it('persists tool enablement independently across service reconstruction', () => {
    const storage = new MemorySettingsStorage()
    const first = new SettingsService({ storage, safeStorage: fakeSafeStorage })

    first.setToolEnabled({ name: 'read_text_file', enabled: false })
    first.setToolEnabled({ name: 'save_note', enabled: false })
    first.saveSettings({
      chat: { baseUrl: 'https://api.example.com/v1', model: 'chat-model' },
      embedding: { baseUrl: 'https://embed.example.com/v1', model: 'embed-model' },
      temperature: 0.2,
      theme: 'dark'
    })

    const restored = new SettingsService({ storage, safeStorage: fakeSafeStorage })
    expect(restored.getToolEnabledPreferences()).toEqual({
      read_text_file: false,
      save_note: false
    })
    expect(restored.getPublicSettings()).not.toHaveProperty('toolPreferences')
    expect(() => restored.setToolEnabled({ name: 'run_shell', enabled: true })).toThrow()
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
    const knowledgeBaseId = crypto.randomUUID()
    await first.appendMessage(session.id, {
      id: crypto.randomUUID(),
      sessionId: session.id,
      role: 'user',
      content: '问题',
      status: 'complete',
      createdAt: Date.now()
    })
    await first.setContext(session.id, { mode: 'tools', knowledgeBaseId })

    const restored = new SessionService(filePath)
    expect(await restored.require(session.id)).toMatchObject({
      mode: 'tools',
      knowledgeBaseId,
      messages: [{ content: '问题' }]
    })
    expect((await restored.rename({ id: session.id, title: '重命名会话' })).title).toBe('重命名会话')
    expect(await restored.delete(session.id)).toBe(true)
    expect(await restored.list()).toEqual([])
  })

  it('persists artifact CRUD independently of sessions', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'artifacts.json')
    const service = new ArtifactService(filePath)
    const artifact = await service.create({ title: '普通成果', content: '# 初稿' })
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

  it('emits thinking before generation and enters generating only once for a normal request', async () => {
    const directory = await createTemporaryDirectory()
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const session = await sessions.create()
    const service = new ChatService({
      sessions,
      provider: new MockProvider({ response: '分段回答', chunkSize: 1, delayMs: 0 })
    })
    const requestId = crypto.randomUUID()
    const events: ChatStreamEvent[] = []

    await service.send(
      { requestId, sessionId: session.id, content: '普通问题', mode: 'chat' },
      (event) => events.push(event)
    )

    const phases = events.flatMap((event) => event.type === 'activity' ? [event.phase] : [])
    const firstTokenIndex = events.findIndex((event) => event.type === 'token')
    const generatingIndex = events.findIndex(
      (event) => event.type === 'activity' && event.phase === 'generating'
    )
    expect(phases).toEqual(['thinking', 'generating'])
    expect(phases.filter((phase) => phase === 'generating')).toHaveLength(1)
    expect(generatingIndex).toBeGreaterThan(-1)
    expect(generatingIndex).toBeLessThan(firstTokenIndex)
  })

  it('emits reading around knowledge retrieval before thinking and generation', async () => {
    const directory = await createTemporaryDirectory()
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const knowledgeBaseId = crypto.randomUUID()
    const session = await sessions.create({ knowledgeBaseId })
    const events: ChatStreamEvent[] = []
    const service = new ChatService({
      sessions,
      provider: {
        kind: 'mock',
        async *stream() {
          expect(events.at(-1)).toMatchObject({ type: 'activity', phase: 'thinking' })
          yield '答'
        },
        async testConnection() {
          return { ok: true, latencyMs: 0, message: 'ok' }
        }
      },
      knowledge: {
        retrieve: async () => {
          expect(events.at(-1)).toMatchObject({ type: 'activity', phase: 'reading' })
          return { context: '资料上下文', citations: [] }
        }
      }
    })

    const answer = await service.send(
      {
        requestId: crypto.randomUUID(),
        sessionId: session.id,
        content: '资料问题',
        mode: 'knowledge',
        knowledgeBaseId
      },
      (event) => events.push(event)
    )

    const sequence = events.map((event) =>
      event.type === 'activity' ? `activity:${event.phase}` : event.type
    )
    expect(sequence).toEqual([
      'start',
      'activity:reading',
      'activity:thinking',
      'activity:generating',
      'token',
      'complete'
    ])
    expect(answer).toMatchObject({ content: '答', status: 'complete' })
    expect(answer).not.toHaveProperty('phase')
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

  it('waits for active streams to persist as stopped during shutdown', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'sessions.json')
    const sessions = new SessionService(filePath)
    const session = await sessions.create()
    let releaseFirstToken: (() => void) | undefined
    const firstToken = new Promise<void>((resolve) => {
      releaseFirstToken = resolve
    })
    const provider: ChatProvider = {
      kind: 'mock',
      async *stream({ signal }) {
        yield '部分回答'
        await new Promise<void>((_resolve, reject) => {
          const onAbort = (): void => {
            const error = new Error('生成已停止')
            error.name = 'AbortError'
            reject(error)
          }
          if (signal.aborted) onAbort()
          else signal.addEventListener('abort', onAbort, { once: true })
        })
      },
      async testConnection() {
        return { ok: true, latencyMs: 0, message: 'ok' }
      }
    }
    const service = new ChatService({ sessions, provider })
    const requestId = crypto.randomUUID()
    const sending = service.send(
      { requestId, sessionId: session.id, content: '退出测试', mode: 'chat' },
      (event) => {
        if (event.type === 'token') releaseFirstToken?.()
      }
    )

    await firstToken
    await service.shutdown()
    const answer = await sending

    expect(answer).toMatchObject({ content: '部分回答', status: 'stopped' })
    expect(service.getActiveRequests()).toEqual([])
    const restored = new SessionService(filePath)
    const persisted = await restored.require(session.id)
    expect(persisted.messages.at(-1)).toMatchObject({
      role: 'assistant',
      content: '部分回答',
      status: 'stopped',
      requestId
    })
    expect(persisted.messages.some((message) => message.status === 'streaming')).toBe(false)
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
    const messages = (await sessions.require(session.id)).messages
    expect(messages.map((message) => message.role)).toEqual([
      'user',
      'assistant'
    ])
    expect(messages.map((message) => message.content)).toEqual(['请回答', '重试成功'])
    expect(messages.some((message) => message.status === 'error')).toBe(false)
  })

  it('regenerates an earlier answer with persisted context and truncates every following turn', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'sessions.json')
    const firstSessions = new SessionService(filePath)
    const session = await firstSessions.create()
    const firstChat = new ChatService({
      sessions: firstSessions,
      provider: new MockProvider({ response: '旧回答', delayMs: 0 })
    })

    await firstChat.send({
      requestId: crypto.randomUUID(),
      sessionId: session.id,
      content: '第一问',
      mode: 'chat'
    })
    await firstChat.send({
      requestId: crypto.randomUUID(),
      sessionId: session.id,
      content: '第二问',
      mode: 'chat'
    })

    const before = await firstSessions.require(session.id)
    const firstAnswer = before.messages.find((message) => message.role === 'assistant')
    expect(firstAnswer).toBeDefined()
    const knowledgeBaseId = crypto.randomUUID()
    await firstSessions.setContext(session.id, { mode: 'knowledge', knowledgeBaseId })

    const restoredSessions = new SessionService(filePath)
    let retrievalInput: { knowledgeBaseId: string; query: string; topK: number } | undefined
    const restoredChat = new ChatService({
      sessions: restoredSessions,
      provider: new MockProvider({ response: '基于资料重答', delayMs: 0 }),
      knowledge: {
        retrieve: async (input) => {
          retrievalInput = input
          return { context: '资料上下文', citations: [] }
        }
      }
    })

    await restoredChat.regenerate({
      sessionId: session.id,
      messageId: firstAnswer!.id,
      requestId: crypto.randomUUID()
    })

    const regenerated = await restoredSessions.require(session.id)
    expect(regenerated).toMatchObject({ mode: 'knowledge', knowledgeBaseId })
    expect(retrievalInput).toMatchObject({ knowledgeBaseId, query: '第一问', topK: 4 })
    expect(regenerated.messages.map((message) => [message.role, message.content])).toEqual([
      ['user', '第一问'],
      ['assistant', '基于资料重答']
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
        yield [
          '## 学习目标',
          '理解原子写入。',
          '## 核心概念',
          '临时文件与替换。',
          '## 原理与例子',
          '先写临时文件，再原子替换目标文件。',
          '## 知识卡片',
          '原子替换可以避免半写入状态。',
          '## 自测问题',
          '为什么不能直接覆盖目标文件？'
        ].join('\n\n')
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
