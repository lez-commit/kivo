import path from 'node:path'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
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

function createAbortError(): DOMException {
  return new DOMException('已停止', 'AbortError')
}

async function waitForSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) throw createAbortError()
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(createAbortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

export class McpClientService {
  private client?: Client
  private transport?: StdioClientTransport
  private connectPromise?: Promise<ToolConnectionState>
  private disconnectPromise?: Promise<void>
  private connectionEpoch = 0
  private retired = false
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
    if (this.retired) throw new Error('MCP 服务已关闭')
    if (this.disconnectPromise) await this.disconnectPromise
    if (this.retired) throw new Error('MCP 服务已关闭')
    if (this.client && this.state.connected) return this.getState()
    if (this.connectPromise) return this.connectPromise

    const epoch = this.connectionEpoch
    const pending = this.openConnection(epoch)
    this.connectPromise = pending
    try {
      return await pending
    } finally {
      if (this.connectPromise === pending) this.connectPromise = undefined
    }
  }

  private async openConnection(epoch: number): Promise<ToolConnectionState> {
    let client: Client | undefined
    try {
      const [{ Client }, { getDefaultEnvironment, StdioClientTransport }] = await Promise.all([
        import('@modelcontextprotocol/sdk/client/index.js'),
        import('@modelcontextprotocol/sdk/client/stdio.js')
      ])
      if (this.retired || epoch !== this.connectionEpoch) return this.getState()

      const serverPath = path.join(__dirname, 'mcp-server.js')
      const transport = new StdioClientTransport({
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
      client = new Client({ name: 'kivo-desktop', version: '1.0.0' }, { capabilities: {} })
      this.transport = transport
      this.client = client
      await client.connect(transport)
      if (this.retired || epoch !== this.connectionEpoch || this.client !== client) {
        await client.close().catch(() => undefined)
        return this.getState()
      }
      const listed = await client.listTools()
      if (this.retired || epoch !== this.connectionEpoch || this.client !== client) {
        await client.close().catch(() => undefined)
        return this.getState()
      }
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
      if (epoch === this.connectionEpoch && (!client || this.client === client)) {
        this.client = undefined
        this.transport = undefined
        this.state = { ...this.state, connected: false, error: error instanceof Error ? error.message : '连接失败' }
      }
      await client?.close().catch(() => undefined)
    }
    return this.getState()
  }

  async listTools(signal?: AbortSignal): Promise<ToolDefinition[]> {
    const state = await waitForSignal(this.connect(), signal)
    return state.connected ? state.tools : []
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
    if (signal?.aborted) throw createAbortError()
    const state = await waitForSignal(this.connect(), signal)
    if (!this.client || !state.connected) throw new Error(state.error || 'MCP Server 未连接')
    const definition = state.tools.find((tool) => tool.name === name)
    if (!definition?.enabled) throw new Error('工具未启用')
    const parsed = schemas[name].parse(args) as Record<string, unknown>
    if (signal?.aborted) throw createAbortError()
    const result = await this.client.callTool({ name, arguments: parsed }, undefined, { signal })
    if (result.isError) throw new Error('工具执行失败')
    return result.structuredContent ?? result.content
  }

  async disconnect(): Promise<void> {
    if (this.disconnectPromise) return this.disconnectPromise
    const pending = this.closeConnection()
    this.disconnectPromise = pending
    try {
      await pending
    } finally {
      if (this.disconnectPromise === pending) this.disconnectPromise = undefined
    }
  }

  async dispose(): Promise<void> {
    this.retired = true
    await this.disconnect()
  }

  private async closeConnection(): Promise<void> {
    this.connectionEpoch += 1
    const client = this.client
    const connecting = this.connectPromise
    this.client = undefined
    this.transport = undefined
    this.state = { ...this.state, connected: false }
    if (client) await client.close().catch(() => undefined)
    await connecting?.catch(() => undefined)
    this.client = undefined
    this.transport = undefined
    this.state = { ...this.state, connected: false }
  }
}
