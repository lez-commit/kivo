import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ChatMessage, ChatSession, RunMode, SessionContextPatch } from '../../shared/types'
import {
  idSchema,
  runModeSchema,
  sessionCreateSchema,
  sessionDeleteSchema,
  sessionRenameSchema
} from '../../shared/schemas'
import { AtomicJsonStore } from './atomic-json-store'

const citationSchema = z.object({
  id: z.string().min(1),
  sourceName: z.string(),
  sourceType: z.enum(['file', 'web']),
  sourceUrl: z.string().optional(),
  sourcePath: z.string().optional(),
  snippet: z.string(),
  score: z.number(),
  chunkIndex: z.number().int()
})

const chatMessageSchema = z.object({
  id: idSchema,
  sessionId: idSchema,
  role: z.enum(['user', 'assistant', 'tool']),
  content: z.string(),
  createdAt: z.number(),
  status: z.enum(['complete', 'streaming', 'error', 'stopped']),
  citations: z.array(citationSchema).optional(),
  skillId: z.string().optional(),
  requestId: z.string().optional()
})

const chatSessionSchema = z.object({
  id: idSchema,
  title: z.string().min(1).max(80),
  createdAt: z.number(),
  updatedAt: z.number(),
  mode: runModeSchema,
  knowledgeBaseId: idSchema.optional(),
  toolsEnabled: z.boolean(),
  messages: z.array(chatMessageSchema)
})

const sessionListSchema = z.array(chatSessionSchema)

export interface SessionServiceOptions {
  filePath?: string
  store?: AtomicJsonStore<ChatSession[]>
  now?: () => number
  createId?: () => string
}

export interface CreateSessionInput {
  title?: string
  mode?: RunMode
  knowledgeBaseId?: string
  toolsEnabled?: boolean
}

export type MessagePatch = Partial<Pick<ChatMessage, 'content' | 'status' | 'citations' | 'skillId' | 'requestId'>>

export class SessionService {
  private readonly store: AtomicJsonStore<ChatSession[]>
  private readonly now: () => number
  private readonly createId: () => string

  constructor(options: string | SessionServiceOptions) {
    const normalized = typeof options === 'string' ? { filePath: options } : options
    if (!normalized.store && !normalized.filePath) {
      throw new Error('SessionService 需要 filePath 或 store')
    }
    this.store =
      normalized.store ??
      new AtomicJsonStore<ChatSession[]>(normalized.filePath as string, {
        defaultValue: [],
        parse: (value) => sessionListSchema.parse(value) as ChatSession[]
      })
    this.now = normalized.now ?? Date.now
    this.createId = normalized.createId ?? randomUUID
  }

  async list(): Promise<ChatSession[]> {
    const sessions = await this.store.read()
    return sessions.sort((left, right) => right.updatedAt - left.updatedAt)
  }

  async get(id: string): Promise<ChatSession | undefined> {
    const sessionId = idSchema.parse(id)
    return (await this.store.read()).find((session) => session.id === sessionId)
  }

  async require(id: string): Promise<ChatSession> {
    const session = await this.get(id)
    if (!session) throw new Error('会话不存在')
    return session
  }

  async create(input: CreateSessionInput | string = {}): Promise<ChatSession> {
    const normalized = typeof input === 'string' ? { title: input } : input
    const { title } = sessionCreateSchema.parse({ title: normalized.title ?? '新对话' })
    const now = this.now()
    const session: ChatSession = {
      id: idSchema.parse(this.createId()),
      title,
      createdAt: now,
      updatedAt: now,
      mode: runModeSchema.parse(normalized.mode ?? 'smart'),
      knowledgeBaseId: normalized.knowledgeBaseId
        ? idSchema.parse(normalized.knowledgeBaseId)
        : undefined,
      toolsEnabled: normalized.toolsEnabled ?? true,
      messages: []
    }
    await this.store.update((sessions) => {
      sessions.push(session)
    })
    return structuredClone(session)
  }

  async rename(input: { id: string; title: string }): Promise<ChatSession> {
    const { id, title } = sessionRenameSchema.parse(input)
    return this.mutateSession(id, (session) => {
      session.title = title
    })
  }

  async delete(input: { id: string } | string): Promise<boolean> {
    const { id } = sessionDeleteSchema.parse(typeof input === 'string' ? { id: input } : input)
    let deleted = false
    await this.store.update((sessions) => {
      const index = sessions.findIndex((session) => session.id === id)
      if (index >= 0) {
        sessions.splice(index, 1)
        deleted = true
      }
    })
    return deleted
  }

  async setContext(
    id: string,
    patch: SessionContextPatch & { toolsEnabled?: boolean }
  ): Promise<ChatSession> {
    const sessionId = idSchema.parse(id)
    return this.mutateSession(sessionId, (session) => {
      if (patch.mode !== undefined) session.mode = runModeSchema.parse(patch.mode)
      if (patch.knowledgeBaseId !== undefined) {
        session.knowledgeBaseId = patch.knowledgeBaseId === null
          ? undefined
          : idSchema.parse(patch.knowledgeBaseId)
      }
      if (patch.toolsEnabled !== undefined) session.toolsEnabled = patch.toolsEnabled
    })
  }

  async appendMessage(sessionId: string, message: ChatMessage): Promise<ChatMessage> {
    const id = idSchema.parse(sessionId)
    const parsed = chatMessageSchema.parse(message) as ChatMessage
    if (parsed.sessionId !== id) throw new Error('消息与会话不匹配')
    await this.mutateSession(id, (session) => {
      if (session.messages.some((item) => item.id === parsed.id)) {
        throw new Error('消息已存在')
      }
      session.messages.push(parsed)
    })
    return structuredClone(parsed)
  }

  async updateMessage(sessionId: string, messageId: string, patch: MessagePatch): Promise<ChatMessage> {
    const id = idSchema.parse(sessionId)
    const targetId = idSchema.parse(messageId)
    let updated: ChatMessage | undefined
    await this.mutateSession(id, (session) => {
      const message = session.messages.find((item) => item.id === targetId)
      if (!message) throw new Error('消息不存在')
      Object.assign(message, patch)
      updated = chatMessageSchema.parse(message) as ChatMessage
    })
    return structuredClone(updated as ChatMessage)
  }

  async truncateFromMessage(sessionId: string, messageId: string): Promise<ChatMessage[]> {
    const id = idSchema.parse(sessionId)
    const targetId = idSchema.parse(messageId)
    let removed: ChatMessage[] = []
    await this.mutateSession(id, (session) => {
      const index = session.messages.findIndex((message) => message.id === targetId)
      if (index < 0) throw new Error('消息不存在')
      removed = session.messages.splice(index)
    })
    return structuredClone(removed)
  }

  private async mutateSession(id: string, mutator: (session: ChatSession) => void): Promise<ChatSession> {
    let updated: ChatSession | undefined
    await this.store.update((sessions) => {
      const session = sessions.find((item) => item.id === id)
      if (!session) throw new Error('会话不存在')
      mutator(session)
      session.updatedAt = this.now()
      updated = chatSessionSchema.parse(session) as ChatSession
    })
    return structuredClone(updated as ChatSession)
  }
}
