import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { BrowserWindow } from 'electron'
import type { ChatStreamEvent, ImportProgressEvent, ToolDefinition } from '../shared/types'
import { createEmbeddingProvider, KnowledgeService } from './knowledge'
import { LangChainToolAgentRunner } from './agent/tool-agent-runner'
import { McpClientService } from './mcp/mcp-client.service'
import { ToolApprovalService } from './mcp/tool-approval.service'
import {
  ArtifactService,
  ChatService,
  createChatProvider,
  SessionService,
  SettingsService,
  type ToolRuntimeDependency
} from './services'

export class MainRuntime {
  readonly settings = new SettingsService()
  readonly sessions: SessionService
  readonly artifacts: ArtifactService
  readonly knowledge: KnowledgeService
  readonly approvals = new ToolApprovalService()
  readonly chat: ChatService
  private mcp: McpClientService
  private readonly fallbackRoot: string
  private readonly notesRoot: string

  constructor(readonly dataDir: string) {
    this.sessions = new SessionService(path.join(dataDir, 'sessions.json'))
    this.artifacts = new ArtifactService(path.join(dataDir, 'artifacts.json'))
    this.fallbackRoot = path.join(dataDir, 'authorized-workspace')
    this.notesRoot = path.join(dataDir, 'exported-artifacts')

    const current = this.settings.getPublicSettings()
    const embedding = this.settings.getProviderRuntimeConfig('embedding')
    this.knowledge = new KnowledgeService({
      dataDir,
      authorizedRoot: current.authorizedRoot,
      embeddingProvider: createEmbeddingProvider(embedding),
      onProgress: (event) => this.broadcastImportProgress(event)
    })
    this.mcp = new McpClientService(current.authorizedRoot || this.fallbackRoot, this.notesRoot)

    const toolRuntime: ToolRuntimeDependency = {
      listTools: () => this.mcp.getState().tools,
      getState: () => this.mcp.getState(),
      callTool: (name, args, signal) => this.mcp.callTool(name, args, signal),
      waitForApproval: (request, signal) => this.approvals.wait(request.requestId, request.toolCallId, signal)
    }
    this.chat = new ChatService({
      sessions: this.sessions,
      provider: () => createChatProvider(this.settings.getProviderRuntimeConfig('chat')),
      knowledge: this.knowledge,
      tools: toolRuntime,
      toolAgent: new LangChainToolAgentRunner({ config: () => this.settings.getProviderRuntimeConfig('chat') }),
      maxAgentRounds: 6,
      onEvent: (event) => this.broadcastChatEvent(event)
    })
  }

  async initialize(): Promise<void> {
    await Promise.all([mkdir(this.fallbackRoot, { recursive: true }), mkdir(this.notesRoot, { recursive: true })])
    await this.knowledge.initialize()
    await this.mcp.connect()
  }

  async refreshProviderConfiguration(): Promise<void> {
    const settings = this.settings.getPublicSettings()
    this.knowledge.setAuthorizedRoot(settings.authorizedRoot)
    this.knowledge.setEmbeddingProvider(createEmbeddingProvider(this.settings.getProviderRuntimeConfig('embedding')))
  }

  async setAuthorizedRoot(root?: string): Promise<void> {
    this.knowledge.setAuthorizedRoot(root)
    await this.mcp.disconnect()
    this.mcp = new McpClientService(root || this.fallbackRoot, this.notesRoot)
    await this.mcp.connect()
  }

  getToolsState() {
    return this.mcp.getState()
  }

  setToolEnabled(name: string, enabled: boolean) {
    return this.mcp.setEnabled(name, enabled)
  }

  confirmTool(requestId: string, toolCallId: string, allowed: boolean): void {
    this.approvals.respond(requestId, toolCallId, allowed)
  }

  async dispose(): Promise<void> {
    for (const active of this.chat.getActiveRequests()) {
      this.chat.stop({ requestId: active.requestId, sessionId: active.sessionId })
      this.approvals.cancelRequest(active.requestId)
    }
    this.approvals.dispose()
    await this.mcp.disconnect()
  }

  private broadcastChatEvent(event: ChatStreamEvent): void {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('chat:event', event)
    }
  }

  private broadcastImportProgress(event: ImportProgressEvent): void {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('knowledge:progress', event)
    }
  }
}

export function isKnownToolName(value: string): value is ToolDefinition['name'] {
  return ['list_workspace_files', 'read_text_file', 'save_note', 'get_system_info'].includes(value)
}
