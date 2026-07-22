import { BUILTIN_SKILLS, buildSkillSystemPrompt } from '@shared/skills'
import { assertValidSkillOutput } from '@shared/skill-output'
import { secretSaveSchema, settingsSaveSchema } from '@shared/schemas'
import type {
  AppBootstrap,
  Artifact,
  ChatActivityPhase,
  ChatMessage,
  ChatRequest,
  ChatSession,
  ChatStreamEvent,
  Citation,
  ImportProgressEvent,
  KnowledgeBase,
  PublicSettings,
  TestConnectionResult,
  ToolCallEvent,
  ToolConnectionState,
  ToolDefinition
} from '@shared/types'
import type { DeskMindAPI } from '../../../preload/api'
import { streamWebChat, testWebChatConnection, type WebChatMessage } from './web-chat-provider'

const MOCK_STORAGE_KEY = 'kivo:mock-data:v2'

const uid = (): string => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (char) =>
    (Number(char) ^ (Math.random() * 16) >> (Number(char) / 4)).toString(16)
  )
}

const now = Date.now()

const defaultSettings: PublicSettings = {
  chat: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasApiKey: false },
  embedding: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'text-embedding-v4', hasApiKey: false },
  temperature: 0.3,
  theme: 'light'
}

const webApiKeys: Record<'chat' | 'embedding', string> = { chat: '', embedding: '' }

const withWebKeyState = (settings: PublicSettings): PublicSettings => ({
  ...settings,
  chat: { ...settings.chat, hasApiKey: Boolean(webApiKeys.chat) },
  embedding: { ...settings.embedding, hasApiKey: Boolean(webApiKeys.embedding) }
})

const migrateLegacyWebDefaults = (settings: PublicSettings): PublicSettings => {
  if (
    settings.chat.baseUrl === 'https://api.openai.com/v1' &&
    settings.chat.model === 'gpt-4o-mini' &&
    !settings.chat.hasApiKey
  ) {
    return { ...settings, chat: { ...defaultSettings.chat } }
  }
  return settings
}

const recoverInterruptedSessions = (sessions: ChatSession[]): ChatSession[] => sessions.map((session) => ({
  ...session,
  messages: session.messages.map((message) => (
    message.status === 'streaming' ? { ...message, status: 'stopped' as const } : message
  ))
}))

const mockTools: ToolDefinition[] = [
  {
    name: 'list_workspace_files',
    description: '列出授权工作区内的文件',
    enabled: true,
    requiresConfirmation: false,
    inputSchema: { relativePath: 'string', maxDepth: 'number' }
  },
  {
    name: 'read_text_file',
    description: '读取授权目录内的文本文件',
    enabled: true,
    requiresConfirmation: false,
    inputSchema: { relativePath: 'string' }
  },
  {
    name: 'save_note',
    description: '保存笔记到 Kivo 成果目录',
    enabled: true,
    requiresConfirmation: true,
    inputSchema: { title: 'string', content: 'string' }
  },
  {
    name: 'get_system_info',
    description: '读取基础系统信息',
    enabled: true,
    requiresConfirmation: false,
    inputSchema: {}
  }
]

const sampleSessions = (): ChatSession[] => {
  const titles = ['RAG 检索优化方案', 'LangChain 工具调用原理', 'MCP 协议详解', '向量数据库选型对比', 'Agent 设计模式总结']
  const todayAt1024 = new Date()
  todayAt1024.setHours(10, 24, 0, 0)
  const offsets = [0, 1, 1, 2, 3]
  return titles.map((title, index) => ({
    id: uid(),
    title,
    createdAt: now - (index + 1) * 86_400_000,
    updatedAt: todayAt1024.getTime() - (offsets[index] ?? index) * 86_400_000,
    mode: 'smart',
    toolsEnabled: true,
    messages: []
  }))
}

