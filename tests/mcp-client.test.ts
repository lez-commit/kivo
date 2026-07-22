import { beforeEach, describe, expect, it, vi } from 'vitest'

const sdk = vi.hoisted(() => ({
  clientModuleLoads: 0,
  transportModuleLoads: 0,
  clientInstances: 0,
  transportInstances: 0,
  connect: vi.fn(async () => undefined),
  close: vi.fn<() => Promise<void>>(async () => undefined),
  callTool: vi.fn(async () => ({ isError: false, structuredContent: { ok: true } })),
  listTools: vi.fn(async () => ({
    tools: [
      { name: 'read_text_file', description: '读取文件', inputSchema: {} },
      { name: 'save_note', description: '保存笔记', inputSchema: {} }
    ]
  }))
}))

vi.mock('@modelcontextprotocol/sdk/client/index.js', () => {
  sdk.clientModuleLoads += 1
  return {
    Client: class {
      constructor() {
        sdk.clientInstances += 1
      }

      connect = sdk.connect
      close = sdk.close
      callTool = sdk.callTool
      listTools = sdk.listTools
    }
  }
})

vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => {
  sdk.transportModuleLoads += 1
  return {
    getDefaultEnvironment: () => ({}),
    StdioClientTransport: class {
      constructor() {
        sdk.transportInstances += 1
      }
    }
  }
})

import { McpClientService } from '../src/main/mcp/mcp-client.service'

describe('McpClientService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sdk.clientInstances = 0
    sdk.transportInstances = 0
  })

  it('does not load a client or transport until tools are first requested', async () => {
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes')

    expect(service.getState()).toMatchObject({ connected: false, tools: [] })
    expect(sdk.clientModuleLoads).toBe(0)
    expect(sdk.transportModuleLoads).toBe(0)
    expect(sdk.clientInstances).toBe(0)
    expect(sdk.transportInstances).toBe(0)
    expect(sdk.connect).not.toHaveBeenCalled()

    const tools = await service.listTools()

    expect(tools.map((tool) => tool.name)).toEqual(['read_text_file', 'save_note'])
    expect(sdk.clientModuleLoads).toBe(1)
    expect(sdk.transportModuleLoads).toBe(1)
    expect(sdk.clientInstances).toBe(1)
    expect(sdk.transportInstances).toBe(1)
    expect(sdk.connect).toHaveBeenCalledOnce()
  })

  it('connects lazily before a direct tool call', async () => {
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes')

    const result = await service.callTool('read_text_file', { relativePath: 'notes.md' })

    expect(sdk.connect).toHaveBeenCalledOnce()
    expect(sdk.callTool).toHaveBeenCalledWith(
      { name: 'read_text_file', arguments: { relativePath: 'notes.md' } },
      undefined,
      { signal: undefined }
    )
    expect(result).toEqual({ ok: true })
  })

  it('shares one in-flight connection across concurrent tool-list requests', async () => {
    let release: (() => void) | undefined
    sdk.connect.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      release = () => resolve(undefined)
    }))
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes')

    const first = service.listTools()
    const second = service.listTools()
    await vi.waitFor(() => expect(sdk.connect).toHaveBeenCalledOnce())
    release?.()
    await Promise.all([first, second])

    expect(sdk.clientInstances).toBe(1)
    expect(sdk.transportInstances).toBe(1)
    expect(sdk.listTools).toHaveBeenCalledOnce()
  })

  it('does not connect when a tool call is already aborted', async () => {
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes')
    const controller = new AbortController()
    controller.abort()

    await expect(service.callTool('read_text_file', { relativePath: 'notes.md' }, controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(sdk.connect).not.toHaveBeenCalled()
  })

  it('lets a caller stop waiting for the first lazy connection without spawning another client', async () => {
    let release: (() => void) | undefined
    sdk.connect.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      release = () => resolve(undefined)
    }))
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes')
    const controller = new AbortController()

    const listing = service.listTools(controller.signal)
    await vi.waitFor(() => expect(sdk.connect).toHaveBeenCalledOnce())
    controller.abort()

    await expect(listing).rejects.toMatchObject({ name: 'AbortError' })
    expect(sdk.clientInstances).toBe(1)
    release?.()
    await service.dispose()
  })

  it('does not publish a stale connected state when disconnected during startup', async () => {
    let release: (() => void) | undefined
    sdk.connect.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      release = () => resolve(undefined)
    }))
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes')

    const listing = service.listTools()
    await vi.waitFor(() => expect(sdk.connect).toHaveBeenCalledOnce())
    const disconnecting = service.disconnect()
    release?.()
    await Promise.all([listing, disconnecting])

    expect(service.getState().connected).toBe(false)
    expect(await listing).toEqual([])
    expect(sdk.close).toHaveBeenCalled()
  })

  it('does not create a replacement connection until an in-flight disconnect has finished', async () => {
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes')
    await service.connect()
    let finishClose: (() => void) | undefined
    sdk.close.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishClose = resolve
    }))

    const disconnecting = service.disconnect()
    await vi.waitFor(() => expect(sdk.close).toHaveBeenCalledOnce())
    const listing = service.listTools()
    await Promise.resolve()

    expect(sdk.clientInstances).toBe(1)
    expect(sdk.transportInstances).toBe(1)

    finishClose?.()
    await disconnecting
    await listing
    expect(sdk.clientInstances).toBe(2)
    expect(sdk.transportInstances).toBe(2)
    await service.dispose()
  })

  it('permanently refuses new connections once the service is disposed', async () => {
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes')
    await service.connect()
    let finishClose: (() => void) | undefined
    sdk.close.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishClose = resolve
    }))

    const disposing = service.dispose()
    await vi.waitFor(() => expect(sdk.close).toHaveBeenCalledOnce())
    const listing = service.listTools()
    const rejected = expect(listing).rejects.toThrow('MCP 服务已关闭')

    expect(sdk.clientInstances).toBe(1)
    finishClose?.()
    await disposing
    await rejected
    expect(sdk.clientInstances).toBe(1)
    expect(sdk.transportInstances).toBe(1)
  })

  it('disconnects, reconnects, and reapplies persisted and in-memory tool preferences', async () => {
    const service = new McpClientService('/tmp/kivo-workspace', '/tmp/kivo-notes', {
      read_text_file: false
    })

    const initial = await service.connect()
    expect(initial.tools).toMatchObject([
      { name: 'read_text_file', enabled: false },
      { name: 'save_note', enabled: true }
    ])

    service.setEnabled('save_note', false)
    const reconnected = await service.reconnect()

    expect(reconnected.connected).toBe(true)
    expect(reconnected.tools).toMatchObject([
      { name: 'read_text_file', enabled: false },
      { name: 'save_note', enabled: false }
    ])
    expect(sdk.close).toHaveBeenCalledOnce()
    expect(sdk.connect).toHaveBeenCalledTimes(2)
    expect(sdk.close.mock.invocationCallOrder[0]).toBeLessThan(sdk.connect.mock.invocationCallOrder[1]!)
  })
})
