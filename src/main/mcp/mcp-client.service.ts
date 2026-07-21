import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { ToolConnectionState, ToolDefinition, ToolEnabledPreferences } from '../../shared/types'
import {
  mcpListFilesSchema,
  mcpReadFileSchema,
  mcpSaveNoteSchema,
  mcpSystemInfoSchema
} from '../../shared/schemas'

const schemas = {
  list_workspace_files: mcpListFilesSchema,
  read_text_file: mcpReadFileSchema,
  save_note: mcpSaveNoteSchema,
  get_system_info: mcpSystemInfoSchema
}

const sideEffects = new Set<ToolDefinition['name']>(['save_note'])

export class McpClientService {
  private client?: Client
  private transport?: StdioClientTransport
  private state: ToolConnectionState = {
    connected: false,
    serverName: 'Kivo 本地工具',
    serverVersion: '1.0.0',
    tools: [],
    error: '尚未连接'
  }
  private readonly enabled = new Map<ToolDefinition['name'], boolean>()

  constructor(
    private readonly workspaceRoot: string,
    private readonly notesRoot: string,
    enabled: ToolEnabledPreferences = {}
  ) {
    for (const name of Object.keys(enabled) as ToolDefinition['name'][]) {
      const value = enabled[name]
      if (value !== undefined) this.enabled.set(name, value)
    }
  }

  async connect(): Promise<ToolConnectionState> {
    if (this.client) return this.getState()
    const serverPath = path.join(__dirname, 'mcp-server.js')
    this.transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      env: {
        ...getDefaultEnvironment(),
        ELECTRON_RUN_AS_NODE: '1',
        KIVO_WORKSPACE_ROOT: this.workspaceRoot,
        KIVO_NOTES_ROOT: this.notesRoot
      },
      stderr: 'pipe'
    })
    this.client = new Client({ name: 'kivo-desktop', version: '1.0.0' }, { capabilities: {} })
    try {
      await this.client.connect(this.transport)
      const listed = await this.client.listTools()
      const tools = listed.tools
        .filter((tool): tool is typeof tool & { name: ToolDefinition['name'] } => tool.name in schemas)
        .map<ToolDefinition>((tool) => ({
          name: tool.name,
          description: tool.description || '',
          enabled: this.enabled.get(tool.name) ?? true,
          requiresConfirmation: sideEffects.has(tool.name),
          inputSchema: tool.inputSchema as Record<string, unknown>
        }))
      this.state = { connected: true, serverName: 'Kivo 本地工具', serverVersion: '1.0.0', tools }
    } catch (error) {
      this.state = { ...this.state, connected: false, error: error instanceof Error ? error.message : '连接失败' }
      await this.disconnect()
    }
    return this.getState()
  }

  getState(): ToolConnectionState {
    return structuredClone(this.state)
  }

  setEnabled(name: ToolDefinition['name'], enabled: boolean): ToolConnectionState {
    this.enabled.set(name, enabled)
    this.state.tools = this.state.tools.map((tool) => (tool.name === name ? { ...tool, enabled } : tool))
    return this.getState()
  }

  async reconnect(): Promise<ToolConnectionState> {
    await this.disconnect()
    return this.connect()
  }

  async callTool(name: ToolDefinition['name'], args: unknown, signal?: AbortSignal): Promise<unknown> {
    const definition = this.state.tools.find((tool) => tool.name === name)
    if (!definition?.enabled) throw new Error('工具未启用')
    if (!this.client || !this.state.connected) throw new Error('MCP Server 未连接')
    const parsed = schemas[name].parse(args) as Record<string, unknown>
    if (signal?.aborted) throw new DOMException('已停止', 'AbortError')
    const result = await this.client.callTool({ name, arguments: parsed }, undefined, { signal })
    if (result.isError) throw new Error('工具执行失败')
    return result.structuredContent ?? result.content
  }

  async disconnect(): Promise<void> {
    const client = this.client
    this.client = undefined
    this.state = { ...this.state, connected: false }
    if (client) await client.close().catch(() => undefined)
    this.transport = undefined
  }
}