export const createDefaultBootstrap = (): AppBootstrap => ({
  settings: defaultSettings,
  sessions: sampleSessions(),
  knowledgeBases: [],
  artifacts: [],
  skills: BUILTIN_SKILLS,
  tools: {
    connected: true,
    serverName: 'kivo-local-tools',
    serverVersion: '0.1.0',
    tools: mockTools
  }
})

export const loadMockBootstrap = (): AppBootstrap => {
  try {
    const value = localStorage.getItem(MOCK_STORAGE_KEY)
    if (!value) {
      const defaults = createDefaultBootstrap()
      return { ...defaults, settings: withWebKeyState(defaults.settings) }
    }
    const parsed = JSON.parse(value) as Partial<AppBootstrap>
    const defaults = createDefaultBootstrap()
    return {
      settings: withWebKeyState(migrateLegacyWebDefaults(parsed.settings ?? defaults.settings)),
      sessions: recoverInterruptedSessions(parsed.sessions ?? defaults.sessions),
      knowledgeBases: parsed.knowledgeBases ?? defaults.knowledgeBases,
      artifacts: parsed.artifacts ?? defaults.artifacts,
      skills: parsed.skills?.length ? parsed.skills : defaults.skills,
      tools: parsed.tools ?? defaults.tools
    }
  } catch {
    const defaults = createDefaultBootstrap()
    return { ...defaults, settings: withWebKeyState(defaults.settings) }
  }
}

export const saveMockBootstrap = (bootstrap: AppBootstrap): void => {
  if (!bridge.isMock) return
  try {
    localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify({
      ...bootstrap,
      settings: {
        ...bootstrap.settings,
        chat: { ...bootstrap.settings.chat, hasApiKey: false },
        embedding: { ...bootstrap.settings.embedding, hasApiKey: false }
      }
    }))
  } catch {
    // The app remains usable when storage is unavailable (for example, private browsing).
  }
}

type ChatListener = (event: ChatStreamEvent) => void
type ProgressListener = (event: ImportProgressEvent) => void

interface PendingMockTool {
  request: ChatRequest
  tool: ToolCallEvent
  emitted: boolean
}

const chatListeners = new Set<ChatListener>()
const progressListeners = new Set<ProgressListener>()
const requestTimers = new Map<string, number[]>()
const activeMockRequests = new Map<string, ChatRequest>()
const pendingTools = new Map<string, PendingMockTool>()
interface ActiveWebRequest {
  request: ChatRequest
  controller: AbortController
  messageId: string
  timedOut: boolean
  timeoutId?: number
}
const activeWebRequests = new Map<string, ActiveWebRequest>()
const WEB_CHAT_IDLE_TIMEOUT_MS = 120_000
const WEB_MOCK_PHASE_HOLD_MS = 600
const WEB_MOCK_TOOL_HOLD_MS = 700
const WEB_MOCK_GENERATING_HOLD_MS = 480
const WEB_MOCK_TOKEN_INTERVAL_MS = 34

const emitChat = (event: ChatStreamEvent): void => chatListeners.forEach((listener) => listener(event))
const emitProgress = (event: ImportProgressEvent): void => progressListeners.forEach((listener) => listener(event))

const armWebRequestTimeout = (state: ActiveWebRequest): void => {
  if (state.timeoutId !== undefined) window.clearTimeout(state.timeoutId)
  state.timeoutId = window.setTimeout(() => {
    if (activeWebRequests.get(state.request.requestId) !== state) return
    state.timedOut = true
    state.controller.abort()
  }, WEB_CHAT_IDLE_TIMEOUT_MS)
}

const cancelWebSessionRequests = (sessionId: string): void => {
  for (const [requestId, state] of activeWebRequests) {
    if (state.request.sessionId !== sessionId) continue
    activeWebRequests.delete(requestId)
    if (state.timeoutId !== undefined) window.clearTimeout(state.timeoutId)
    state.controller.abort()
  }
}

