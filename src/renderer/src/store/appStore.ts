import { create } from 'zustand'
import type {
  AppBootstrap,
  AppView,
  Artifact,
  ChatActivityPhase,
  ChatMessage,
  ChatSession,
  ChatStreamEvent,
  ImportProgressEvent,
  KnowledgeBase,
  PublicSettings,
  RunMode,
  SkillDefinition,
  TestConnectionResult,
  ToolCallEvent,
  ToolConnectionState,
  ToolDefinition
} from '@shared/types'
import { bridge, saveMockBootstrap, uid } from '../lib/bridge'

interface ImportState {
  knowledgeBaseId: string
  sourceId: string
  sourceName?: string
  progress: number
  message: string
  stage: ImportProgressEvent['stage']
  updatedAt: number
}

interface SendOptions {
  skillId?: SkillDefinition['id']
}

interface ChatActivityState {
  requestId: string
  phase: ChatActivityPhase
}

interface AppState {
  loading: boolean
  error?: string
  view: AppView
  sidebarCollapsed: boolean
  activeSessionId?: string
  sessions: ChatSession[]
  knowledgeBases: KnowledgeBase[]
  artifacts: Artifact[]
  skills: SkillDefinition[]
  tools: ToolConnectionState
  settings: PublicSettings
  selectedSkillId?: SkillDefinition['id']
  preferredMode: RunMode
  activeRequests: Record<string, string>
  chatActivities: Record<string, ChatActivityState>
  toolCalls: ToolCallEvent[]
  importStates: Record<string, ImportState>
  initialize: () => Promise<void>
  navigate: (view: AppView) => void
  toggleSidebar: () => void
  setTheme: (theme: PublicSettings['theme']) => Promise<void>
  createSession: (title?: string) => Promise<ChatSession>
  selectSession: (id: string) => void
  renameSession: (id: string, title: string) => Promise<void>
  deleteSession: (id: string) => Promise<void>
  setRunMode: (mode: RunMode) => Promise<void>
  setKnowledgeBase: (id?: string) => Promise<void>
  selectSkill: (id?: SkillDefinition['id']) => Promise<void>
  sendMessage: (content: string, options?: SendOptions) => Promise<void>
  stopGeneration: () => Promise<void>
  regenerate: (message: ChatMessage) => Promise<void>
  retryLast: (message?: ChatMessage) => Promise<void>
  handleChatEvent: (event: ChatStreamEvent) => void
  handleImportProgress: (event: ImportProgressEvent) => void
  createKnowledgeBase: (name: string) => Promise<void>
  renameKnowledgeBase: (id: string, name: string) => Promise<void>
  deleteKnowledgeBase: (id: string) => Promise<void>
  importFiles: (id: string) => Promise<void>
  importUrl: (id: string, url: string) => Promise<void>
  saveSettings: (settings: PublicSettings, keys?: { chat?: string; embedding?: string }) => Promise<void>
  testConnection: (provider: 'chat' | 'embedding') => Promise<TestConnectionResult>
  createArtifact: (input: { title: string; content: string; skillId?: string; sourceSessionId?: string }) => Promise<Artifact>
  updateArtifact: (id: string, patch: { title?: string; content?: string }) => Promise<void>
  deleteArtifact: (id: string) => Promise<void>
  exportArtifact: (id: string) => Promise<void>
  connectTools: () => Promise<void>
  reconnectTools: () => Promise<void>
  setToolEnabled: (name: ToolDefinition['name'], enabled: boolean) => Promise<void>
  confirmTool: (tool: ToolCallEvent, allowed: boolean) => Promise<void>
  clearError: () => void
}

const emptyTools: ToolConnectionState = {
  connected: false,
  serverName: 'kivo-local-tools',
  serverVersion: '0.1.0',
  tools: []
}

const emptySettings: PublicSettings = {
  chat: { baseUrl: '', model: '', hasApiKey: false },
  embedding: { baseUrl: '', model: '', hasApiKey: false },
  temperature: 0.3,
  theme: 'light'
}

