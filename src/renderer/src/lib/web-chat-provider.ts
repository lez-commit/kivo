import { z } from 'zod'
import type { ProviderConfig } from '@shared/types'

export const MAX_WEB_CHAT_RESPONSE_BYTES = 4 * 1024 * 1024

export type WebChatMessageRole = 'system' | 'user' | 'assistant'

export interface WebChatMessage {
  role: WebChatMessageRole
  content: string
}

export interface StreamWebChatInput {
  config: ProviderConfig
  apiKey: string
  messages: WebChatMessage[]
  temperature: number
  signal: AbortSignal
  onOpen?: () => void
  onToken: (token: string) => void
}

export interface TestWebChatConnectionInput {
  config: ProviderConfig
  apiKey: string
  temperature?: number
  signal?: AbortSignal
}

const messageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant'], {
    errorMap: () => ({ message: '消息角色无效' })
  }),
  content: z.string({ invalid_type_error: '消息内容无效' })
    .max(100_000, '单条消息内容过长')
    .refine((value) => value.trim().length > 0, '消息内容不能为空')
}).strict()

const configSchema = z.object({
  baseUrl: z.string({ invalid_type_error: '模型 Base URL 无效' })
    .trim()
    .min(1, '请填写模型 Base URL')
    .max(500, '模型 Base URL 过长'),
  model: z.string({ invalid_type_error: '模型名称无效' })
    .trim()
    .min(1, '请填写模型名称')
    .max(120, '模型名称过长'),
  hasApiKey: z.boolean({ invalid_type_error: 'API Key 状态无效' })
}).strict()

const abortSignalSchema = z.custom<AbortSignal>((value) => {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<AbortSignal>
  return typeof candidate.aborted === 'boolean' &&
    typeof candidate.addEventListener === 'function' &&
    typeof candidate.removeEventListener === 'function'
}, '请求取消信号无效')

const onOpenSchema = z.custom<() => void>(
  (value) => typeof value === 'function',
  '响应回调无效'
)

const onTokenSchema = z.custom<(token: string) => void>(
  (value) => typeof value === 'function',
  '流式回调无效'
)

const streamInputSchema = z.object({
  config: configSchema,
  apiKey: z.string({ invalid_type_error: '聊天模型 API Key 无效' })
    .trim()
    .min(1, '请填写聊天模型 API Key')
    .max(1_000, '聊天模型 API Key 过长'),
  messages: z.array(messageSchema, { invalid_type_error: '消息列表无效' })
    .min(1, '至少需要一条消息')
    .max(200, '消息数量过多'),
  temperature: z.number({ invalid_type_error: '温度参数无效' })
    .finite('温度参数无效')
    .min(0, '温度参数不能低于 0')
    .max(2, '温度参数不能高于 2'),
  signal: abortSignalSchema,
  onOpen: onOpenSchema.optional(),
  onToken: onTokenSchema
}).strict()

const connectionInputSchema = z.object({
  config: configSchema,
  apiKey: z.string({ invalid_type_error: '聊天模型 API Key 无效' })
    .trim()
    .min(1, '请填写聊天模型 API Key')
    .max(1_000, '聊天模型 API Key 过长'),
  temperature: z.number({ invalid_type_error: '温度参数无效' })
    .finite('温度参数无效')
    .min(0, '温度参数不能低于 0')
    .max(2, '温度参数不能高于 2')
    .optional(),
  signal: abortSignalSchema.optional()
}).strict()

const streamChoiceSchema = z.object({
  delta: z.object({
    content: z.string().nullable().optional()
  }).passthrough(),
  finish_reason: z.string().nullable().optional()
}).passthrough()

const streamEventSchema = z.union([
  z.object({
    choices: z.array(streamChoiceSchema)
  }).passthrough(),
  z.object({
    error: z.object({
      message: z.string().optional(),
      type: z.string().optional(),
      code: z.union([z.string(), z.number()]).optional()
    }).passthrough()
  }).passthrough()
])

interface ValidatedStreamInput {
  config: z.infer<typeof configSchema>
  apiKey: string
  messages: WebChatMessage[]
  temperature: number
  signal: AbortSignal
  onOpen?: () => void
  onToken: (token: string) => void
}

