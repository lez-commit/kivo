import { describe, expect, it, vi } from 'vitest'
import { AgentLoop, type AgentPlanner, type AgentToolRuntime } from '../src/main/agent/agent-loop'
import type { ToolDefinition } from '../src/shared/types'

const tool: ToolDefinition = {
  name: 'get_system_info',
  description: 'system',
  enabled: true,
  requiresConfirmation: false,
  inputSchema: {}
}

describe('AgentLoop', () => {
  it('returns after tool result is sent back to the planner', async () => {
    let calls = 0
    const planner: AgentPlanner = {
      plan: vi.fn(async ({ messages }): Promise<import('../src/main/agent/agent-loop').AgentTurn> => {
        calls += 1
        return calls === 1
          ? { content: '', toolCalls: [{ id: 'call-1', name: 'get_system_info', args: {} }] }
          : { content: `完成：${messages.at(-1)?.content}`, toolCalls: [] }
      })
    }
    const runtime: AgentToolRuntime = {
      listTools: () => [tool],
      requestConfirmation: vi.fn(async () => true),
      call: vi.fn(async () => ({ platform: 'test' }))
    }
    const result = await new AgentLoop().run({
      requestId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      messages: [{ role: 'user', content: '系统信息' }],
      planner,
      runtime,
      signal: new AbortController().signal,
      onToolEvent: vi.fn()
    })
    expect(result.rounds).toBe(2)
    expect(result.content).toContain('platform')
    expect(runtime.call).toHaveBeenCalledOnce()
  })

  it('never executes a rejected side-effect tool', async () => {
    const saveTool: ToolDefinition = { ...tool, name: 'save_note', requiresConfirmation: true }
    let calls = 0
    const runtime: AgentToolRuntime = {
      listTools: () => [saveTool],
      requestConfirmation: vi.fn(async () => false),
      call: vi.fn()
    }
    const planner: AgentPlanner = {
      plan: async () => {
        calls += 1
        return calls === 1
          ? { content: '', toolCalls: [{ id: 'save-1', name: 'save_note', args: { title: 'x', content: 'y' } }] }
          : { content: '已取消保存。', toolCalls: [] }
      }
    }
    const result = await new AgentLoop().run({
      requestId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      messages: [{ role: 'user', content: '保存' }],
      planner,
      runtime,
      signal: new AbortController().signal,
      onToolEvent: vi.fn()
    })
    expect(result.content).toBe('已取消保存。')
    expect(runtime.call).not.toHaveBeenCalled()
  })

  it('enforces the six round ceiling', async () => {
    const planner: AgentPlanner = {
      plan: async () => ({ content: '', toolCalls: [{ id: crypto.randomUUID(), name: 'get_system_info', args: {} }] })
    }
    const runtime: AgentToolRuntime = {
      listTools: () => [tool],
      requestConfirmation: async () => true,
      call: async () => ({ ok: true })
    }
    const result = await new AgentLoop(6).run({
      requestId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      messages: [{ role: 'user', content: 'loop' }],
      planner,
      runtime,
      signal: new AbortController().signal,
      onToolEvent: vi.fn()
    })
    expect(result.rounds).toBe(6)
    expect(result.content).toContain('6 轮上限')
  })
})