const shouldUseWebChat = (request: ChatRequest): boolean => (
  !request.knowledgeBaseId &&
  request.mode !== 'knowledge' &&
  request.mode !== 'tools' &&
  request.skillId !== 'find-answer'
)

const webSystemPrompt = (request: ChatRequest): string => {
  const skill = BUILTIN_SKILLS.find((item) => item.id === request.skillId)
  const base = '你是 Kivo，面向普通用户的个人 AI 助手。请直接、准确地回答，必要时使用 Markdown；不要声称执行了未提供的工具或读取了未提供的资料。'
  return skill ? `${base}\n\n${buildSkillSystemPrompt(skill)}` : base
}

const webConversationMessages = (request: ChatRequest): WebChatMessage[] => {
  const session = loadMockBootstrap().sessions.find((item) => item.id === request.sessionId)
  const history = (session?.messages ?? [])
    .filter((message) => (
      (message.role === 'user' || message.role === 'assistant') &&
      message.status !== 'error' &&
      message.content.trim()
    ))
    .slice(-30)
    .map((message): WebChatMessage => ({ role: message.role as 'user' | 'assistant', content: message.content }))

  if (history.at(-1)?.role !== 'user' || history.at(-1)?.content !== request.content) {
    history.push({ role: 'user', content: request.content })
  }
  return [{ role: 'system', content: webSystemPrompt(request) }, ...history]
}

const schedule = (requestId: string, callback: () => void, delay: number): void => {
  const timer = window.setTimeout(callback, delay)
  requestTimers.set(requestId, [...(requestTimers.get(requestId) ?? []), timer])
}

const clearRequestTimers = (requestId: string): void => {
  requestTimers.get(requestId)?.forEach((timer) => window.clearTimeout(timer))
  requestTimers.delete(requestId)
}

const isActiveMockRequest = (request: ChatRequest): boolean => {
  const active = activeMockRequests.get(request.requestId)
  return active?.sessionId === request.sessionId
}

const finishMockRequest = (request: ChatRequest): void => {
  clearRequestTimers(request.requestId)
  const active = activeMockRequests.get(request.requestId)
  if (active?.sessionId === request.sessionId) activeMockRequests.delete(request.requestId)
}

const emitMockTool = (state: PendingMockTool, tool: ToolCallEvent): void => {
  state.tool = tool
  state.emitted = true
  emitChat({
    type: 'tool',
    requestId: state.request.requestId,
    sessionId: state.request.sessionId,
    tool
  })
}

const cancelPendingTools = (requestId: string, sessionId: string): void => {
  for (const [toolCallId, state] of pendingTools) {
    if (state.request.requestId !== requestId || state.request.sessionId !== sessionId) continue
    pendingTools.delete(toolCallId)
    if (!state.emitted) continue
    emitMockTool(state, {
      ...state.tool,
      status: 'rejected',
      result: undefined,
      error: '请求已停止，工具未执行',
      finishedAt: Date.now()
    })
  }
}

const emitMockActivity = (request: ChatRequest, phase: ChatActivityPhase): void => {
  emitChat({
    type: 'activity',
    requestId: request.requestId,
    sessionId: request.sessionId,
    phase
  })
}

const beginMockActivity = (request: ChatRequest): number => {
  const readsKnowledge = Boolean(request.knowledgeBaseId) &&
    (request.mode === 'knowledge' || request.mode === 'smart' || Boolean(request.skillId))
  if (readsKnowledge) {
    emitMockActivity(request, 'reading')
    schedule(request.requestId, () => emitMockActivity(request, 'thinking'), WEB_MOCK_PHASE_HOLD_MS)
    return WEB_MOCK_PHASE_HOLD_MS * 2
  }
  emitMockActivity(request, 'thinking')
  return WEB_MOCK_PHASE_HOLD_MS
}

