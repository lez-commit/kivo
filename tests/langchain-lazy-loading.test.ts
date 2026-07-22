import { describe, expect, it, vi } from 'vitest'
import { LangChainToolAgentRunner } from '../src/main/agent/tool-agent-runner'
import { createEmbeddingProvider } from '../src/main/knowledge/embedding'
import {
  createChatProvider,
  testEmbeddingProviderConnection
} from '../src/main/services/provider'
import type { ToolRuntimeDependency } from '../src/main/services/chat-service'
import type { ToolDefinition } from '../src/shared/types'

const moduleLoads = vi.hoisted(() => ({ openAI: 0, messages: 0 }))

vi.mock('@langchain/core/messages', () => {
  moduleLoads.messages += 1

  class Message {
    content: unknown

    constructor(value: string | { content: unknown }) {
      this.content = typeof value === 'string' ? value : value.content
    }
  }

  return {
    AIMessage: Message,
    HumanMessage: Message,
    SystemMessage: Message,
    ToolMessage: Message
  }
})

vi.mock('@langchain/openai', () => {
  moduleLoads.openAI += 1

  class ChatOpenAI {
    bindTools(): this {
      return this
    }

    async *stream(): AsyncIterable<{ content: string }> {
      yield { content: 'streamed' }
    }

    async invoke(): Promise<{ content: string; tool_calls: never[] }> {
      return { content: 'invoked', tool_calls: [] }
    }
  }

  class OpenAIEmbeddings {
    async embedDocuments(texts: string[]): Promise<number[][]> {
      return texts.map(() => [1, 0])
    }

    async embedQuery(): Promise<number[]> {
      return [1, 0]
    }
  }

  return { ChatOpenAI, OpenAIEmbeddings }
})

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let result = ''
  for await (const chunk of stream) result += chunk
  return result
}

describe('LangChain runtime loading', () => {
  it('loads heavy provider modules only when a configured provider is actually used', async () => {
    const chat = createChatProvider({
      apiKey: 'test-key',
      baseUrl: 'https://example.com/v1',
      model: 'test-chat',
      temperature: 0
    })
    const embedding = createEmbeddingProvider({
      apiKey: 'test-key',
      baseUrl: 'https://example.com/v1',
      model: 'test-embedding'
    })
    const deterministic = createEmbeddingProvider()
    const offlineChat = createChatProvider({
      apiKey: '', baseUrl: '', model: '', temperature: 0
    })

    await embedding.embedDocuments([])
    await deterministic.embedQuery('本地向量')
    const offlineChatOutput = await collect(offlineChat.stream({
      messages: [{ role: 'user', content: '离线聊天' }],
      signal: new AbortController().signal
    }))
    expect(offlineChatOutput).toContain('本地演示模式')
    await expect(testEmbeddingProviderConnection({
      apiKey: '', baseUrl: '', model: '', temperature: 0
    })).resolves.toMatchObject({ ok: false })

    const definition: ToolDefinition = {
      name: 'get_system_info',
      description: 'system',
      enabled: true,
      requiresConfirmation: false,
      inputSchema: {}
    }
    const runtime: ToolRuntimeDependency = {
      listTools: () => [definition],
      getState: () => ({ connected: true, serverName: 'test', serverVersion: '1', tools: [definition] }),
      callTool: vi.fn(async () => ({ platform: 'darwin' })),
      waitForApproval: vi.fn(async () => true)
    }
    const offlineAgent = new LangChainToolAgentRunner({
      config: () => ({ apiKey: '', baseUrl: '', model: '', temperature: 0 })
    })
    const offlineOutput = await collect(offlineAgent.stream({
      messages: [{ role: 'user', content: '查看系统信息' }],
      requestId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      maxRounds: 6,
      runtime,
      signal: new AbortController().signal,
      onToolEvent: vi.fn()
    }))

    expect(offlineOutput).toContain('darwin')
    expect(moduleLoads).toEqual({ openAI: 0, messages: 0 })

    await expect(embedding.embedQuery('远程向量')).resolves.toEqual([1, 0])
    expect(moduleLoads).toEqual({ openAI: 1, messages: 0 })

    const chatOutput = await collect(chat.stream({
      messages: [{ role: 'user', content: '你好' }],
      signal: new AbortController().signal
    }))
    expect(chatOutput).toBe('streamed')
    expect(moduleLoads).toEqual({ openAI: 1, messages: 1 })
  })
})
