import type { BaseMessage } from '@langchain/core/messages'
import type { ChatOpenAI } from '@langchain/openai'
import { BUILTIN_SKILLS } from '../../shared/skills'
import type { TestConnectionResult } from '../../shared/types'

export type ProviderMessageRole = 'system' | 'user' | 'assistant' | 'tool'

export interface ProviderMessage {
  role: ProviderMessageRole
  content: string
}

export interface ProviderStreamInput {
  messages: ProviderMessage[]
  signal: AbortSignal
}

export interface ChatProvider {
  readonly kind: 'langchain-openai' | 'mock'
  stream(input: ProviderStreamInput): AsyncIterable<string>
  testConnection(signal?: AbortSignal): Promise<TestConnectionResult>
}

export interface ProviderRuntimeConfig {
  baseUrl: string
  model: string
  apiKey: string
  temperature: number
}

export interface MockProviderOptions {
  response?: string
  responseFactory?: (messages: ProviderMessage[]) => string | Promise<string>
  chunkSize?: number
  delayMs?: number
}

export function createAbortError(): Error {
  const error = new Error('生成已停止')
  error.name = 'AbortError'
  return error
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError()
}

async function abortableDelay(delayMs: number, signal: AbortSignal): Promise<void> {
  assertNotAborted(signal)
  if (delayMs <= 0) return
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, delayMs)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(createAbortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function defaultMockResponse(messages: ProviderMessage[]): string {
  const question = [...messages].reverse().find((message) => message.role === 'user')?.content ?? '你的问题'
  const skill = BUILTIN_SKILLS.find((candidate) =>
    messages.some((message) => message.role === 'system' && message.content.includes(`快捷任务：${candidate.name}`))
  )
  if (skill) {
    return [
      '当前未配置聊天模型 API Key，Kivo 正在使用本地演示模式。',
      '',
      ...skill.outputSections.flatMap((section) => [
        `## ${section}`,
        section === '来源'
          ? '- [来源 1] 当前知识库命中资料'
          : `已根据“${question}”生成该章节的演示内容。`,
        ''
      ])
    ].join('\n').trim()
  }
  return [
    '当前未配置聊天模型 API Key，Kivo 正在使用本地演示模式。',
    '',
    `你刚才的问题是：“${question}”`,
    '',
    '配置模型后，这里会返回真实的流式回答；会话、资料和成果仍会保存在本机。'
  ].join('\n')
}

export class MockProvider implements ChatProvider {
  readonly kind = 'mock' as const
  private readonly responseFactory: (messages: ProviderMessage[]) => string | Promise<string>
  private readonly chunkSize: number
  private readonly delayMs: number

  constructor(options: MockProviderOptions = {}) {
    this.responseFactory =
      options.responseFactory ?? (() => options.response ?? defaultMockResponse([]))
    if (!options.response && !options.responseFactory) {
      this.responseFactory = defaultMockResponse
    }
    this.chunkSize = Math.max(1, Math.floor(options.chunkSize ?? 8))
    this.delayMs = Math.max(0, Math.floor(options.delayMs ?? 18))
  }

  async *stream(input: ProviderStreamInput): AsyncIterable<string> {
    assertNotAborted(input.signal)
    const response = await this.responseFactory(input.messages)
    for (let index = 0; index < response.length; index += this.chunkSize) {
      await abortableDelay(this.delayMs, input.signal)
      assertNotAborted(input.signal)
      yield response.slice(index, index + this.chunkSize)
    }
  }

  async testConnection(signal?: AbortSignal): Promise<TestConnectionResult> {
    const startedAt = Date.now()
    assertNotAborted(signal)
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      message: '本地演示模式可用；配置 API Key 后可测试真实模型连接'
    }
  }
}