const responseFor = (request: ChatRequest): string => {
  if (request.skillId === 'find-answer') {
    return '## 直接回答\n\n应先确认目标与约束，再以可验证、可追溯的方式推进。\n\n## 关键依据\n\n- 资料强调本地保存和来源追踪。\n- 对资料没有覆盖的信息，不应直接推断。\n\n## 来源\n\n- [来源 1] 示例资料.md'
  }
  if (request.skillId === 'meeting-minutes') {
    return '## 会议概览\n\n本次会议围绕输入中的核心议题展开，时间与参会人待确认。\n\n## 讨论要点\n\n- 已梳理核心议题与背景。\n- 对存在分歧的内容保留待确认标记。\n\n## 决策\n\n1. 优先完成高价值事项。\n2. 下一次会议前同步进展。\n\n## 行动项\n\n| 事项 | 负责人 | 截止时间 |\n| --- | --- | --- |\n| 补充需求细节 | 待确认 | 待确认 |\n| 输出执行计划 | 待确认 | 待确认 |\n\n## 待确认\n\n- 会议日期、参会人和行动项负责人。'
  }
  if (request.skillId === 'summarize-document') {
    return '## 一句话摘要\n\n这份资料围绕核心问题给出了背景、方法与执行建议。\n\n## 核心要点\n\n- 先明确目标和约束，再选择实施路径。\n- 关键结论需要可追溯到原始资料。\n- 建议通过小范围验证降低实施风险。\n\n## 关键数据\n\n- 原始资料未提供可核验的量化数据。\n\n## 待确认事项\n\n- 实施范围、负责人和验收时间。'
  }
  if (request.skillId === 'study-notes') {
    return '## 学习目标\n\n理解主题的核心概念，并能用自己的语言解释。\n\n## 核心概念\n\n1. **输入与上下文**：决定系统可以利用哪些信息。\n2. **推理与工具**：帮助完成查询、计算和受控操作。\n3. **输出验证**：检查答案是否准确且有来源。\n\n## 原理与例子\n\n检索先找到相关片段，再让模型依据片段回答；例如提问项目规范时只引用命中的规范内容。\n\n## 知识卡片\n\n- 正面：为什么需要来源？\n- 背面：便于核验结论并降低幻觉风险。\n\n## 自测问题\n\n- 什么情况下应该使用资料检索？\n- 工具执行前为什么需要确认？'
  }
  if (request.mode === 'tools') {
    return '工具已按受控流程处理。执行状态和参数记录在上方工具卡片中，你可以继续追问或调整要求。'
  }
  if (request.mode === 'knowledge' || request.skillId === 'find-answer') {
    return '根据当前资料，核心结论是：应先确认目标和约束，再以可验证、可追溯的方式推进。\n\n- 资料强调了本地保存和来源追踪。\n- 对资料没有覆盖的信息，不应直接推断。\n\n你可以展开下方的“来源”查看命中片段。'
  }
  return '我已经理解你的问题。这里先给出一个可执行的回答：\n\n1. 明确希望得到的最终结果。\n2. 补充必要的资料或上下文。\n3. 将任务拆成可以验证的小步骤。\n\n你可以继续追问，我会保持上下文并逐步完善答案。'
}

const mockCitation = (): Citation => ({
  id: uid(),
  sourceName: '示例资料.md',
  sourceType: 'file',
  snippet: '资料强调所有关键结论应保留来源，并在执行受控工具前向用户展示参数。',
  score: 0.91,
  chunkIndex: 2
})