interface RequestOptions extends ValidatedStreamInput {
  maxTokens?: number
}

function createAbortError(): Error {
  const error = new Error('生成已停止')
  error.name = 'AbortError'
  return error
}

function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw createAbortError()
}

function resolveChatEndpoint(baseUrl: string): string {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    throw new Error('模型 Base URL 无效')
  }

  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash) {
    throw new Error('网页体验仅支持安全的 DeepSeek 或百炼 Base URL')
  }

  const path = url.pathname.replace(/\/+$/, '')
  const isDeepSeek = url.hostname === 'api.deepseek.com' && (path === '' || path === '/v1')
  const isDashScope = url.hostname === 'dashscope.aliyuncs.com' && path === '/compatible-mode/v1'

  if (!isDeepSeek && !isDashScope) {
    throw new Error('网页体验仅支持 DeepSeek 或阿里云百炼兼容接口')
  }

  url.pathname = `${path}/chat/completions`
  return url.href
}

function statusError(status: number): Error {
  if (status === 400 || status === 422) return new Error('模型请求参数无效，请检查模型名称和设置')
  if (status === 401) return new Error('API Key 无效或已失效，请重新检查')
  if (status === 403) return new Error('当前 API Key 没有访问该模型的权限')
  if (status === 404) return new Error('找不到模型服务，请检查 Base URL 和模型名称')
  if (status === 408 || status === 504) return new Error('模型服务响应超时，请稍后重试')
  if (status === 429) return new Error('模型服务请求过于频繁或额度不足，请稍后重试')
  if (status >= 500) return new Error('模型服务暂时不可用，请稍后重试')
  return new Error(`模型请求失败（HTTP ${status}）`)
}

function cleanError(error: unknown): Error {
  if (error instanceof Error && error.name === 'AbortError') return createAbortError()
  if (error instanceof z.ZodError) {
    return new Error(error.issues[0]?.message ?? '模型请求参数无效')
  }
  if (error instanceof TypeError) {
    return new Error('无法连接模型服务，请检查网络、Base URL 或服务端 CORS 设置')
  }
  if (error instanceof Error) {
    const allowedMessages = [
      '模型 Base URL 无效',
      '网页体验仅支持安全的 DeepSeek 或百炼 Base URL',
      '网页体验仅支持 DeepSeek 或阿里云百炼兼容接口',
      '模型服务返回了无法识别的响应格式',
      '模型服务返回了无效的流式数据',
      '模型服务返回错误，请检查模型配置后重试',
      '模型响应过大，已停止接收',
      '处理模型响应时发生错误'
    ]
    if (allowedMessages.includes(error.message) || /^模型请求失败（HTTP \d{3}）$/.test(error.message)) {
      return new Error(error.message)
    }
    if (
      error.message.startsWith('API Key ') ||
      error.message.startsWith('当前 API Key ') ||
      error.message.startsWith('找不到模型服务') ||
      error.message.startsWith('模型请求参数无效') ||
      error.message.startsWith('模型服务响应超时') ||
      error.message.startsWith('模型服务请求过于频繁') ||
      error.message.startsWith('模型服务暂时不可用')
    ) {
      return new Error(error.message)
    }
  }
  return new Error('处理模型响应时发生错误')
}

function extractTokens(payload: string): string[] {
  let decoded: unknown
  try {
    decoded = JSON.parse(payload)
  } catch {
    throw new Error('模型服务返回了无效的流式数据')
  }

  const result = streamEventSchema.safeParse(decoded)
  if (!result.success) throw new Error('模型服务返回了无效的流式数据')
  if ('error' in result.data) throw new Error('模型服务返回错误，请检查模型配置后重试')

  return result.data.choices.flatMap((choice) =>
    typeof choice.delta.content === 'string' && choice.delta.content.length > 0
      ? [choice.delta.content]
      : []
  )
}

