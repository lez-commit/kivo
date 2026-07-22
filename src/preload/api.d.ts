import type {
  AppBootstrap,
  Artifact,
  ChatRequest,
  ChatSession,
  ChatStreamEvent,
  ImportProgressEvent,
  KnowledgeBase,
  KnowledgeImportFilesResult,
  PublicSettings,
  SessionContextPatch,
  TestConnectionResult,
  ToolConnectionState,
  ToolDefinition
} from '../shared/types'

export interface DeskMindAPI {
  app: {
    bootstrap(): Promise<AppBootstrap>
    chooseDirectory(): Promise<string | undefined>
    openExternal(url: string): Promise<void>
  }
  sessions: {
    create(title?: string): Promise<ChatSession>
    rename(id: string, title: string): Promise<ChatSession>
    setContext(id: string, patch: SessionContextPatch): Promise<ChatSession>
    remove(id: string): Promise<void>
  }
  chat: {
    send(request: ChatRequest): Promise<{ requestId: string }>
    stop(requestId: string, sessionId: string): Promise<void>
    regenerate(sessionId: string, messageId: string, requestId: string): Promise<{ requestId: string }>
    onEvent(callback: (event: ChatStreamEvent) => void): () => void
  }
  settings: {
    get(): Promise<PublicSettings>
    save(settings: Omit<PublicSettings, 'chat' | 'embedding' | 'authorizedRoot'> & {
      chat: Omit<PublicSettings['chat'], 'hasApiKey'>
      embedding: Omit<PublicSettings['embedding'], 'hasApiKey'>
    }): Promise<PublicSettings>
    saveApiKey(provider: 'chat' | 'embedding', apiKey: string): Promise<PublicSettings>
    testConnection(provider: 'chat' | 'embedding'): Promise<TestConnectionResult>
  }
  knowledge: {
    create(name: string): Promise<KnowledgeBase>
    rename(id: string, name: string): Promise<KnowledgeBase>
    remove(id: string): Promise<void>
    importFiles(knowledgeBaseId: string): Promise<KnowledgeImportFilesResult>
    importUrl(knowledgeBaseId: string, url: string): Promise<KnowledgeBase>
    onProgress(callback: (event: ImportProgressEvent) => void): () => void
  }
  artifacts: {
    create(input: { title: string; content: string; skillId?: string; sourceSessionId?: string }): Promise<Artifact>
    update(id: string, patch: { title?: string; content?: string }): Promise<Artifact>
    remove(id: string): Promise<void>
    export(id: string): Promise<string | undefined>
  }
  tools: {
    getState(): Promise<ToolConnectionState>
    connect(): Promise<ToolConnectionState>
    reconnect(): Promise<ToolConnectionState>
    setEnabled(name: ToolDefinition['name'], enabled: boolean): Promise<ToolConnectionState>
    confirm(requestId: string, toolCallId: string, allowed: boolean): Promise<void>
  }
}

declare global {
  interface Window {
    deskMind?: DeskMindAPI
  }
}

export {}
