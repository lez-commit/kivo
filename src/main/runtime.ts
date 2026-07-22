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
    this.mcp = new McpClientService(
      current.authorizedRoot || this.fallbackRoot,
      this.notesRoot,
      this.settings.getToolEnabledPreferences()
    )

    const toolRuntime: ToolRuntimeDependency = {
      listTools: (signal) => this.mcp.listTools(signal),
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
  }

  async refreshProviderConfiguration(): Promise<void> {
    const settings = this.settings.getPublicSettings()
    this.knowledge.setAuthorizedRoot(settings.authorizedRoot)
    this.knowledge.setEmbeddingProvider(createEmbeddingProvider(this.settings.getProviderRuntimeConfig('embedding')))
  }

  async setAuthorizedRoot(root?: string): Promise<void> {
    this.knowledge.setAuthorizedRoot(root)
    const previous = this.mcp
    this.mcp = new McpClientService(
      root || this.fallbackRoot,
      this.notesRoot,
      this.settings.getToolEnabledPreferences()
    )
    await previous.dispose()
  }

  getToolsState() {
    return this.mcp.getState()
  }

  setToolEnabled(name: ToolDefinition['name'], enabled: boolean) {
    this.settings.setToolEnabled({ name, enabled })
    return this.mcp.setEnabled(name, enabled)
  }

  connectTools() {
    return this.mcp.connect()
  }

  reconnectTools() {
    return this.mcp.reconnect()
  }

  confirmTool(requestId: string, toolCallId: string, allowed: boolean): void {
    this.approvals.respond(requestId, toolCallId, allowed)
  }

  async dispose(): Promise<void> {
    const activeRequests = this.chat.getActiveRequests()
    const chatShutdown = this.chat.shutdown()
    const mcpShutdown = this.mcp.dispose()
    for (const active of activeRequests) this.approvals.cancelRequest(active.requestId)
    this.approvals.dispose()
    await Promise.all([chatShutdown, mcpShutdown])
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