const streamMockResponse = (request: ChatRequest, responseOverride?: string): void => {
  if (!isActiveMockRequest(request)) return
  const messageId = uid()
  const response = responseOverride ?? responseFor(request)
  const message: ChatMessage = {
    id: messageId,
    sessionId: request.sessionId,
    role: 'assistant',
    content: '',
    createdAt: Date.now(),
    status: 'streaming',
    requestId: request.requestId,
    skillId: request.skillId
  }
  emitChat({ type: 'start', requestId: request.requestId, sessionId: request.sessionId, message })
  emitMockActivity(request, 'generating')

  const chunks = response.match(/[\s\S]{1,5}/g) ?? [response]
  chunks.forEach((token, index) => {
    schedule(request.requestId, () => {
      emitChat({
        type: 'token',
        requestId: request.requestId,
        sessionId: request.sessionId,
        messageId,
        token
      })
    }, WEB_MOCK_GENERATING_HOLD_MS + index * WEB_MOCK_TOKEN_INTERVAL_MS)
  })
  schedule(request.requestId, () => {
    const citations = request.mode === 'knowledge' || request.skillId === 'find-answer' ? [mockCitation()] : undefined
    emitChat({
      type: 'complete',
      requestId: request.requestId,
      sessionId: request.sessionId,
      message: { ...message, content: response, status: 'complete', citations }
    })
    finishMockRequest(request)
  }, WEB_MOCK_GENERATING_HOLD_MS + chunks.length * WEB_MOCK_TOKEN_INTERVAL_MS + 40)
}

const startMockRequest = (request: ChatRequest): void => {
  activeMockRequests.set(request.requestId, request)
  if ((request.mode === 'knowledge' || request.skillId === 'find-answer') && !request.knowledgeBaseId) {
    schedule(request.requestId, () => {
      if (!isActiveMockRequest(request)) return
      emitChat({
        type: 'error',
        requestId: request.requestId,
        sessionId: request.sessionId,
        error: '资料问答需要先选择知识库'
      })
      finishMockRequest(request)
    }, 0)
    return
  }

  const preludeDelay = beginMockActivity(request)
  if (request.mode !== 'tools') {
    schedule(request.requestId, () => streamMockResponse(request), preludeDelay)
    return
  }

  const isWrite = /保存|写入|笔记/.test(request.content)
  const tool: ToolCallEvent = {
    id: uid(),
    requestId: request.requestId,
    sessionId: request.sessionId,
    toolCallId: uid(),
    toolName: isWrite ? 'save_note' : 'get_system_info',
    args: isWrite
      ? { title: 'Kivo 笔记', content: request.content }
      : {},
    status: isWrite ? 'awaiting-confirmation' : 'running',
    startedAt: Date.now()
  }
  const toolState: PendingMockTool = { request, tool, emitted: false }
  pendingTools.set(tool.toolCallId, toolState)

  schedule(request.requestId, () => {
    const current = pendingTools.get(tool.toolCallId)
    if (current !== toolState || !isActiveMockRequest(request)) return
    emitMockTool(toolState, toolState.tool)
  }, preludeDelay)

  // Side-effect tools stay behind the confirmation gate until the user explicitly
  // allows or rejects them. Read-only tools can continue automatically.
  if (isWrite) return

  schedule(request.requestId, () => {
    const current = pendingTools.get(tool.toolCallId)
    if (current !== toolState || !isActiveMockRequest(request)) return
    emitMockTool(toolState, {
      ...toolState.tool,
      status: 'success',
      result: { platform: navigator.platform },
      finishedAt: Date.now()
    })
    pendingTools.delete(tool.toolCallId)
    streamMockResponse(request)
  }, preludeDelay + WEB_MOCK_TOOL_HOLD_MS)
}

