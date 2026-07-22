import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_WEB_CHAT_RESPONSE_BYTES,
  streamWebChat,
  testWebChatConnection,
  type StreamWebChatInput
} from '../src/renderer/src/lib/web-chat-provider'

const encoder = new TextEncoder()
const apiKey = 'sk-sensitive-browser-key'

function streamResponse(chunks: Array<string | Uint8Array>, headers: Record<string, string> = {}): Response {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk))
      controller.close()
    }
  }), {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8', ...headers }
  })
}

function input(overrides: Partial<StreamWebChatInput> = {}): StreamWebChatInput {
  return {
    config: {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      hasApiKey: false
    },
    apiKey,
    messages: [{ role: 'user', content: '你好' }],
    temperature: 0.3,
    signal: new AbortController().signal,
    onToken: () => undefined,
    ...overrides
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('browser OpenAI-compatible chat provider', () => {
  it('streams split UTF-8 SSE events and calls onOpen before tokens', async () => {
    const calls: string[] = []
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => streamResponse([
      'data: {"choices":[{"delta":{"content":"你',
      '好"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"！"}}]}\n\n',
      'data: [DONE]\n\n'
    ]))
    vi.stubGlobal('fetch', fetchMock)

    const result = await streamWebChat(input({
      onOpen: () => calls.push('open'),
      onToken: (token) => calls.push(token)
    }))

    expect(result).toBe('你好！')
    expect(calls).toEqual(['open', '你好', '！'])
    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions')
    expect(init?.headers).toMatchObject({ Authorization: `Bearer ${apiKey}` })
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: '你好' }],
      temperature: 0.3,
      stream: true
    })
  })

  it.each([
    ['https://api.deepseek.com', 'https://api.deepseek.com/chat/completions'],
    ['https://api.deepseek.com/v1/', 'https://api.deepseek.com/v1/chat/completions'],
    [
      'https://dashscope.aliyuncs.com/compatible-mode/v1',
      'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'
    ]
  ])('allows the supported base URL %s', async (baseUrl, endpoint) => {
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) =>
      streamResponse(['data: [DONE]\n\n']))
    vi.stubGlobal('fetch', fetchMock)

    await streamWebChat(input({ config: { baseUrl, model: 'model', hasApiKey: true } }))

    expect(fetchMock).toHaveBeenCalledWith(endpoint, expect.any(Object))
  })

  it.each([
    'http://api.deepseek.com/v1',
    'https://api.deepseek.com:444/v1',
    'https://api.deepseek.com.evil.test/v1',
    'https://dashscope.aliyuncs.com/compatible-mode/v1/extra',
    'https://api.openai.com/v1'
  ])('rejects an unsupported base URL before sending a request', async (baseUrl) => {
    const fetchMock = vi.fn((_url: string | URL, _init?: RequestInit) => Promise.resolve(streamResponse([])))
    vi.stubGlobal('fetch', fetchMock)

    await expect(streamWebChat(input({
      config: { baseUrl, model: 'model', hasApiKey: true }
    }))).rejects.toThrow(/仅支持/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('validates inputs with Zod before sending a request', async () => {
    const fetchMock = vi.fn((_url: string | URL, _init?: RequestInit) => Promise.resolve(streamResponse([])))
    vi.stubGlobal('fetch', fetchMock)

    await expect(streamWebChat(input({ apiKey: '' }))).rejects.toThrow('请填写聊天模型 API Key')
    await expect(streamWebChat(input({ messages: [] }))).rejects.toThrow('至少需要一条消息')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns a clean status error without exposing the key or response body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: { message: `invalid ${apiKey}` } }),
      { status: 401, headers: { 'content-type': 'application/json' } }
    )))

    let message = ''
    try {
      await streamWebChat(input())
    } catch (error) {
      message = error instanceof Error ? error.message : String(error)
    }

    expect(message).toBe('API Key 无效或已失效，请重新检查')
    expect(message).not.toContain(apiKey)
  })

  it('rejects malformed SSE payloads validated by Zod', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => streamResponse([
      'data: {"unexpected":true}\n\n'
    ])))

    await expect(streamWebChat(input())).rejects.toThrow('模型服务返回了无效的流式数据')
  })

  it('stops reading when the streamed response exceeds the byte limit', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => streamResponse([
      new Uint8Array(MAX_WEB_CHAT_RESPONSE_BYTES + 1)
    ])))

    await expect(streamWebChat(input())).rejects.toThrow('模型响应过大，已停止接收')
  })

  it('honors AbortSignal while dispatching tokens', async () => {
    const controller = new AbortController()
    vi.stubGlobal('fetch', vi.fn(async () => streamResponse([
      'data: {"choices":[{"delta":{"content":"first"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"second"}}]}\n\n'
    ])))

    const promise = streamWebChat(input({
      signal: controller.signal,
      onToken: () => controller.abort()
    }))

    await expect(promise).rejects.toMatchObject({ name: 'AbortError', message: '生成已停止' })
  })

  it('tests a connection with a one-token streamed request', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => streamResponse([
      'data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n'
    ]))
    vi.stubGlobal('fetch', fetchMock)

    const result = await testWebChatConnection({
      config: {
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        model: 'qwen-plus',
        hasApiKey: false
      },
      apiKey
    })

    expect(result.latencyMs).toBeGreaterThanOrEqual(0)
    const [, init] = fetchMock.mock.calls[0] ?? []
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'qwen-plus',
      max_tokens: 1,
      stream: true
    })
  })

  it('validates successful responses before calling onOpen', async () => {
    const onOpen = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })))

    await expect(streamWebChat(input({ onOpen }))).rejects.toThrow(
      '模型服务返回了无法识别的响应格式'
    )
    expect(onOpen).not.toHaveBeenCalled()
  })
})
