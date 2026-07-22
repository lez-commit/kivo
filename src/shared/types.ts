export type ThemeMode = 'light' | 'dark' | 'system'
export type RunMode = 'smart' | 'chat' | 'knowledge' | 'tools'
export type AppView = 'home' | 'chat' | 'knowledge' | 'skills' | 'artifacts' | 'tools' | 'settings'

export interface ProviderConfig {
  baseUrl: string
  model: string
  hasApiKey: boolean
}

export interface PublicSettings {
  chat: ProviderConfig
  embedding: ProviderConfig
  temperature: number
  theme: ThemeMode
  authorizedRoot?: string
}

export interface Citation {
  id: string
  sourceName: string
  sourceType: 'file' | 'web'
  sourceUrl?: string
  sourcePath?: string
  snippet: string
  score: number
  chunkIndex: number
}

export type MessageRole = 'user' | 'assistant' | 'tool'
export type MessageStatus = 'complete' | 'streaming' | 'error' | 'stopped'
export type ChatActivityPhase = 'reading' | 'thinking' | 'generating'

export interface ChatMessage {
  id: string
  sessionId: string
  role: MessageRole
  content: string
  createdAt: number
  status: MessageStatus
  citations?: Citation[]
  skillId?: string
  requestId?: string
}

export interface ChatSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  mode: RunMode
  knowledgeBaseId?: string
  toolsEnabled: boolean
  messages: ChatMessage[]
}

export interface SessionContextPatch {
  mode?: RunMode
  knowledgeBaseId?: string | null
}

export type SourceStatus = 'queued' | 'indexing' | 'ready' | 'error'

export interface KnowledgeSource {
  id: string
  knowledgeBaseId: string
  type: 'file' | 'web'
  name: string
  path?: string
  url?: string
  bytes: number
  chunkCount: number
  status: SourceStatus
  error?: string
  importedAt: number
}

export interface KnowledgeBase {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  chunkCount: number
  sources: KnowledgeSource[]
}

export interface SkillDefinition {
  id: 'find-answer' | 'summarize-document' | 'meeting-minutes' | 'study-notes'
  name: string
  description: string
  version: string
  promptTemplate: string
  outputSections: string[]
}

export interface Artifact {
  id: string
  title: string
  content: string
  skillId?: string
  sourceSessionId?: string
  createdAt: number
  updatedAt: number
}

export interface ToolDefinition {
  name: 'list_workspace_files' | 'read_text_file' | 'save_note' | 'get_system_info'
  description: string
  enabled: boolean
  requiresConfirmation: boolean
  inputSchema: Record<string, unknown>
}

export type ToolEnabledPreferences = Partial<Record<ToolDefinition['name'], boolean>>

export type ToolCallStatus = 'pending' | 'awaiting-confirmation' | 'running' | 'success' | 'error' | 'rejected'

export interface ToolCallEvent {
  id: string
  requestId: string
  sessionId: string
  toolCallId: string
  toolName: ToolDefinition['name']
  args: Record<string, unknown>
  status: ToolCallStatus
  result?: unknown
  error?: string
  startedAt?: number
  finishedAt?: number
}

export interface ChatRequest {
  requestId: string
  sessionId: string
  content: string
  mode: RunMode
  knowledgeBaseId?: string
  skillId?: SkillDefinition['id']
}

export type ChatStreamEvent =
  | { type: 'start'; requestId: string; sessionId: string; message: ChatMessage }
  | { type: 'activity'; requestId: string; sessionId: string; phase: ChatActivityPhase }
  | { type: 'token'; requestId: string; sessionId: string; messageId: string; token: string }
  | { type: 'tool'; requestId: string; sessionId: string; tool: ToolCallEvent }
  | { type: 'complete'; requestId: string; sessionId: string; message: ChatMessage }
  | { type: 'stopped'; requestId: string; sessionId: string; messageId: string }
  | { type: 'error'; requestId: string; sessionId: string; messageId?: string; error: string }

export interface ImportProgressEvent {
  knowledgeBaseId: string
  sourceId: string
  progress: number
  stage: 'reading' | 'parsing' | 'splitting' | 'embedding' | 'saving' | 'complete' | 'error'
  message: string
}

export interface KnowledgeImportFailure {
  sourceId?: string
  sourceName: string
  message: string
}

export interface KnowledgeImportFilesResult {
  knowledgeBase: KnowledgeBase
  failures: KnowledgeImportFailure[]
}

export interface ToolConnectionState {
  connected: boolean
  serverName: string
  serverVersion: string
  tools: ToolDefinition[]
  error?: string
}

export interface AppBootstrap {
  settings: PublicSettings
  sessions: ChatSession[]
  knowledgeBases: KnowledgeBase[]
  artifacts: Artifact[]
  skills: SkillDefinition[]
  tools: ToolConnectionState
}

export interface TestConnectionResult {
  ok: boolean
  latencyMs: number
  message: string
}