const startWebChatRequest = (request: ChatRequest): void => {
  const controller = new AbortController()
  const messageId = uid()
  const state: ActiveWebRequest = { request, controller, messageId, timedOut: false }
  activeWebRequests.set(request.requestId, state)
  emitMockActivity(request, 'thinking')
  armWebRequestTimeout(state)

  void (async () => {
    const message: ChatMessage = {
      id: messageId,
      sessionId: request.sessionId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      status: 'streaming',
      requestId: request.requestId,
      skillId: request.skillId
    }

    try {
      const settings = loadMockBootstrap().settings
      const apiKey = webApiKeys.chat.trim()
      if (!apiKey) throw new Error('请先在设置中填写聊天模型 API Key')

      emitChat({ type: 'start', requestId: request.requestId, sessionId: request.sessionId, message })
      const content = await streamWebChat({
        config: settings.chat,
        apiKey,
        temperature: settings.temperature,
        messages: webConversationMessages(request),
        signal: controller.signal,
        onOpen: () => {
          if (activeWebRequests.get(request.requestId) !== state) return
          armWebRequestTimeout(state)
          emitMockActivity(request, 'generating')
        },
        onToken: (token) => {
          if (activeWebRequests.get(request.requestId) !== state) return
          armWebRequestTimeout(state)
          emitChat({ type: 'token', requestId: request.requestId, sessionId: request.sessionId, messageId, token })
        }
      })

      if (activeWebRequests.get(request.requestId) !== state) return
      if (request.skillId) assertValidSkillOutput(request.skillId, content)
      emitChat({
        type: 'complete',
        requestId: request.requestId,
        sessionId: request.sessionId,
        message: { ...message, content, status: 'complete' }
      })
    } catch (error) {
      if (activeWebRequests.get(request.requestId) !== state) return
      emitChat({
        type: 'error',
        requestId: request.requestId,
        sessionId: request.sessionId,
        messageId,
        error: state.timedOut
          ? '模型响应超时，请稍后重试'
          : error instanceof Error ? error.message : '模型请求失败'
      })
    } finally {
      if (state.timeoutId !== undefined) window.clearTimeout(state.timeoutId)
      if (activeWebRequests.get(request.requestId) === state) activeWebRequests.delete(request.requestId)
    }
  })()
}

const startBrowserRequest = (request: ChatRequest): void => {
  if (shouldUseWebChat(request)) startWebChatRequest(request)
  else startMockRequest(request)
}

