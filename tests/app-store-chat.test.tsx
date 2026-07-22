// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatMessage, ChatSession, ChatStreamEvent, ToolCallEvent } from '../src/shared/types'
import { bridge } from '../src/renderer/src/lib/bridge'
import { useAppStore } from '../src/renderer/src/store/appStore'

const sessionId = '11111111-1111-4111-8111-111111111111'
const knowledgeBaseId = '22222222-2222-4222-8222-222222222222'

function message(
  id: string,
  role: ChatMessage['role'],
  content: string,
  status: ChatMessage['status'] = 'complete'
): ChatMessage {
  return {
    id,
    sessionId,
    role,
    content,
    status,
    createdAt: 1
  }
}

function sessionWith(messages: ChatMessage[]): ChatSession {
  return {
    id: sessionId,
    title: '上下文测试',
    createdAt: 1,
    updatedAt: 1,
    mode: 'smart',
    toolsEnabled: true,
    messages
  }
}

describe('chat state consistency', () => {
  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true)
    useAppStore.setState({
      loading: false,
      view: 'chat',
      activeSessionId: sessionId,
      sessions: [sessionWith([])],
      activeRequests: {},
      toolCalls: []
    })
  })

  afterEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true)
    vi.restoreAllMocks()
  })

  it('persists mode and knowledge-base changes through the typed session bridge', async () => {
    const setContext = vi.spyOn(bridge.sessions, 'setContext').mockResolvedValue(sessionWith([]))

    await useAppStore.getState().setRunMode('knowledge')
    await useAppStore.getState().setKnowledgeBase(knowledgeBaseId)
    await useAppStore.getState().setKnowledgeBase(undefined)

    expect(setContext.mock.calls).toEqual([
      [sessionId, { mode: 'knowledge' }],
      [sessionId, { knowledgeBaseId }],
      [sessionId, { knowledgeBaseId: null }]
    ])
    expect(useAppStore.getState().sessions[0]).toMatchObject({
      mode: 'knowledge',
      knowledgeBaseId: undefined
    })
  })

  it('retries the selected error without duplicating its user message or retaining the suffix', async () => {
    const firstQuestion = message('user-1', 'user', '第一问')
    const failedAnswer = message('assistant-error', 'assistant', '服务错误', 'error')
    const laterQuestion = message('user-2', 'user', '第二问')
    const laterAnswer = message('assistant-2', 'assistant', '第二答')
    useAppStore.setState({
      sessions: [sessionWith([firstQuestion, failedAnswer, laterQuestion, laterAnswer])]
    })
    const regenerate = vi.spyOn(bridge.chat, 'regenerate').mockImplementation(
      async (_activeSessionId, _messageId, requestId) => ({ requestId })
    )

    await useAppStore.getState().retryLast(failedAnswer)

    expect(useAppStore.getState().sessions[0]?.messages).toEqual([firstQuestion])
    expect(useAppStore.getState().sessions[0]?.messages.filter((item) => item.role === 'user')).toHaveLength(1)
    expect(regenerate).toHaveBeenCalledWith(sessionId, failedAnswer.id, expect.any(String))
  })

  it('truncates an arbitrary assistant answer and every later turn before regenerating', async () => {
    const firstQuestion = message('user-1', 'user', '第一问')
    const firstAnswer = message('assistant-1', 'assistant', '第一答')
    const laterQuestion = message('user-2', 'user', '第二问')
    const laterAnswer = message('assistant-2', 'assistant', '第二答')
    useAppStore.setState({
      sessions: [sessionWith([firstQuestion, firstAnswer, laterQuestion, laterAnswer])]
    })
    const regenerate = vi.spyOn(bridge.chat, 'regenerate').mockImplementation(
      async (_activeSessionId, _messageId, requestId) => ({ requestId })
    )

    await useAppStore.getState().regenerate(firstAnswer)

    expect(useAppStore.getState().sessions[0]?.messages).toEqual([firstQuestion])
    expect(regenerate).toHaveBeenCalledWith(sessionId, firstAnswer.id, expect.any(String))
  })

  it('keeps transient activity isolated by both sessionId and requestId', () => {
    const secondSessionId = '33333333-3333-4333-8333-333333333333'
    const firstRequestId = '44444444-4444-4444-8444-444444444444'
    const secondRequestId = '55555555-5555-4555-8555-555555555555'
    useAppStore.setState({
      sessions: [sessionWith([]), { ...sessionWith([]), id: secondSessionId }],
      activeRequests: {
        [sessionId]: firstRequestId,
        [secondSessionId]: secondRequestId
      },
      chatActivities: {}
    })

    useAppStore.getState().handleChatEvent({
      type: 'activity',
      requestId: secondRequestId,
      sessionId,
      phase: 'reading'
    })
    expect(useAppStore.getState().chatActivities).toEqual({})

    useAppStore.getState().handleChatEvent({
      type: 'activity',
      requestId: firstRequestId,
      sessionId,
      phase: 'reading'
    })
    useAppStore.getState().handleChatEvent({
      type: 'activity',
      requestId: secondRequestId,
      sessionId: secondSessionId,
      phase: 'thinking'
    })

    expect(useAppStore.getState().chatActivities).toEqual({
      [sessionId]: { requestId: firstRequestId, phase: 'reading' },
      [secondSessionId]: { requestId: secondRequestId, phase: 'thinking' }
    })
  })

  it('clears transient activity on complete, stopped, and error without persisting it to messages', () => {
    const requestId = '66666666-6666-4666-8666-666666666666'
    const terminalTypes = ['complete', 'stopped', 'error'] as const

    for (const terminalType of terminalTypes) {
      useAppStore.setState({
        sessions: [sessionWith([])],
        activeRequests: { [sessionId]: requestId },
        chatActivities: { [sessionId]: { requestId, phase: 'generating' } }
      })
      let event: ChatStreamEvent
      if (terminalType === 'complete') {
        event = {
          type: 'complete',
          requestId,
          sessionId,
          message: { ...message('assistant-complete', 'assistant', '完成'), requestId }
        }
      } else if (terminalType === 'stopped') {
        event = { type: 'stopped', requestId, sessionId, messageId: 'assistant-stopped' }
      } else {
        event = { type: 'error', requestId, sessionId, error: '失败' }
      }

      useAppStore.getState().handleChatEvent(event)

      expect(useAppStore.getState().activeRequests).toEqual({})
      expect(useAppStore.getState().chatActivities).toEqual({})
      expect(useAppStore.getState().sessions[0]?.messages.every((item) => !('phase' in item))).toBe(true)
    }
  })

  it('preserves partial streamed content when a request fails', () => {
    const requestId = '67676767-6767-4767-8767-676767676767'
    useAppStore.setState({
      sessions: [sessionWith([{ ...message('partial', 'assistant', '已经生成的内容', 'streaming'), requestId }])],
      activeRequests: { [sessionId]: requestId }
    })

    useAppStore.getState().handleChatEvent({
      type: 'error',
      requestId,
      sessionId,
      messageId: 'partial',
      error: '网络连接中断'
    })

    expect(useAppStore.getState().sessions[0]?.messages[0]).toMatchObject({
      status: 'error',
      content: '已经生成的内容\n\n> 生成中断：网络连接中断'
    })
  })

  it('clears request state when deleting a generating session', async () => {
    const requestId = '68686868-6868-4868-8868-686868686868'
    const remove = vi.spyOn(bridge.sessions, 'remove').mockResolvedValue(undefined)
    useAppStore.setState({
      activeRequests: { [sessionId]: requestId },
      chatActivities: { [sessionId]: { requestId, phase: 'generating' } },
      toolCalls: [{
        id: 'tool-event',
        requestId,
        sessionId,
        toolCallId: 'tool-call',
        toolName: 'get_system_info',
        args: {},
        status: 'running'
      }]
    })

    await useAppStore.getState().deleteSession(sessionId)

    expect(remove).toHaveBeenCalledWith(sessionId)
    expect(useAppStore.getState().activeRequests).toEqual({})
    expect(useAppStore.getState().chatActivities).toEqual({})
    expect(useAppStore.getState().toolCalls).toEqual([])
  })

  it('adds explicit stopped feedback when generation ends before an assistant message starts', () => {
    const requestId = '77777777-7777-4777-8777-777777777777'
    const userMessage = { ...message('user-early-stop', 'user', '先停一下'), requestId }
    useAppStore.setState({
      sessions: [sessionWith([userMessage])],
      activeRequests: { [sessionId]: requestId },
      chatActivities: { [sessionId]: { requestId, phase: 'thinking' } }
    })

    useAppStore.getState().handleChatEvent({
      type: 'stopped',
      requestId,
      sessionId,
      messageId: ''
    })

    const stoppedMessage = useAppStore.getState().sessions[0]?.messages.at(-1)
    expect(stoppedMessage).toMatchObject({
      role: 'assistant',
      content: '',
      status: 'stopped',
      requestId
    })
    expect(useAppStore.getState().activeRequests).toEqual({})
    expect(useAppStore.getState().chatActivities).toEqual({})
  })

  it('ignores a stale confirmation after the request has stopped instead of restoring executing state', async () => {
    const requestId = '88888888-8888-4888-8888-888888888888'
    const awaitingTool: ToolCallEvent = {
      id: 'tool-event-stale',
      requestId,
      sessionId,
      toolCallId: 'tool-call-stale',
      toolName: 'save_note',
      args: { title: '笔记', content: '内容' },
      status: 'awaiting-confirmation'
    }
    useAppStore.setState({
      activeRequests: {},
      toolCalls: [{ ...awaitingTool, status: 'rejected', error: '请求已停止，工具未执行' }]
    })
    const confirm = vi.spyOn(bridge.tools, 'confirm')

    await useAppStore.getState().confirmTool(awaitingTool, true)

    expect(confirm).not.toHaveBeenCalled()
    expect(useAppStore.getState().toolCalls[0]).toMatchObject({
      status: 'rejected',
      error: '请求已停止，工具未执行'
    })
  })

  it.each([
    { mode: 'knowledge' as const, skillId: undefined, label: '资料问答' },
    { mode: 'chat' as const, skillId: 'find-answer' as const, label: '资料查找快捷任务' }
  ])('blocks $label before mutating the session when no knowledge base is selected', async ({ mode, skillId }) => {
    useAppStore.setState({
      sessions: [{ ...sessionWith([]), mode }],
      knowledgeBases: [],
      selectedSkillId: skillId
    })
    const send = vi.spyOn(bridge.chat, 'send')

    await useAppStore.getState().sendMessage('请根据资料回答', { skillId })

    expect(send).not.toHaveBeenCalled()
    expect(useAppStore.getState().sessions[0]?.messages).toEqual([])
    expect(useAppStore.getState().activeRequests).toEqual({})
    expect(useAppStore.getState().error).toBe('资料问答需要先选择知识库')
  })
})
