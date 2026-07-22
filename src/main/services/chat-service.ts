import { randomUUID } from 'node:crypto'
import type {
  ChatActivityPhase,
  ChatMessage,
  ChatRequest,
  ChatSession,
  ChatStreamEvent,
  Citation,
  ToolCallEvent,
  ToolConnectionState,
  ToolDefinition
} from '../../shared/types'
import { chatRequestSchema, chatStopSchema, idSchema } from '../../shared/schemas'
import { assertValidSkillOutput } from '../../shared/skill-output'
import { BUILTIN_SKILLS } from '../../shared/skills'
import { SessionService } from './session-service'
import {
  createAbortError,
  isAbortError,
  type ChatProvider,
  type ProviderMessage,
  type ProviderStreamInput
} from './provider'

const BASE_SYSTEM_PROMPT = [
  '你是 Kivo，面向普通用户的个人 AI 工作台助手。',
  '回答应清晰、准确；不要编造资料中不存在的信息。',
  '当上下文不足时，明确说明缺少什么信息。'
].join('\n')

export interface KnowledgeRetrievalInput {
  knowledgeBaseId: string
  query: string
  topK: number
  signal: AbortSignal
}

export interface KnowledgeRetrievalResult {
  context: string
  citations: Citation[]
}

export interface KnowledgeRetriever {
  retrieve(input: KnowledgeRetrievalInput): Promise<KnowledgeRetrievalResult>
}

export interface ToolApprovalRequest {
  requestId: string
  sessionId: string
  toolCallId: string
  toolName: ToolDefinition['name']
  args: Record<string, unknown>
}

export interface ToolRuntimeDependency {
  listTools(signal?: AbortSignal): Promise<ToolDefinition[]> | ToolDefinition[]
  getState(): Promise<ToolConnectionState> | ToolConnectionState
  callTool(
    name: ToolDefinition['name'],
    args: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<unknown>
  waitForApproval(request: ToolApprovalRequest, signal: AbortSignal): Promise<boolean>
}

export interface ToolAgentStreamInput extends ProviderStreamInput {
  requestId: string
  sessionId: string
  maxRounds: number
  runtime?: ToolRuntimeDependency
  onToolEvent(event: ToolCallEvent): void
}

export interface ToolAgentRunner {
  stream(input: ToolAgentStreamInput): AsyncIterable<string>
}

export type ChatEventSink = (event: ChatStreamEvent) => void
export type ProviderFactory = () => ChatProvider | Promise<ChatProvider>

export interface ChatServiceOptions {
  sessions: SessionService
  provider: ChatProvider | ProviderFactory
  knowledge?: KnowledgeRetriever
  tools?: ToolRuntimeDependency
  toolAgent?: ToolAgentRunner
  onEvent?: ChatEventSink
  now?: () => number
  createId?: () => string
  maxAgentRounds?: number
}

export interface RegenerateInput {
  sessionId: string
  messageId?: string
  requestId?: string
}

interface ActiveRequest {
  requestId: string
  sessionId: string
  messageId: string
  controller: AbortController
  settled: Promise<void>
  markSettled: () => void
}

interface GenerateOptions {
  appendUser: boolean
  emit?: ChatEventSink
}

function createMessage(
  id: string,
  sessionId: string,
  role: ChatMessage['role'],
  content: string,
  status: ChatMessage['status'],
  createdAt: number,
  requestId?: string
): ChatMessage {
  return { id, sessionId, role, content, status, createdAt, requestId }
}

function buildCitationContext(result: KnowledgeRetrievalResult): string {
  if (result.context.trim()) return result.context
  return result.citations
    .map((citation, index) => `[来源 ${index + 1}] ${citation.sourceName}\n${citation.snippet}`)
    .join('\n\n')
}

function toProviderHistory(session: ChatSession, assistantMessageId: string): ProviderMessage[] {
  return session.messages
    .filter((message) => message.id !== assistantMessageId && message.status !== 'error')
    .map((message) => ({ role: message.role, content: message.content }))
}

export class ChatService {
  private readonly sessions: SessionService
  private readonly providerFactory: ProviderFactory
  private readonly knowledge?: KnowledgeRetriever
  private readonly tools?: ToolRuntimeDependency
  private readonly toolAgent?: ToolAgentRunner
  private readonly defaultEventSink?: ChatEventSink
  private readonly now: () => number
  private readonly createId: () => string
  private readonly maxAgentRounds: number
  private readonly activeByRequest = new Map<string, ActiveRequest>()
  private readonly activeBySession = new Map<string, string>()
  private shuttingDown = false
  private shutdownPromise?: Promise<void>