async function readEventStream(
  response: Response,
  signal: AbortSignal,
  onToken: (token: string) => void
): Promise<string> {
  const body = response.body
  if (!body) throw new Error('模型服务返回了无法识别的响应格式')

  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let eventData: string[] = []
  let receivedBytes = 0
  let output = ''
  let streamDone = false
  let completed = false

  const dispatchEvent = (): void => {
    if (eventData.length === 0) return
    const data = eventData.join('\n')
    eventData = []
    if (data.trim() === '[DONE]') {
      streamDone = true
      return
    }
    if (data.trim() === '') return
    for (const token of extractTokens(data)) {
      assertNotAborted(signal)
      output += token
      try {
        onToken(token)
      } catch {
        throw new Error('处理模型响应时发生错误')
      }
      assertNotAborted(signal)
    }
  }

  const consumeLines = (flush = false): void => {
    let newlineIndex = buffer.indexOf('\n')
    while (newlineIndex >= 0) {
      const rawLine = buffer.slice(0, newlineIndex)
      buffer = buffer.slice(newlineIndex + 1)
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
      if (line === '') {
        dispatchEvent()
      } else if (line === 'data') {
        eventData.push('')
      } else if (line.startsWith('data:')) {
        const value = line.slice(5)
        eventData.push(value.startsWith(' ') ? value.slice(1) : value)
      }
      if (streamDone) {
        buffer = ''
        return
      }
      newlineIndex = buffer.indexOf('\n')
    }

    if (flush && buffer.length > 0) {
      const line = buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer
      if (line === 'data') eventData.push('')
      if (line.startsWith('data:')) {
        const value = line.slice(5)
        eventData.push(value.startsWith(' ') ? value.slice(1) : value)
      }
      buffer = ''
    }
  }

  const onAbort = (): void => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener('abort', onAbort, { once: true })

  try {
    while (true) {
      assertNotAborted(signal)
      const { done, value } = await reader.read()
      assertNotAborted(signal)
      if (done) break
      receivedBytes += value.byteLength
      if (receivedBytes > MAX_WEB_CHAT_RESPONSE_BYTES) {
        throw new Error('模型响应过大，已停止接收')
      }
      buffer += decoder.decode(value, { stream: true })
      consumeLines()
      if (streamDone) {
        await reader.cancel().catch(() => undefined)
        completed = true
        return output
      }
    }
    buffer += decoder.decode()
    consumeLines(true)
    dispatchEvent()
    completed = true
    return output
  } finally {
    signal.removeEventListener('abort', onAbort)
    if (!completed) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

async function requestWebChat(input: RequestOptions): Promise<string> {
  assertNotAborted(input.signal)
  const endpoint = resolveChatEndpoint(input.config.baseUrl)
  const body = {
    model: input.config.model,
    messages: input.messages,
    temperature: input.temperature,
    stream: true,
    ...(input.maxTokens === undefined ? {} : { max_tokens: input.maxTokens })
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Accept: 'text/event-stream',
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal: input.signal,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer'
  })

  assertNotAborted(input.signal)
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined)
    throw statusError(response.status)
  }

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('text/event-stream')) {
    void response.body?.cancel().catch(() => undefined)
    throw new Error('模型服务返回了无法识别的响应格式')
  }

  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_WEB_CHAT_RESPONSE_BYTES) {
    void response.body?.cancel().catch(() => undefined)
    throw new Error('模型响应过大，已停止接收')
  }
  if (!response.body) throw new Error('模型服务返回了无法识别的响应格式')

  try {
    input.onOpen?.()
  } catch {
    void response.body.cancel().catch(() => undefined)
    throw new Error('处理模型响应时发生错误')
  }
  return readEventStream(response, input.signal, input.onToken)
}

export async function streamWebChat(input: StreamWebChatInput): Promise<string> {
  try {
    const parsed = streamInputSchema.parse(input) as ValidatedStreamInput
    return await requestWebChat(parsed)
  } catch (error) {
    throw cleanError(error)
  }
}

export async function testWebChatConnection(
  input: TestWebChatConnectionInput
): Promise<{ latencyMs: number }> {
  const startedAt = performance.now()
  try {
    const parsed = connectionInputSchema.parse(input)
    const signal = parsed.signal ?? new AbortController().signal
    await requestWebChat({
      ...parsed,
      temperature: parsed.temperature ?? 0,
      signal,
      messages: [{ role: 'user', content: '请只回复 OK。' }],
      onToken: () => undefined,
      maxTokens: 1
    })
    return { latencyMs: Math.max(0, Math.round(performance.now() - startedAt)) }
  } catch (error) {
    throw cleanError(error)
  }
}