async function toLangChainMessages(messages: ProviderMessage[]): Promise<BaseMessage[]> {
  const { AIMessage, HumanMessage, SystemMessage } = await import('@langchain/core/messages')
  return messages.map((message) => {
    switch (message.role) {
      case 'system':
        return new SystemMessage(message.content)
      case 'assistant':
        return new AIMessage(message.content)
      case 'tool':
        return new HumanMessage(`[工具结果]\n${message.content}`)
      default:
        return new HumanMessage(message.content)
    }
  })
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (typeof part === 'string') return part
      if (!part || typeof part !== 'object') return ''
      const text = (part as { text?: unknown }).text
      return typeof text === 'string' ? text : ''
    })
    .join('')
}

export class LangChainChatProvider implements ChatProvider {
  readonly kind = 'langchain-openai' as const
  private readonly config: ProviderRuntimeConfig
  private modelPromise?: Promise<ChatOpenAI>

  constructor(config: ProviderRuntimeConfig) {
    if (!config.apiKey.trim()) throw new Error('聊天模型 API Key 未配置')
    if (!config.model.trim()) throw new Error('聊天模型名称未配置')
    this.config = { ...config }
  }

  private getModel(): Promise<ChatOpenAI> {
    this.modelPromise ??= import('@langchain/openai').then(({ ChatOpenAI }) => new ChatOpenAI({
      apiKey: this.config.apiKey,
      model: this.config.model,
      temperature: this.config.temperature,
      streaming: true,
      configuration: this.config.baseUrl ? { baseURL: this.config.baseUrl } : undefined
    }))
    return this.modelPromise
  }

  async *stream(input: ProviderStreamInput): AsyncIterable<string> {
    assertNotAborted(input.signal)
    const [model, messages] = await Promise.all([
      this.getModel(),
      toLangChainMessages(input.messages)
    ])
    assertNotAborted(input.signal)
    const output = await model.stream(messages, {
      signal: input.signal
    })
    for await (const chunk of output) {
      assertNotAborted(input.signal)
      const token = contentToText(chunk.content)
      if (token) yield token
    }
  }

  async testConnection(signal?: AbortSignal): Promise<TestConnectionResult> {
    const startedAt = Date.now()
    try {
      assertNotAborted(signal)
      const [model, messages] = await Promise.all([
        this.getModel(),
        toLangChainMessages([{ role: 'user', content: 'Reply with OK.' }])
      ])
      assertNotAborted(signal)
      await model.invoke(messages, { signal })
      return {
        ok: true,
        latencyMs: Date.now() - startedAt,
        message: '聊天模型连接成功'
      }
    } catch (error) {
      if (isAbortError(error)) throw error
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        message: error instanceof Error ? error.message : '聊天模型连接失败'
      }
    }
  }
}

export function createChatProvider(config: ProviderRuntimeConfig): ChatProvider {
  return config.apiKey.trim() ? new LangChainChatProvider(config) : new MockProvider()
}

async function awaitWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  assertNotAborted(signal)
  if (!signal) return promise
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(createAbortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

export async function testEmbeddingProviderConnection(
  config: ProviderRuntimeConfig,
  signal?: AbortSignal
): Promise<TestConnectionResult> {
  const startedAt = Date.now()
  if (!config.apiKey.trim()) {
    return {
      ok: false,
      latencyMs: 0,
      message: '请先配置 Embedding API Key'
    }
  }
  if (!config.model.trim()) {
    return {
      ok: false,
      latencyMs: 0,
      message: '请先配置 Embedding 模型名称'
    }
  }

  try {
    const { OpenAIEmbeddings } = await import('@langchain/openai')
    assertNotAborted(signal)
    const embeddings = new OpenAIEmbeddings({
      apiKey: config.apiKey,
      model: config.model,
      configuration: config.baseUrl ? { baseURL: config.baseUrl } : undefined
    })
    const vector = await awaitWithAbort(embeddings.embedQuery('Kivo connection test'), signal)
    if (!Array.isArray(vector) || vector.length === 0) throw new Error('Embedding 服务返回了空向量')
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      message: `Embedding 模型连接成功（${vector.length} 维）`
    }
  } catch (error) {
    if (isAbortError(error)) throw error
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : 'Embedding 模型连接失败'
    }
  }
}