const mockApi: DeskMindAPI = {
  app: {
    bootstrap: async () => loadMockBootstrap(),
    chooseDirectory: async () => '/Users/you/Documents/Kivo Workspace',
    openExternal: async (url) => {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  },
  sessions: {
    create: async (title = '新对话') => ({
      id: uid(),
      title,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mode: 'smart',
      toolsEnabled: true,
      messages: []
    }),
    rename: async (id, title) => ({
      id,
      title,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mode: 'smart',
      toolsEnabled: true,
      messages: []
    }),
    setContext: async (id, patch) => {
      const session = loadMockBootstrap().sessions.find((item) => item.id === id)
      if (!session) throw new Error('会话不存在')
      return {
        ...session,
        ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
        ...(patch.knowledgeBaseId !== undefined
          ? { knowledgeBaseId: patch.knowledgeBaseId ?? undefined }
          : {}),
        updatedAt: Date.now()
      }
    },
    remove: async (id) => {
      cancelWebSessionRequests(id)
    }
  },
  chat: {
    send: async (request) => {
      startBrowserRequest(request)
      return { requestId: request.requestId }
    },
    stop: async (requestId, sessionId) => {
      const webRequest = activeWebRequests.get(requestId)
      if (webRequest?.request.sessionId === sessionId) {
        activeWebRequests.delete(requestId)
        if (webRequest.timeoutId !== undefined) window.clearTimeout(webRequest.timeoutId)
        webRequest.controller.abort()
        emitChat({ type: 'stopped', requestId, sessionId, messageId: webRequest.messageId })
        return
      }
      const request = activeMockRequests.get(requestId)
      if (!request || request.sessionId !== sessionId) return
      clearRequestTimers(requestId)
      cancelPendingTools(requestId, sessionId)
      activeMockRequests.delete(requestId)
      emitChat({ type: 'stopped', requestId, sessionId, messageId: '' })
    },
    regenerate: async (sessionId, _messageId, requestId) => {
      const session = loadMockBootstrap().sessions.find((item) => item.id === sessionId)
      const userMessage = [...(session?.messages ?? [])].reverse().find((message) => message.role === 'user')
      const request: ChatRequest = {
        requestId,
        sessionId,
        content: userMessage?.content ?? '重新生成',
        mode: session?.mode ?? 'smart',
        knowledgeBaseId: session?.knowledgeBaseId,
        skillId: userMessage?.skillId as ChatRequest['skillId']
      }
      startBrowserRequest(request)
      return { requestId }
    },
    onEvent: (callback) => {
      chatListeners.add(callback)
      return () => chatListeners.delete(callback)
    }
  },
  settings: {
    get: async () => withWebKeyState(loadMockBootstrap().settings),
    save: async (settings) => {
      const parsed = settingsSaveSchema.parse(settings)
      const next = withWebKeyState({
        ...parsed,
        chat: { ...parsed.chat, hasApiKey: false },
        embedding: { ...parsed.embedding, hasApiKey: false }
      })
      saveMockBootstrap({ ...loadMockBootstrap(), settings: next })
      return next
    },
    saveApiKey: async (provider, apiKey) => {
      const parsed = secretSaveSchema.parse({ provider, apiKey })
      webApiKeys[parsed.provider] = parsed.apiKey.trim()
      return withWebKeyState(loadMockBootstrap().settings)
    },
    testConnection: async (provider): Promise<TestConnectionResult> => {
      if (provider === 'embedding') {
        return { ok: false, latencyMs: 0, message: 'Web 版暂不支持 Embedding，请使用 Kivo App' }
      }
      const startedAt = performance.now()
      const controller = new AbortController()
      let timedOut = false
      const timeout = window.setTimeout(() => {
        timedOut = true
        controller.abort()
      }, 15_000)
      try {
        const settings = loadMockBootstrap().settings
        const apiKey = webApiKeys.chat.trim()
        if (!apiKey) throw new Error('请先填写聊天模型 API Key 并保存')
        const result = await testWebChatConnection({
          config: settings.chat,
          apiKey,
          temperature: settings.temperature,
          signal: controller.signal
        })
        return { ok: true, latencyMs: result.latencyMs, message: '连接成功' }
      } catch (error) {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - startedAt),
          message: timedOut ? '连接测试超时，请稍后重试' : error instanceof Error ? error.message : '连接失败'
        }
      } finally {
        window.clearTimeout(timeout)
      }
    }
  },
  knowledge: {
    create: async (name) => ({
      id: uid(),
      name,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      chunkCount: 0,
      sources: []
    }),
    rename: async (id, name) => ({ id, name, createdAt: Date.now(), updatedAt: Date.now(), chunkCount: 0, sources: [] }),
    remove: async () => undefined,
    importFiles: async (knowledgeBaseId) => {
      const base = loadMockBootstrap().knowledgeBases.find((item) => item.id === knowledgeBaseId)
      const sourceId = uid()
      ;[12, 34, 61, 82, 100].forEach((progress, index) => {
        window.setTimeout(() => emitProgress({
          knowledgeBaseId,
          sourceId,
          progress,
          stage: progress === 100 ? 'complete' : index < 2 ? 'reading' : 'embedding',
          message: progress === 100 ? '索引完成' : `正在处理 ${progress}%`
        }), index * 170)
      })
      return {
        knowledgeBase: {
          ...(base ?? { id: knowledgeBaseId, name: '我的知识库', createdAt: Date.now(), sources: [] }),
          updatedAt: Date.now(),
          chunkCount: (base?.chunkCount ?? 0) + 6,
          sources: [
            ...(base?.sources ?? []),
            {
              id: sourceId,
              knowledgeBaseId,
              type: 'file',
              name: '本地示例资料.md',
              bytes: 12_480,
              chunkCount: 6,
              status: 'ready',
              importedAt: Date.now()
            }
          ]
        },
        failures: []
      }
    },
    importUrl: async (knowledgeBaseId, url) => {
      const base = loadMockBootstrap().knowledgeBases.find((item) => item.id === knowledgeBaseId)
      const sourceId = uid()
      window.setTimeout(() => emitProgress({ knowledgeBaseId, sourceId, progress: 100, stage: 'complete', message: '网页索引完成' }), 450)
      return {
        ...(base ?? { id: knowledgeBaseId, name: '我的知识库', createdAt: Date.now(), sources: [] }),
        updatedAt: Date.now(),
        chunkCount: (base?.chunkCount ?? 0) + 4,
        sources: [
          ...(base?.sources ?? []),
          {
            id: sourceId,
            knowledgeBaseId,
            type: 'web',
            name: new URL(url).hostname,
            url,
            bytes: 9_200,
            chunkCount: 4,
            status: 'ready',
            importedAt: Date.now()
          }
        ]
      }
    },
    onProgress: (callback) => {
      progressListeners.add(callback)
      return () => progressListeners.delete(callback)
    }
  },
  artifacts: {
    create: async (input) => {
      assertValidSkillOutput(input.skillId, input.content)
      return { id: uid(), ...input, createdAt: Date.now(), updatedAt: Date.now() }
    },
    update: async (id, patch) => {
      const current = loadMockBootstrap().artifacts.find((item) => item.id === id)
      return { ...(current ?? { id, title: '未命名成果', content: '', createdAt: Date.now() }), ...patch, updatedAt: Date.now() }
    },
    remove: async () => undefined,
    export: async (id) => {
      const artifact = loadMockBootstrap().artifacts.find((item) => item.id === id)
      if (!artifact) return undefined
      const blob = new Blob([`# ${artifact.title}\n\n${artifact.content}`], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${artifact.title.replace(/[\\/:*?\"<>|]/g, '_')}.md`
      anchor.click()
      URL.revokeObjectURL(url)
      return anchor.download
    }
  },
  tools: {
    getState: async () => loadMockBootstrap().tools,
    connect: async () => ({ ...loadMockBootstrap().tools, connected: true, error: undefined }),
    reconnect: async () => ({ ...loadMockBootstrap().tools, connected: true, error: undefined }),
    setEnabled: async (name, enabled) => {
      const state = loadMockBootstrap().tools
      return { ...state, tools: state.tools.map((tool) => tool.name === name ? { ...tool, enabled } : tool) }
    },
    confirm: async (requestId, toolCallId, allowed) => {
      const state = pendingTools.get(toolCallId)
      if (
        !state ||
        state.request.requestId !== requestId ||
        !state.emitted ||
        state.tool.status !== 'awaiting-confirmation' ||
        !isActiveMockRequest(state.request)
      ) return

      if (!allowed) {
        emitMockTool(state, {
          ...state.tool,
          status: 'rejected',
          result: undefined,
          error: '用户已拒绝执行',
          finishedAt: Date.now()
        })
        pendingTools.delete(toolCallId)
        streamMockResponse(state.request, '工具 `save_note` 未执行：你拒绝了本次保存操作。笔记内容没有写入任何位置。')
        return
      }

      emitMockTool(state, {
        ...state.tool,
        status: 'running',
        error: undefined,
        startedAt: Date.now()
      })
      schedule(requestId, () => {
        const current = pendingTools.get(toolCallId)
        if (current !== state || state.tool.status !== 'running' || !isActiveMockRequest(state.request)) return
        emitMockTool(state, {
          ...state.tool,
          status: 'success',
          result: { saved: true, path: '成果/Kivo 笔记.md' },
          error: undefined,
          finishedAt: Date.now()
        })
        pendingTools.delete(toolCallId)
        streamMockResponse(state.request, '已完成 `save_note` 工具调用，笔记已保存到 Kivo 成果目录。你可以继续追问或调整内容。')
      }, WEB_MOCK_TOOL_HOLD_MS)
    }
  }
}

const nativeApi = typeof window !== 'undefined' ? window.deskMind : undefined

export const bridge: DeskMindAPI & { isMock: boolean; isWeb: boolean } = {
  ...(nativeApi ?? mockApi),
  isMock: !nativeApi,
  isWeb: !nativeApi
}

export { uid }