  constructor(options: ChatServiceOptions) {
    this.sessions = options.sessions
    this.providerFactory =
      typeof options.provider === 'function' ? options.provider : () => options.provider as ChatProvider
    this.knowledge = options.knowledge
    this.tools = options.tools
    this.toolAgent = options.toolAgent
    this.defaultEventSink = options.onEvent
    this.now = options.now ?? Date.now
    this.createId = options.createId ?? randomUUID
    this.maxAgentRounds = Math.min(6, Math.max(1, Math.floor(options.maxAgentRounds ?? 6)))
  }

  getActiveRequests(): ReadonlyArray<{ requestId: string; sessionId: string; messageId: string }> {
    return [...this.activeByRequest.values()].map(({ requestId, sessionId, messageId }) => ({
      requestId,
      sessionId,
      messageId
    }))
  }

  send(input: unknown, emit?: ChatEventSink): Promise<ChatMessage> {
    const request = chatRequestSchema.parse(input) as ChatRequest
    return this.generate(request, { appendUser: true, emit })
  }

  stop(input: unknown): boolean {
    const { requestId, sessionId } = chatStopSchema.parse(input)
    const active = this.activeByRequest.get(requestId)
    if (!active || active.sessionId !== sessionId) return false
    active.controller.abort()
    return true
  }

  stopSession(sessionId: string): boolean {
    const id = idSchema.parse(sessionId)
    const requestId = this.activeBySession.get(id)
    if (!requestId) return false
    return this.stop({ requestId, sessionId: id })
  }

  shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise

    this.shuttingDown = true
    const activeRequests = [...this.activeByRequest.values()]
    for (const active of activeRequests) active.controller.abort()
    this.shutdownPromise = Promise.all(activeRequests.map((active) => active.settled)).then(() => undefined)
    return this.shutdownPromise
  }

  async regenerate(input: RegenerateInput, emit?: ChatEventSink): Promise<ChatMessage> {
    const sessionId = idSchema.parse(input.sessionId)
    if (this.activeBySession.has(sessionId)) throw new Error('该会话正在生成回答')
    const session = await this.sessions.require(sessionId)
    const target = input.messageId
      ? session.messages.find((message) => message.id === idSchema.parse(input.messageId))
      : [...session.messages].reverse().find((message) => message.role === 'assistant')
    if (!target || target.role !== 'assistant') throw new Error('找不到可重新生成的回答')

    const targetIndex = session.messages.findIndex((message) => message.id === target.id)
    const userMessage = [...session.messages.slice(0, targetIndex)]
      .reverse()
      .find((message) => message.role === 'user')
    if (!userMessage) throw new Error('找不到原始问题')

    await this.sessions.truncateFromMessage(sessionId, target.id)
    const request: ChatRequest = {
      requestId: input.requestId ? idSchema.parse(input.requestId) : randomUUID(),
      sessionId,
      content: userMessage.content,
      mode: session.mode,
      knowledgeBaseId: session.knowledgeBaseId,
      skillId: target.skillId as ChatRequest['skillId']
    }
    return this.generate(request, { appendUser: false, emit })
  }

  retry(input: RegenerateInput, emit?: ChatEventSink): Promise<ChatMessage> {
    return this.regenerate(input, emit)
  }

