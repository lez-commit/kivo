import { BUILTIN_SKILLS } from '@shared/skills'
import type {
  AppBootstrap,
  Artifact,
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

const MOCK_STORAGE_KEY = 'kivo:mock-data:v1'

const uid = (): string => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (char) =>
    (Number(char) ^ (Math.random() * 16) >> (Number(char) / 4)).toString(16)
  )
}

const now = Date.now()

const defaultSettings: PublicSettings = {
  chat: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', hasApiKey: false },
  embedding: { baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small', hasApiKey: false },
  temperature: 0.3,
  theme: 'light'
}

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
  return titles.map((title, index) => ({
    id: uid(),
    title,
    createdAt: now - (index + 1) * 86_400_000,
    updatedAt: now - index * 72_000_000,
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
    if (!value) return createDefaultBootstrap()
    const parsed = JSON.parse(value) as Partial<AppBootstrap>
    const defaults = createDefaultBootstrap()
    return {
      settings: parsed.settings ?? defaults.settings,
      sessions: parsed.sessions ?? defaults.sessions,
      knowledgeBases: parsed.knowledgeBases ?? defaults.knowledgeBases,
      artifacts: parsed.artifacts ?? defaults.artifacts,
      skills: parsed.skills?.length ? parsed.skills : defaults.skills,
      tools: parsed.tools ?? defaults.tools
    }
  } catch {
    return createDefaultBootstrap()
  }
}

export const saveMockBootstrap = (bootstrap: AppBootstrap): void => {
  if (!bridge.isMock) return
  try {
    localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(bootstrap))
  } catch {
    // The app remains usable when storage is unavailable (for example, private browsing).
  }
}

type ChatListener = (event: ChatStreamEvent) => void
type ProgressListener = (event: ImportProgressEvent) => void

const chatListeners = new Set<ChatListener>()
const progressListeners = new Set<ProgressListener>()
const requestTimers = new Map<string, number[]>()
const pendingTools = new Map<string, ToolCallEvent>()

const emitChat = (event: ChatStreamEvent): void => chatListeners.forEach((listener) => listener(event))
const emitProgress = (event: ImportProgressEvent): void => progressListeners.forEach((listener) => listener(event))

const schedule = (requestId: string, callback: () => void, delay: number): void => {
  const timer = window.setTimeout(callback, delay)
  requestTimers.set(requestId, [...(requestTimers.get(requestId) ?? []), timer])
}

const clearRequestTimers = (requestId: string): void => {
  requestTimers.get(requestId)?.forEach((timer) => window.clearTimeout(timer))
  requestTimers.delete(requestId)
}

const responseFor = (request: ChatRequest): string => {
  if (request.skillId === 'meeting-minutes') {
    return '## 会议纪要\n\n### 讨论要点\n- 已梳理输入中的核心议题与背景。\n- 对存在分歧的部分保留了待确认标记。\n\n### 决策\n1. 优先完成高价值事项。\n2. 下一次会议前同步进展。\n\n### 行动项\n| 事项 | 负责人 | 截止时间 |\n| --- | --- | --- |\n| 补充需求细节 | 待确认 | 待确认 |\n| 输出执行计划 | 待确认 | 待确认 |'
  }
  if (request.skillId === 'summarize-document') {
    return '## 文档摘要\n\n**一句话摘要：** 这份资料围绕核心问题给出了背景、方法与执行建议。\n\n### 核心要点\n- 先明确目标和约束，再选择实施路径。\n- 关键结论需要可追溯到原始资料。\n- 建议通过小范围验证降低实施风险。'
  }
  if (request.skillId === 'study-notes') {
    return '## 学习笔记\n\n### 学习目标\n理解主题的核心概念，并能用自己的语言解释。\n\n### 核心概念\n1. **输入与上下文**：决定系统可以利用哪些信息。\n2. **推理与工具**：帮助完成查询、计算和受控操作。\n3. **输出验证**：检查答案是否准确且有来源。\n\n### 自测问题\n- 什么情况下应该使用资料检索？\n- 工具执行前为什么需要确认？'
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

const streamMockResponse = (request: ChatRequest): void => {
  const messageId = uid()
  const response = responseFor(request)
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
    }, 90 + index * 34)
  })
  schedule(request.requestId, () => {
    const citations = request.mode === 'knowledge' || request.skillId === 'find-answer' ? [mockCitation()] : undefined
    emitChat({
      type: 'complete',
      requestId: request.requestId,
      sessionId: request.sessionId,
      message: { ...message, content: response, status: 'complete', citations }
    })
    clearRequestTimers(request.requestId)
  }, 130 + chunks.length * 34)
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
    remove: async () => undefined
  },
  chat: {
    send: async (request) => {
      if (request.mode === 'tools') {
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
        schedule(request.requestId, () => emitChat({ type: 'tool', requestId: request.requestId, sessionId: request.sessionId, tool }), 120)
        if (isWrite) pendingTools.set(tool.toolCallId, tool)
        else {
          schedule(request.requestId, () => emitChat({
            type: 'tool',
            requestId: request.requestId,
            sessionId: request.sessionId,
            tool: { ...tool, status: 'success', result: { platform: navigator.platform }, finishedAt: Date.now() }
          }), 650)
        }
      }
      schedule(request.requestId, () => streamMockResponse(request), request.mode === 'tools' ? 780 : 90)
      return { requestId: request.requestId }
    },
    stop: async (requestId, sessionId) => {
      clearRequestTimers(requestId)
      emitChat({ type: 'stopped', requestId, sessionId, messageId: '' })
    },
    regenerate: async (sessionId, _messageId, requestId) => {
      schedule(requestId, () => streamMockResponse({ requestId, sessionId, content: '重新生成', mode: 'smart' }), 90)
      return { requestId }
    },
    onEvent: (callback) => {
      chatListeners.add(callback)
      return () => chatListeners.delete(callback)
    }
  },
  settings: {
    get: async () => loadMockBootstrap().settings,
    save: async (settings) => ({
      ...settings,
      chat: { ...settings.chat, hasApiKey: loadMockBootstrap().settings.chat.hasApiKey },
      embedding: { ...settings.embedding, hasApiKey: loadMockBootstrap().settings.embedding.hasApiKey }
    }),
    saveApiKey: async (provider, apiKey) => {
      const settings = loadMockBootstrap().settings
      return {
        ...settings,
        [provider]: { ...settings[provider], hasApiKey: Boolean(apiKey.trim()) }
      }
    },
    testConnection: async (provider): Promise<TestConnectionResult> => ({
      ok: true,
      latencyMs: provider === 'chat' ? 186 : 241,
      message: '连接成功（浏览器演示模式）'
    })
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
    create: async (input) => ({ id: uid(), ...input, createdAt: Date.now(), updatedAt: Date.now() }),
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
    setEnabled: async (name, enabled) => {
      const state = loadMockBootstrap().tools
      return { ...state, tools: state.tools.map((tool) => tool.name === name ? { ...tool, enabled } : tool) }
    },
    confirm: async (requestId, toolCallId, allowed) => {
      const tool = pendingTools.get(toolCallId)
      if (!tool) return
      emitChat({
        type: 'tool',
        requestId,
        sessionId: tool.sessionId,
        tool: {
          ...tool,
          status: allowed ? 'success' : 'rejected',
          result: allowed ? { saved: true, path: '成果/Kivo 笔记.md' } : undefined,
          error: allowed ? undefined : '用户已拒绝执行',
          finishedAt: Date.now()
        }
      })
      pendingTools.delete(toolCallId)
    }
  }
}

const nativeApi = typeof window !== 'undefined' ? window.deskMind : undefined

export const bridge: DeskMindAPI & { isMock: boolean } = Object.assign(nativeApi ?? mockApi, {
  isMock: !nativeApi
})

export { uid }
