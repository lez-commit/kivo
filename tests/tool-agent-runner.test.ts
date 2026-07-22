import { describe, expect, it, vi } from 'vitest'
import { LangChainToolAgentRunner } from '../src/main/agent/tool-agent-runner'
import type { ToolRuntimeDependency } from '../src/main/services/chat-service'
import type { ToolDefinition } from '../src/shared/types'

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let result = ''
  for await (const chunk of stream) result += chunk
  return result
}

describe('LangChainToolAgentRunner offline behavior', () => {
  it('does not start a lazy tool connection when the request is already stopped', async () => {
    const runtime: ToolRuntimeDependency = {
      listTools: vi.fn(() => []),
      getState: () => ({ connected: false, serverName: 'test', serverVersion: '1', tools: [] }),
      callTool: vi.fn(),
      waitForApproval: vi.fn()
    }
    const controller = new AbortController()
    controller.abort()
    const runner = new LangChainToolAgentRunner({ config: () => ({ baseUrl: '', model: '', apiKey: '', temperature: 0 }) })

    await expect(collect(runner.stream({
      messages: [{ role: 'user', content: '查看系统信息' }],
      requestId: crypto.randomUUID(), sessionId: crypto.randomUUID(), maxRounds: 6,
      runtime, signal: controller.signal, onToolEvent: vi.fn()
    }))).rejects.toMatchObject({ name: 'AbortError' })
    expect(runtime.listTools).not.toHaveBeenCalled()
  })

  it('runs a read-only tool without confirmation', async () => {
    const definition: ToolDefinition = {
      name: 'get_system_info', description: 'system', enabled: true, requiresConfirmation: false, inputSchema: {}
    }
    const runtime: ToolRuntimeDependency = {
      listTools: () => [definition],
      getState: () => ({ connected: true, serverName: 'test', serverVersion: '1', tools: [definition] }),
      callTool: vi.fn(async () => ({ platform: 'darwin' })),
      waitForApproval: vi.fn(async () => true)
    }
    const runner = new LangChainToolAgentRunner({ config: () => ({ baseUrl: '', model: '', apiKey: '', temperature: 0 }) })
    const output = await collect(runner.stream({
      messages: [{ role: 'user', content: '查看系统信息' }],
      requestId: crypto.randomUUID(), sessionId: crypto.randomUUID(), maxRounds: 6,
      runtime, signal: new AbortController().signal, onToolEvent: vi.fn()
    }))
    expect(output).toContain('darwin')
    expect(runtime.callTool).toHaveBeenCalledOnce()
    expect(runtime.waitForApproval).not.toHaveBeenCalled()
  })

  it('does not run save_note when confirmation is rejected', async () => {
    const definition: ToolDefinition = {
      name: 'save_note', description: 'save', enabled: true, requiresConfirmation: true, inputSchema: {}
    }
    const runtime: ToolRuntimeDependency = {
      listTools: () => [definition],
      getState: () => ({ connected: true, serverName: 'test', serverVersion: '1', tools: [definition] }),
      callTool: vi.fn(),
      waitForApproval: vi.fn(async () => false)
    }
    const runner = new LangChainToolAgentRunner({ config: () => ({ baseUrl: '', model: '', apiKey: '', temperature: 0 }) })
    const output = await collect(runner.stream({
      messages: [{ role: 'user', content: '保存一条笔记：今天完成知识库测试' }],
      requestId: crypto.randomUUID(), sessionId: crypto.randomUUID(), maxRounds: 6,
      runtime, signal: new AbortController().signal, onToolEvent: vi.fn()
    }))
    expect(output).toContain('用户拒绝')
    expect(runtime.callTool).not.toHaveBeenCalled()
  })
})