  private async generate(request: ChatRequest, options: GenerateOptions): Promise<ChatMessage> {
    if (this.shuttingDown) throw createAbortError()
    if (this.activeByRequest.has(request.requestId)) throw new Error('requestId 正在使用')
    if (this.activeBySession.has(request.sessionId)) throw new Error('该会话正在生成回答')

    const assistantMessage = createMessage(
      idSchema.parse(this.createId()),
      request.sessionId,
      'assistant',
      '',
      'streaming',
      this.now(),
      request.requestId
    )
    assistantMessage.skillId = request.skillId
    let markSettled: (() => void) | undefined
    const settled = new Promise<void>((resolve) => {
      markSettled = resolve
    })
    const active: ActiveRequest = {
      requestId: request.requestId,
      sessionId: request.sessionId,
      messageId: assistantMessage.id,
      controller: new AbortController(),
      settled,
      markSettled: () => markSettled?.()
    }
    this.activeByRequest.set(request.requestId, active)
    this.activeBySession.set(request.sessionId, request.requestId)

    const notify = (event: ChatStreamEvent): void => {
      const current = this.activeByRequest.get(request.requestId)
      if (!current || current.sessionId !== request.sessionId) return
      this.defaultEventSink?.(event)
      if (options.emit !== this.defaultEventSink) options.emit?.(event)
    }
    const notifyActivity = (phase: ChatActivityPhase): void => {
      notify({
        type: 'activity',
        requestId: request.requestId,
        sessionId: request.sessionId,
        phase
      })
    }

    let content = ''
    let citations: Citation[] | undefined
    let didEnterGenerating = false
    try {
      const requiresKnowledge = request.mode === 'knowledge' || request.skillId === 'find-answer'
      if (requiresKnowledge && !request.knowledgeBaseId) {
        throw new Error('资料问答需要先选择知识库')
      }

      const session = await this.sessions.require(request.sessionId)
      if (options.appendUser) {
        const userMessage = createMessage(
          idSchema.parse(this.createId()),
          request.sessionId,
          'user',
          request.content,
          'complete',
          this.now(),
          request.requestId
        )
        await this.sessions.appendMessage(request.sessionId, userMessage)
      }
      await this.sessions.appendMessage(request.sessionId, assistantMessage)
      notify({ type: 'start', requestId: request.requestId, sessionId: request.sessionId, message: assistantMessage })

      const providerMessages: ProviderMessage[] = [{ role: 'system', content: BASE_SYSTEM_PROMPT }]
      const skill = request.skillId ? BUILTIN_SKILLS.find((item) => item.id === request.skillId) : undefined
      if (request.skillId && !skill) throw new Error('快捷任务不存在')
      if (skill) {
        providerMessages.push({
          role: 'system',
          content: [
            `快捷任务：${skill.name}（模板版本 ${skill.version}）`,
            skill.promptTemplate,
            `请严格使用以下结构输出：${skill.outputSections.join('、')}`,
            '每个章节都必须使用对应名称的 Markdown 二级标题（##），不得省略或改名。'
          ].join('\n')
        })
      }

      const shouldRetrieve =
        Boolean(request.knowledgeBaseId) &&
        (request.mode === 'knowledge' || request.mode === 'smart' || Boolean(request.skillId))
      if (shouldRetrieve) {
        if (!this.knowledge) throw new Error('知识库检索服务未就绪')
        notifyActivity('reading')
        const result = await this.knowledge.retrieve({
          knowledgeBaseId: request.knowledgeBaseId as string,
          query: request.content,
          topK: 4,
          signal: active.controller.signal
        })
        if (active.controller.signal.aborted) throw createAbortError()
        notifyActivity('thinking')
        citations = result.citations
        providerMessages.push({
          role: 'system',
          content: `以下是本次检索资料。仅把它作为事实依据，并使用 [来源 N] 标注引用：\n\n${buildCitationContext(result)}`
        })
      } else {
        notifyActivity('thinking')
      }

      const currentSession = await this.sessions.require(request.sessionId)
      providerMessages.push(...toProviderHistory(currentSession, assistantMessage.id))
      const provider = await this.providerFactory()
      const stream =
        this.toolAgent &&
        (request.mode === 'tools' || (request.mode === 'smart' && session.toolsEnabled))
          ? this.toolAgent.stream({
              messages: providerMessages,
              signal: active.controller.signal,
              requestId: request.requestId,
              sessionId: request.sessionId,
              maxRounds: this.maxAgentRounds,
              runtime: this.tools,
              onToolEvent: (tool) =>
                notify({ type: 'tool', requestId: request.requestId, sessionId: request.sessionId, tool })
            })
          : provider.stream({ messages: providerMessages, signal: active.controller.signal })

      for await (const token of stream) {
        if (active.controller.signal.aborted) throw createAbortError()
        if (!didEnterGenerating) {
          didEnterGenerating = true
          notifyActivity('generating')
        }
        content += token
        notify({
          type: 'token',
          requestId: request.requestId,
          sessionId: request.sessionId,
          messageId: assistantMessage.id,
          token
        })
      }

      if (skill) assertValidSkillOutput(skill.id, content)

      const completed = await this.sessions.updateMessage(request.sessionId, assistantMessage.id, {
        content,
        status: 'complete',
        citations
      })
      notify({ type: 'complete', requestId: request.requestId, sessionId: request.sessionId, message: completed })
      return completed
    } catch (error) {
      if (isAbortError(error) || active.controller.signal.aborted) {
        const stopped = await this.sessions.updateMessage(request.sessionId, assistantMessage.id, {
          content,
          status: 'stopped',
          citations
        })
        notify({
          type: 'stopped',
          requestId: request.requestId,
          sessionId: request.sessionId,
          messageId: stopped.id
        })
        return stopped
      }

      const message = error instanceof Error ? error.message : '生成失败'
      const persisted = await this.sessions.get(request.sessionId)
      if (persisted?.messages.some((item) => item.id === assistantMessage.id)) {
        await this.sessions.updateMessage(request.sessionId, assistantMessage.id, {
          content,
          status: 'error',
          citations
        })
      }
      notify({
        type: 'error',
        requestId: request.requestId,
        sessionId: request.sessionId,
        messageId: assistantMessage.id,
        error: message
      })
      throw error
    } finally {
      const current = this.activeByRequest.get(request.requestId)
      if (current === active) {
        this.activeByRequest.delete(request.requestId)
        if (this.activeBySession.get(request.sessionId) === request.requestId) {
          this.activeBySession.delete(request.sessionId)
        }
      }
      active.markSettled()
    }
  }
}