const replaceSession = (sessions: ChatSession[], id: string, updater: (session: ChatSession) => ChatSession): ChatSession[] =>
  sessions.map((session) => session.id === id ? updater(session) : session)

const updateMessage = (
  sessions: ChatSession[],
  sessionId: string,
  messageId: string,
  updater: (message: ChatMessage) => ChatMessage
): ChatSession[] => replaceSession(sessions, sessionId, (session) => ({
  ...session,
  updatedAt: Date.now(),
  messages: session.messages.map((message) => message.id === messageId ? updater(message) : message)
}))

const applyTheme = (settings: PublicSettings): void => {
  const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
  const effective = settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : settings.theme
  document.documentElement.dataset.theme = effective
}

export const useAppStore = create<AppState>((set, get) => ({
  loading: true,
  view: 'home',
  sidebarCollapsed: false,
  sessions: [],
  knowledgeBases: [],
  artifacts: [],
  skills: [],
  tools: emptyTools,
  settings: emptySettings,
  preferredMode: 'smart',
  activeRequests: {},
  chatActivities: {},
  toolCalls: [],
  importStates: {},

  initialize: async () => {
    if (!get().loading && get().skills.length > 0) return
    try {
      const bootstrap = await bridge.app.bootstrap()
      applyTheme(bootstrap.settings)
      set({
        ...bootstrap,
        loading: false,
        activeSessionId: undefined,
        error: undefined
      })
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : '应用初始化失败' })
    }
  },

  navigate: (view) => set((state) => ({
    view,
    sidebarCollapsed: view === 'home' ? false : state.sidebarCollapsed,
    selectedSkillId: view === 'home' ? undefined : state.selectedSkillId
  })),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

  setTheme: async (theme) => {
    const next = { ...get().settings, theme }
    applyTheme(next)
    set({ settings: next })
    try {
      const saved = await bridge.settings.save({
        chat: { baseUrl: next.chat.baseUrl, model: next.chat.model },
        embedding: { baseUrl: next.embedding.baseUrl, model: next.embedding.model },
        temperature: next.temperature,
        theme: next.theme
      })
      set({ settings: saved })
    } catch {
      // Keep the local theme responsive even when the provider settings are incomplete.
    }
  },

  createSession: async (title = '新对话') => {
    const mode = get().preferredMode
    const created = await bridge.sessions.create(title)
    const session = { ...created, mode }
    set((state) => ({
      sessions: [session, ...state.sessions.filter((item) => item.id !== session.id)],
      activeSessionId: session.id,
      view: 'chat',
      selectedSkillId: undefined
    }))
    try {
      await bridge.sessions.setContext(session.id, { mode })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '会话模式保存失败' })
    }
    return session
  },

  selectSession: (id) => set({ activeSessionId: id, view: 'chat', selectedSkillId: undefined }),

  renameSession: async (id, title) => {
    const cleanTitle = title.trim()
    if (!cleanTitle) return
    set((state) => ({ sessions: replaceSession(state.sessions, id, (session) => ({ ...session, title: cleanTitle })) }))
    try {
      const updated = await bridge.sessions.rename(id, cleanTitle)
      set((state) => ({ sessions: replaceSession(state.sessions, id, (session) => ({ ...session, ...updated, messages: updated.messages.length ? updated.messages : session.messages })) }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '重命名失败' })
    }
  },

  deleteSession: async (id) => {
    const previous = get().sessions
    const remaining = previous.filter((session) => session.id !== id)
    const wasActive = get().activeSessionId === id
    set((state) => {
      const activeRequests = { ...state.activeRequests }
      const chatActivities = { ...state.chatActivities }
      delete activeRequests[id]
      delete chatActivities[id]
      return {
        sessions: remaining,
        activeSessionId: wasActive ? undefined : state.activeSessionId,
        view: wasActive ? 'chat' : state.view,
        activeRequests,
        chatActivities,
        toolCalls: state.toolCalls.filter((tool) => tool.sessionId !== id)
      }
    })
    try {
      await bridge.sessions.remove(id)
    } catch (error) {
      set({ sessions: previous, error: error instanceof Error ? error.message : '删除失败' })
    }
  },

  setRunMode: async (mode) => {
    const id = get().activeSessionId
    if (!id) {
      set({ preferredMode: mode })
      return
    }
    const previousMode = get().sessions.find((session) => session.id === id)?.mode
    set((state) => ({
      preferredMode: mode,
      sessions: replaceSession(state.sessions, id, (session) => ({ ...session, mode }))
    }))
    try {
      await bridge.sessions.setContext(id, { mode })
    } catch (error) {
      set((state) => ({
        sessions: previousMode === undefined
          ? state.sessions
          : replaceSession(state.sessions, id, (session) =>
            session.mode === mode ? { ...session, mode: previousMode } : session
          ),
        error: error instanceof Error ? error.message : '会话模式保存失败'
      }))
    }
  },

  setKnowledgeBase: async (knowledgeBaseId) => {
    const id = get().activeSessionId
    if (!id) return
    const previousKnowledgeBaseId = get().sessions.find((session) => session.id === id)?.knowledgeBaseId
    set((state) => ({ sessions: replaceSession(state.sessions, id, (session) => ({ ...session, knowledgeBaseId })) }))
    try {
      await bridge.sessions.setContext(id, { knowledgeBaseId: knowledgeBaseId ?? null })
    } catch (error) {
      set((state) => ({
        sessions: replaceSession(state.sessions, id, (session) =>
          session.knowledgeBaseId === knowledgeBaseId
            ? { ...session, knowledgeBaseId: previousKnowledgeBaseId }
            : session
        ),
        error: error instanceof Error ? error.message : '知识库选择保存失败'
      }))
    }
  },

  selectSkill: async (id) => {
    let sessionId = get().activeSessionId
    if (get().view === 'home' || !sessionId) {
      const skillName = get().skills.find((skill) => skill.id === id)?.name ?? '新对话'
      const created = await bridge.sessions.create(skillName)
      const mode = id === 'find-answer' ? 'knowledge' as const : get().preferredMode
      const session = { ...created, mode }
      sessionId = session.id
      set((state) => ({ sessions: [session, ...state.sessions.filter((item) => item.id !== session.id)] }))
      try {
        await bridge.sessions.setContext(session.id, { mode })
      } catch (error) {
        set({ error: error instanceof Error ? error.message : '会话模式保存失败' })
      }
    }
    set({ activeSessionId: sessionId, selectedSkillId: id, view: 'chat' })
  },

  sendMessage: async (content, options = {}) => {
    const value = content.trim()
    if (!value) return
    let state = get()
    const currentSession = state.view === 'home'
      ? undefined
      : state.sessions.find((item) => item.id === state.activeSessionId)
    const skillId = options.skillId ?? state.selectedSkillId
    const effectiveMode = currentSession?.mode ?? state.preferredMode
    const selectedKnowledgeExists = Boolean(
      currentSession?.knowledgeBaseId &&
      state.knowledgeBases.some((base) => base.id === currentSession.knowledgeBaseId)
    )
    if ((effectiveMode === 'knowledge' || skillId === 'find-answer') && !selectedKnowledgeExists) {
      set({ error: '资料问答需要先选择知识库' })
      return
    }

    let sessionId = state.activeSessionId
    if (state.view === 'home' || !sessionId) {
      const title = value.length > 24 ? `${value.slice(0, 24)}…` : value
      const created = await bridge.sessions.create(title)
      const session = { ...created, mode: state.preferredMode }
      sessionId = session.id
      set((current) => ({ sessions: [session, ...current.sessions], activeSessionId: session.id, view: 'chat' }))
      try {
        await bridge.sessions.setContext(session.id, { mode: session.mode })
      } catch (error) {
        set({ error: error instanceof Error ? error.message : '会话模式保存失败' })
      }
      state = get()
    }
    const session = state.sessions.find((item) => item.id === sessionId)
    if (!session || state.activeRequests[sessionId]) return

    const requestId = uid()
    const userMessage: ChatMessage = {
      id: uid(),
      sessionId,
      role: 'user',
      content: value,
      createdAt: Date.now(),
      status: 'complete',
      skillId,
      requestId
    }
    const shouldRename = session.title === '新对话' || session.messages.length === 0
    const nextTitle = value.length > 24 ? `${value.slice(0, 24)}…` : value
    set((current) => {
      const chatActivities = { ...current.chatActivities }
      delete chatActivities[sessionId!]
      return {
        sessions: replaceSession(current.sessions, sessionId!, (item) => ({
          ...item,
          title: shouldRename ? nextTitle : item.title,
          updatedAt: Date.now(),
          messages: [...item.messages, userMessage]
        })),
        activeRequests: { ...current.activeRequests, [sessionId!]: requestId },
        chatActivities,
        selectedSkillId: undefined,
        view: 'chat',
        error: undefined
      }
    })

    if (shouldRename) void bridge.sessions.rename(sessionId, nextTitle).catch(() => undefined)
    try {
      await bridge.chat.send({
        requestId,
        sessionId,
        content: value,
        mode: session.mode,
        knowledgeBaseId: session.knowledgeBaseId,
        skillId
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : '发送失败'
      get().handleChatEvent({ type: 'error', requestId, sessionId, error: message })
    }
  },

  stopGeneration: async () => {
    const sessionId = get().activeSessionId
    if (!sessionId) return
    const requestId = get().activeRequests[sessionId]
    if (!requestId) return
    await bridge.chat.stop(requestId, sessionId)
  },

  regenerate: async (message) => {
    const sessionId = message.sessionId
    if (get().activeRequests[sessionId]) return
    const session = get().sessions.find((item) => item.id === sessionId)
    const targetIndex = session?.messages.findIndex((item) => item.id === message.id) ?? -1
    if (!session || message.role !== 'assistant' || targetIndex < 0) return
    const requestId = uid()
    set((state) => {
      const chatActivities = { ...state.chatActivities }
      delete chatActivities[sessionId]
      return {
        sessions: replaceSession(state.sessions, sessionId, (session) => ({
          ...session,
          messages: session.messages.slice(0, targetIndex)
        })),
        activeRequests: { ...state.activeRequests, [sessionId]: requestId },
        chatActivities
      }
    })
    try {
      await bridge.chat.regenerate(sessionId, message.id, requestId)
    } catch (error) {
      get().handleChatEvent({ type: 'error', requestId, sessionId, error: error instanceof Error ? error.message : '重新生成失败' })
    }
  },

  retryLast: async (message) => {
    const session = get().sessions.find((item) => item.id === get().activeSessionId)
    const target = message?.role === 'assistant' && message.status === 'error'
      ? message
      : [...(session?.messages ?? [])].reverse().find((item) => item.role === 'assistant' && item.status === 'error')
    if (target) await get().regenerate(target)
  },

  handleChatEvent: (event) => {
    const expectedRequest = get().activeRequests[event.sessionId]
    if (expectedRequest !== event.requestId) return

    if (event.type === 'start') {
      set((state) => ({
        sessions: replaceSession(state.sessions, event.sessionId, (session) => ({
          ...session,
          messages: session.messages.some((message) => message.id === event.message.id)
            ? session.messages
            : [...session.messages, event.message]
        }))
      }))
      return
    }
    if (event.type === 'activity') {
      set((state) => ({
        chatActivities: {
          ...state.chatActivities,
          [event.sessionId]: { requestId: event.requestId, phase: event.phase }
        }
      }))
      return
    }
    if (event.type === 'token') {
      set((state) => ({
        sessions: updateMessage(state.sessions, event.sessionId, event.messageId, (message) => ({
          ...message,
          content: message.content + event.token,
          status: 'streaming'
        }))
      }))
      return
    }
    if (event.type === 'tool') {
      set((state) => ({
        toolCalls: [
          ...state.toolCalls.filter((tool) => tool.toolCallId !== event.tool.toolCallId),
          event.tool
        ]
      }))
      return
    }
    if (event.type === 'complete') {
      set((state) => {
        const requests = { ...state.activeRequests }
        const activities = { ...state.chatActivities }
        delete requests[event.sessionId]
        if (activities[event.sessionId]?.requestId === event.requestId) delete activities[event.sessionId]
        return {
          sessions: updateMessage(state.sessions, event.sessionId, event.message.id, () => event.message),
          activeRequests: requests,
          chatActivities: activities
        }
      })
      return
    }
    if (event.type === 'stopped') {
      set((state) => {
        const requests = { ...state.activeRequests }
        const activities = { ...state.chatActivities }
        delete requests[event.sessionId]
        if (activities[event.sessionId]?.requestId === event.requestId) delete activities[event.sessionId]
        return {
          sessions: replaceSession(state.sessions, event.sessionId, (session) => ({
            ...session,
            messages: session.messages.some((message) =>
              message.role === 'assistant' && message.requestId === event.requestId
            )
              ? session.messages.map((message) =>
                message.requestId === event.requestId && message.status === 'streaming'
                  ? { ...message, status: 'stopped' }
                  : message
              )
              : [
                ...session.messages,
                {
                  id: event.messageId || uid(),
                  sessionId: event.sessionId,
                  role: 'assistant',
                  content: '',
                  createdAt: Date.now(),
                  status: 'stopped',
                  requestId: event.requestId
                }
              ]
          })),
          activeRequests: requests,
          chatActivities: activities
        }
      })
      return
    }
    set((state) => {
      const requests = { ...state.activeRequests }
      const activities = { ...state.chatActivities }
      delete requests[event.sessionId]
      if (activities[event.sessionId]?.requestId === event.requestId) delete activities[event.sessionId]
      const hasMessage = event.messageId && state.sessions.some((session) => session.messages.some((message) => message.id === event.messageId))
      const errorMessage: ChatMessage = {
        id: event.messageId ?? uid(),
        sessionId: event.sessionId,
        role: 'assistant',
        content: event.error,
        createdAt: Date.now(),
        status: 'error',
        requestId: event.requestId
      }
      return {
        sessions: hasMessage
          ? updateMessage(state.sessions, event.sessionId, event.messageId!, (message) => ({
              ...message,
              status: 'error',
              content: message.content.trim()
                ? `${message.content}\n\n> 生成中断：${event.error}`
                : event.error
            }))
          : replaceSession(state.sessions, event.sessionId, (session) => ({ ...session, messages: [...session.messages, errorMessage] })),
        activeRequests: requests,
        chatActivities: activities
      }
    })
  },

  handleImportProgress: (event) => set((state) => ({
    importStates: {
      ...state.importStates,
      [event.sourceId]: {
        ...state.importStates[event.sourceId],
        knowledgeBaseId: event.knowledgeBaseId,
        sourceId: event.sourceId,
        progress: event.progress,
        stage: event.stage,
        message: event.message,
        updatedAt: Date.now()
      }
    }
  })),

  createKnowledgeBase: async (name) => {
    try {
      const created = await bridge.knowledge.create(name.trim())
      set((state) => ({ knowledgeBases: [created, ...state.knowledgeBases] }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '创建知识库失败' })
    }
  },

  renameKnowledgeBase: async (id, name) => {
    try {
      const updated = await bridge.knowledge.rename(id, name.trim())
      set((state) => ({ knowledgeBases: state.knowledgeBases.map((item) => item.id === id ? { ...item, ...updated } : item) }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '重命名失败' })
    }
  },

  deleteKnowledgeBase: async (id) => {
    const previous = get().knowledgeBases
    set({ knowledgeBases: previous.filter((item) => item.id !== id) })
    try {
      await bridge.knowledge.remove(id)
    } catch (error) {
      set({ knowledgeBases: previous, error: error instanceof Error ? error.message : '删除失败' })
    }
  },

  importFiles: async (id) => {
    try {
      const result = await bridge.knowledge.importFiles(id)
      const failedImports = Object.fromEntries(result.failures.map((failure) => {
        const sourceId = failure.sourceId ?? `batch-failure-${uid()}`
        return [sourceId, {
          knowledgeBaseId: id,
          sourceId,
          sourceName: failure.sourceName,
          progress: 100,
          stage: 'error' as const,
          message: failure.message,
          updatedAt: Date.now()
        }]
      }))
      set((state) => ({
        knowledgeBases: state.knowledgeBases.map((item) => item.id === id ? result.knowledgeBase : item),
        importStates: { ...state.importStates, ...failedImports },
        error: result.failures.length > 0
          ? `${result.failures.length} 个文件导入失败，已保留成功导入的资料`
          : state.error
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '文件导入失败' })
    }
  },

  importUrl: async (id, url) => {
    try {
      const updated = await bridge.knowledge.importUrl(id, url)
      set((state) => ({ knowledgeBases: state.knowledgeBases.map((item) => item.id === id ? updated : item) }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '网页导入失败' })
    }
  },

  saveSettings: async (settings, keys = {}) => {
    try {
      let saved = await bridge.settings.save({
        chat: { baseUrl: settings.chat.baseUrl, model: settings.chat.model },
        embedding: { baseUrl: settings.embedding.baseUrl, model: settings.embedding.model },
        temperature: settings.temperature,
        theme: settings.theme
      })
      if (keys.chat !== undefined) saved = await bridge.settings.saveApiKey('chat', keys.chat)
      if (keys.embedding !== undefined) saved = await bridge.settings.saveApiKey('embedding', keys.embedding)
      applyTheme(saved)
      set({ settings: saved })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '设置保存失败' })
      throw error
    }
  },

  testConnection: (provider) => bridge.settings.testConnection(provider),

  createArtifact: async (input) => {
    try {
      const artifact = await bridge.artifacts.create(input)
      set((state) => ({ artifacts: [artifact, ...state.artifacts], error: undefined }))
      return artifact
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '成果保存失败' })
      throw error
    }
  },

  updateArtifact: async (id, patch) => {
    try {
      const updated = await bridge.artifacts.update(id, patch)
      set((state) => ({ artifacts: state.artifacts.map((item) => item.id === id ? updated : item) }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '成果保存失败' })
    }
  },

  deleteArtifact: async (id) => {
    const previous = get().artifacts
    set({ artifacts: previous.filter((item) => item.id !== id) })
    try {
      await bridge.artifacts.remove(id)
    } catch (error) {
      set({ artifacts: previous, error: error instanceof Error ? error.message : '成果删除失败' })
    }
  },

  exportArtifact: async (id) => {
    try {
      await bridge.artifacts.export(id)
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '成果导出失败' })
    }
  },

  connectTools: async () => {
    try {
      const tools = await bridge.tools.connect()
      set({ tools })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '工具连接失败' })
    }
  },

  reconnectTools: async () => {
    try {
      const tools = await bridge.tools.reconnect()
      set({ tools })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '工具重新连接失败' })
    }
  },

  setToolEnabled: async (name, enabled) => {
    try {
      const tools = await bridge.tools.setEnabled(name, enabled)
      set({ tools })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '工具状态更新失败' })
    }
  },

  confirmTool: async (tool, allowed) => {
    const current = get().toolCalls.find((item) => item.toolCallId === tool.toolCallId)
    if (
      !current ||
      current.status !== 'awaiting-confirmation' ||
      get().activeRequests[current.sessionId] !== current.requestId
    ) return
    try {
      await bridge.tools.confirm(current.requestId, current.toolCallId, allowed)
    } catch (error) {
      set((state) => ({ toolCalls: state.toolCalls.map((item) => item.toolCallId === tool.toolCallId ? { ...item, status: 'error', error: error instanceof Error ? error.message : '执行失败' } : item) }))
    }
  },

  clearError: () => set({ error: undefined })
}))

useAppStore.subscribe((state) => {
  if (state.loading) return
  const snapshot: AppBootstrap = {
    settings: state.settings,
    sessions: state.sessions,
    knowledgeBases: state.knowledgeBases,
    artifacts: state.artifacts,
    skills: state.skills,
    tools: state.tools
  }
  saveMockBootstrap(snapshot)
})
