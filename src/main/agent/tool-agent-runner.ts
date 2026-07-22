import { randomUUID } from 'node:crypto'
import type { BaseMessage } from '@langchain/core/messages'
import type { ToolCallEvent, ToolDefinition } from '../../shared/types'
import type {
  ProviderMessage,
  ProviderRuntimeConfig
} from '../services/provider'
import { MockProvider } from '../services/provider'
import type {
  ToolAgentRunner,
  ToolAgentStreamInput,
  ToolRuntimeDependency
} from '../services/chat-service'

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
      ? (part as { text: string }).text
      : ''))
    .join('')
}

function toMessages(
  messages: ProviderMessage[],
  messageTypes: typeof import('@langchain/core/messages')
): BaseMessage[] {
  const { AIMessage, HumanMessage, SystemMessage } = messageTypes
  return messages.map((message) => {
    if (message.role === 'system') return new SystemMessage(message.content)
    if (message.role === 'assistant') return new AIMessage(message.content)
    if (message.role === 'tool') return new HumanMessage(`[工具结果]\n${message.content}`)
    return new HumanMessage(message.content)
  })
}

function asOpenAITool(tool: ToolDefinition): Record<string, unknown> {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema
    }
  }
}

function assertRuntime(runtime: ToolRuntimeDependency | undefined): ToolRuntimeDependency {
  if (!runtime) throw new Error('工具运行时未就绪')
  return runtime
}

function abortIfNeeded(signal: AbortSignal): void {
  if (signal.aborted) {
    const error = new Error('生成已停止')
    error.name = 'AbortError'
    throw error
  }
}

