import { beforeEach, describe, expect, it, vi } from 'vitest'

const sdk = vi.hoisted(() => ({
  connect: vi.fn(async () => undefined),
  close: vi.fn(async () => undefined),
  listTools: vi.fn(async () => ({
    tools: [
      { name: 'read_text_file', description: '读取文件', inputSchema: {} },
      { name: 'save_note', description: '保存笔记', inputSchema: {} }
    ]
  }))
}))

vi.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: class {
    connect = sdk.connect
    close = sdk.close
    listTools = sdk.listTools
  }
}))

vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  getDefaultEnvironment: () => ({}),
  StdioClientTransport: class {}
}))

import { McpClientService } from '../src/main/mcp/mcp-client.service'

describe('McpClientService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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
