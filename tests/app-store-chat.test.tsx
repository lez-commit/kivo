// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatMessage, ChatSession } from '../src/shared/types'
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