function inferMockTool(content: string, tools: ToolDefinition[]): { name: ToolDefinition['name']; args: Record<string, unknown> } | undefined {
  const enabled = new Set(tools.filter((tool) => tool.enabled).map((tool) => tool.name))
  const fileMatch = content.match(/(?:读取|打开|查看)\s*["“']?([^"”'\s]+\.(?:md|txt))/i)
  if (fileMatch?.[1] && enabled.has('read_text_file')) {
    return { name: 'read_text_file', args: { relativePath: fileMatch[1] } }
  }
  if (/(保存|写入).{0,8}(笔记|记录)|save_note/i.test(content) && enabled.has('save_note')) {
    const body = content.split(/[：:]/).slice(1).join(':').trim() || content
    return { name: 'save_note', args: { title: 'Kivo 笔记', content: body } }
  }
  if (/(列出|有哪些).{0,8}(文件|资料)|list_workspace_files/i.test(content) && enabled.has('list_workspace_files')) {
    return { name: 'list_workspace_files', args: { relativePath: '.', maxDepth: 2 } }
  }
  if (/(系统信息|系统版本|设备信息|get_system_info|Node.*版本)/i.test(content) && enabled.has('get_system_info')) {
    return { name: 'get_system_info', args: {} }
  }
  return undefined
}

function summarizeToolResult(name: ToolDefinition['name'], result: unknown): string {
  const serialized = typeof result === 'string' ? result : JSON.stringify(result, null, 2)
  return [`工具 \`${name}\` 已执行完成。`, '', '```json', serialized || '{}', '```'].join('\n')
}

export interface LangChainToolAgentRunnerOptions {
  config: () => ProviderRuntimeConfig
}

export class LangChainToolAgentRunner implements ToolAgentRunner {
  constructor(private readonly options: LangChainToolAgentRunnerOptions) {}

  async *stream(input: ToolAgentStreamInput): AsyncIterable<string> {
    const runtime = assertRuntime(input.runtime)
    abortIfNeeded(input.signal)
    const tools = (await runtime.listTools(input.signal)).filter((tool) => tool.enabled)
    abortIfNeeded(input.signal)
    const config = this.options.config()
    if (!config.apiKey.trim()) {
      yield* this.runMock(input, runtime, tools)
      return
    }

    const [{ ChatOpenAI }, messageTypes] = await Promise.all([
      import('@langchain/openai'),
      import('@langchain/core/messages')
    ])
    abortIfNeeded(input.signal)
    const model = new ChatOpenAI({
      apiKey: config.apiKey,
      model: config.model,
      temperature: config.temperature,
      configuration: config.baseUrl ? { baseURL: config.baseUrl } : undefined
    })
    const modelWithTools = model.bindTools(tools.map(asOpenAITool) as never[])
    const messages = toMessages(input.messages, messageTypes)
    const maxRounds = Math.min(6, Math.max(1, input.maxRounds))

    for (let round = 1; round <= maxRounds; round += 1) {
      abortIfNeeded(input.signal)
      const response = await modelWithTools.invoke(messages, { signal: input.signal })
      const toolCalls = response.tool_calls ?? []
      messages.push(response)
      if (toolCalls.length === 0) {
        const content = contentToText(response.content) || '已完成。'
        for (let offset = 0; offset < content.length; offset += 12) {
          abortIfNeeded(input.signal)
          yield content.slice(offset, offset + 12)
        }
        return
      }

      for (const toolCall of toolCalls) {
        abortIfNeeded(input.signal)
        const definition = tools.find((tool) => tool.name === toolCall.name)
        const callId = toolCall.id || randomUUID()
        if (!definition) {
          messages.push(new messageTypes.ToolMessage({ content: JSON.stringify({ ok: false, error: '工具不存在或已禁用' }), tool_call_id: callId }))
          continue
        }
        const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args as Record<string, unknown> : {}
        const result = await this.executeTool(input, runtime, definition, callId, args)
        messages.push(new messageTypes.ToolMessage({ content: JSON.stringify(result), tool_call_id: callId }))
      }
    }
    yield `工具调用已达到 ${maxRounds} 轮上限，已停止继续执行。`
  }

  private async *runMock(
    input: ToolAgentStreamInput,
    runtime: ToolRuntimeDependency,
    tools: ToolDefinition[]
  ): AsyncIterable<string> {
    const lastUser = [...input.messages].reverse().find((message) => message.role === 'user')?.content ?? ''
    const inferred = inferMockTool(lastUser, tools)
    if (!inferred) {
      yield* new MockProvider().stream({ messages: input.messages, signal: input.signal })
      return
    }
    const definition = tools.find((tool) => tool.name === inferred.name)
    if (!definition) throw new Error('工具不存在或已禁用')
    const result = await this.executeTool(input, runtime, definition, randomUUID(), inferred.args)
    const content = result.ok
      ? summarizeToolResult(definition.name, result.result)
      : `工具 \`${definition.name}\` 未执行：${result.error}`
    for (let offset = 0; offset < content.length; offset += 8) {
      abortIfNeeded(input.signal)
      yield content.slice(offset, offset + 8)
    }
  }

  private async executeTool(
    input: ToolAgentStreamInput,
    runtime: ToolRuntimeDependency,
    definition: ToolDefinition,
    toolCallId: string,
    args: Record<string, unknown>
  ): Promise<{ ok: boolean; result?: unknown; error?: string }> {
    const base: ToolCallEvent = {
      id: randomUUID(),
      requestId: input.requestId,
      sessionId: input.sessionId,
      toolCallId,
      toolName: definition.name,
      args,
      status: definition.requiresConfirmation ? 'awaiting-confirmation' : 'pending'
    }
    input.onToolEvent(base)
    if (definition.requiresConfirmation) {
      const allowed = await runtime.waitForApproval({
        requestId: input.requestId,
        sessionId: input.sessionId,
        toolCallId,
        toolName: definition.name,
        args
      }, input.signal)
      if (!allowed) {
        input.onToolEvent({ ...base, status: 'rejected', finishedAt: Date.now() })
        return { ok: false, error: '用户拒绝执行工具' }
      }
    }
    const running: ToolCallEvent = { ...base, status: 'running', startedAt: Date.now() }
    input.onToolEvent(running)
    try {
      const result = await runtime.callTool(definition.name, args, input.signal)
      input.onToolEvent({ ...running, status: 'success', result, finishedAt: Date.now() })
      return { ok: true, result }
    } catch (error) {
      const message = error instanceof Error ? error.message : '工具执行失败'
      input.onToolEvent({ ...running, status: 'error', error: message, finishedAt: Date.now() })
      return { ok: false, error: message }
    }
  }
}
