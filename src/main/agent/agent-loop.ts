import { randomUUID } from 'node:crypto'
import type { ToolCallEvent, ToolDefinition } from '../../shared/types'

export interface AgentToolCall {
  id: string
  name: ToolDefinition['name']
  args: Record<string, unknown>
}

export interface AgentTurn {
  content: string
  toolCalls: AgentToolCall[]
}

export interface AgentPlanner {
  plan(input: {
    messages: Array<{ role: 'user' | 'assistant' | 'tool'; content: string; toolCallId?: string }>
    tools: ToolDefinition[]
    signal: AbortSignal
  }): Promise<AgentTurn>
}

export interface AgentToolRuntime {
  listTools(): ToolDefinition[]
  requestConfirmation(event: ToolCallEvent, signal: AbortSignal): Promise<boolean>
  call(name: ToolDefinition['name'], args: Record<string, unknown>, signal: AbortSignal): Promise<unknown>
}

export interface AgentLoopEventHandler {
  (event: ToolCallEvent): void
}

export interface AgentLoopResult {
  content: string
  messages: Array<{ role: 'user' | 'assistant' | 'tool'; content: string; toolCallId?: string }>
  rounds: number
}

export class AgentLoop {
  constructor(private readonly maxRounds = 6) {}

  async run(input: {
    requestId: string
    sessionId: string
    messages: Array<{ role: 'user' | 'assistant' | 'tool'; content: string; toolCallId?: string }>
    planner: AgentPlanner
    runtime: AgentToolRuntime
    signal: AbortSignal
    onToolEvent: AgentLoopEventHandler
  }): Promise<AgentLoopResult> {
    const messages = [...input.messages]

    for (let round = 1; round <= this.maxRounds; round += 1) {
      this.assertNotAborted(input.signal)
      const turn = await input.planner.plan({ messages, tools: input.runtime.listTools(), signal: input.signal })
      messages.push({ role: 'assistant', content: turn.content })
      if (turn.toolCalls.length === 0) return { content: turn.content, messages, rounds: round }

      for (const toolCall of turn.toolCalls) {
        this.assertNotAborted(input.signal)
        const definition = input.runtime.listTools().find((tool) => tool.name === toolCall.name && tool.enabled)
        if (!definition) {
          messages.push({ role: 'tool', toolCallId: toolCall.id, content: JSON.stringify({ ok: false, error: '工具不存在或已禁用' }) })
          continue
        }
        const event: ToolCallEvent = {
          id: randomUUID(),
          requestId: input.requestId,
          sessionId: input.sessionId,
          toolCallId: toolCall.id,
          toolName: toolCall.name,
          args: toolCall.args,
          status: definition.requiresConfirmation ? 'awaiting-confirmation' : 'pending'
        }
        input.onToolEvent(event)

        if (definition.requiresConfirmation) {
          const allowed = await input.runtime.requestConfirmation(event, input.signal)
          if (!allowed) {
            const rejected = { ...event, status: 'rejected' as const, finishedAt: Date.now() }
            input.onToolEvent(rejected)
            messages.push({ role: 'tool', toolCallId: toolCall.id, content: JSON.stringify({ ok: false, error: '用户拒绝执行工具' }) })
            continue
          }
        }

        const running = { ...event, status: 'running' as const, startedAt: Date.now() }
        input.onToolEvent(running)
        try {
          const result = await input.runtime.call(toolCall.name, toolCall.args, input.signal)
          input.onToolEvent({ ...running, status: 'success', result, finishedAt: Date.now() })
          messages.push({ role: 'tool', toolCallId: toolCall.id, content: JSON.stringify({ ok: true, result }) })
        } catch (error) {
          const message = error instanceof Error ? error.message : '工具执行失败'
          input.onToolEvent({ ...running, status: 'error', error: message, finishedAt: Date.now() })
          messages.push({ role: 'tool', toolCallId: toolCall.id, content: JSON.stringify({ ok: false, error: message }) })
        }
      }
    }

    return {
      content: `工具调用已达到 ${this.maxRounds} 轮上限，已停止继续执行。`,
      messages,
      rounds: this.maxRounds
    }
  }

  private assertNotAborted(signal: AbortSignal): void {
    if (signal.aborted) throw new DOMException('生成已停止', 'AbortError')
  }
}
