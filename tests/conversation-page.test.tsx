// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatSession, ToolCallEvent } from '../src/shared/types'
import { ConversationPage } from '../src/renderer/src/pages/ConversationPage'
import { useAppStore } from '../src/renderer/src/store/appStore'

const session: ChatSession = {
  id: 'session-active',
  title: '工具验证',
  createdAt: 1,
  updatedAt: 2,
  mode: 'tools',
  toolsEnabled: true,
  messages: [
    {
      id: 'message-user',
      sessionId: 'session-active',
      role: 'user',
      content: '请保存这份笔记',
      createdAt: 1,
      status: 'complete',
      requestId: 'request-active'
    },
    {
      id: 'message-assistant',
      sessionId: 'session-active',
      role: 'assistant',
      content: '已整理为笔记。',
      createdAt: 2,
      status: 'complete',
      requestId: 'request-active'
    }
  ]
}

const toolCall: ToolCallEvent = {
  id: 'tool-event-active',
  requestId: 'request-active',
  sessionId: 'session-active',
  toolCallId: 'tool-call-active',
  toolName: 'save_note',
  args: { title: '回归测试', content: '稳定渲染' },
  status: 'awaiting-confirmation'
}

describe('ConversationPage', () => {
  let scrollTo: ReturnType<typeof vi.fn>

  beforeEach(() => {
    scrollTo = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: scrollTo
    })
    useAppStore.setState({
      loading: false,
      view: 'chat',
      sidebarCollapsed: false,
      activeSessionId: session.id,
      sessions: [session],
      activeRequests: {},
      toolCalls: [toolCall]
    })
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
    vi.restoreAllMocks()
  })

  it('stably renders messages and tool calls across store updates', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    render(createElement(ConversationPage))

    expect(screen.getByRole('heading', { name: '工具验证' })).toBeTruthy()
    expect(screen.getByText('请保存这份笔记')).toBeTruthy()
    expect(screen.getByText('已整理为笔记。')).toBeTruthy()
    expect(screen.getByLabelText('工具调用：save_note')).toBeTruthy()
    expect(screen.getByText('需要确认')).toBeTruthy()

    act(() => {
      useAppStore.setState({
        sidebarCollapsed: true,
        toolCalls: [{ ...toolCall, status: 'success', result: { saved: true } }]
      })
    })

    expect(screen.getByLabelText('展开侧边栏')).toBeTruthy()
    expect(screen.getByText('已完成')).toBeTruthy()
    expect(screen.getByText(/"saved": true/)).toBeTruthy()
    expect(consoleError.mock.calls.flat().join(' ')).not.toMatch(/getSnapshot|Maximum update depth/)
  })

  it('follows streaming updates immediately and only smooth-scrolls when generation finishes', () => {
    const streamingRequestId = 'request-streaming'
    const streamingSession: ChatSession = {
      ...session,
      mode: 'chat',
      messages: [
        ...session.messages,
        {
          id: 'message-user-next',
          sessionId: session.id,
          role: 'user',
          content: '继续说明',
          createdAt: 3,
          status: 'complete',
          requestId: streamingRequestId
        },
        {
          id: 'message-assistant-streaming',
          sessionId: session.id,
          role: 'assistant',
          content: '第一段',
          createdAt: 4,
          status: 'streaming',
          requestId: streamingRequestId
        }
      ]
    }
    useAppStore.setState({
      sessions: [streamingSession],
      activeRequests: { [session.id]: streamingRequestId },
      toolCalls: []
    })

    render(createElement(ConversationPage))
    const scrollArea = screen.getByTestId('conversation-scroll-area')
    let assignedScrollTop = 0
    Object.defineProperties(scrollArea, {
      scrollHeight: { configurable: true, value: 1200 },
      scrollTop: {
        configurable: true,
        get: () => assignedScrollTop,
        set: (value: number) => { assignedScrollTop = value }
      }
    })

    act(() => {
      useAppStore.setState({
        sessions: [{
          ...streamingSession,
          messages: streamingSession.messages.map((message) => message.id === 'message-assistant-streaming'
            ? { ...message, content: '第一段，第二段' }
            : message)
        }]
      })
    })
    expect(assignedScrollTop).toBe(1200)
    expect(scrollTo).not.toHaveBeenCalled()

    act(() => {
      useAppStore.setState((state) => ({
        activeRequests: {},
        sessions: state.sessions.map((current) => ({
          ...current,
          messages: current.messages.map((message) => message.id === 'message-assistant-streaming'
            ? { ...message, status: 'complete' as const }
            : message)
        }))
      }))
    })

    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1200, behavior: 'smooth' })
  })
})
