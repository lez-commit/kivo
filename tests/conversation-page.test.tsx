// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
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
  let resizeObserverCallback: ResizeObserverCallback | undefined
  let observe: ReturnType<typeof vi.fn>
  let disconnect: ReturnType<typeof vi.fn>
  let cancelAnimationFrame: ReturnType<typeof vi.fn>
  let nextAnimationFrameId: number
  let animationFrames: Map<number, FrameRequestCallback>

  beforeEach(() => {
    scrollTo = vi.fn()
    resizeObserverCallback = undefined
    observe = vi.fn()
    disconnect = vi.fn()
    cancelAnimationFrame = vi.fn((id: number) => {
      animationFrames.delete(id)
    })
    nextAnimationFrameId = 1
    animationFrames = new Map()

    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        resizeObserverCallback = callback
      }

      observe = observe
      unobserve = vi.fn()
      disconnect = disconnect
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock)
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
      const id = nextAnimationFrameId++
      animationFrames.set(id, callback)
      return id
    }))
    vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrame)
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
    vi.unstubAllGlobals()
  })

  const flushAnimationFrames = (): void => {
    const pendingFrames = [...animationFrames.entries()]
    animationFrames.clear()
    pendingFrames.forEach(([id, callback]) => callback(id))
  }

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

  it('keeps unsent composer drafts isolated by active session', () => {
    const secondarySessionId = 'session-secondary'
    const secondarySession: ChatSession = {
      ...session,
      id: secondarySessionId,
      title: '第二个会话',
      messages: session.messages.map((message, index) => ({
        ...message,
        id: `secondary-message-${index}`,
        sessionId: secondarySessionId,
        requestId: `secondary-request-${index}`
      }))
    }
    render(createElement(ConversationPage))

    const composer = screen.getByRole('textbox', { name: '输入问题或任务' }) as HTMLTextAreaElement
    fireEvent.change(composer, { target: { value: '只属于第一个会话的草稿' } })
    expect(composer.value).toBe('只属于第一个会话的草稿')

    act(() => {
      useAppStore.setState({
        activeSessionId: secondarySessionId,
        sessions: [session, secondarySession]
      })
    })

    expect(screen.getByRole('heading', { name: '第二个会话' })).toBeTruthy()
    expect(composer.value).toBe('')

    fireEvent.change(composer, { target: { value: '只属于第二个会话的草稿' } })
    act(() => {
      useAppStore.setState({ activeSessionId: session.id })
    })
    expect(composer.value).toBe('只属于第一个会话的草稿')

    act(() => {
      useAppStore.setState({ activeSessionId: secondarySessionId })
    })
    expect(composer.value).toBe('只属于第二个会话的草稿')
  })

  it('keeps every conversation avatar at one stable size and gives the active request the only complex animation', () => {
    const requestId = 'request-avatar-state'
    const avatarSession: ChatSession = {
      ...session,
      mode: 'knowledge',
      messages: [
        ...session.messages,
        {
          id: 'message-user-avatar',
          sessionId: session.id,
          role: 'user',
          content: '读取资料',
          createdAt: 3,
          status: 'complete',
          requestId
        },
        {
          id: 'message-assistant-avatar',
          sessionId: session.id,
          role: 'assistant',
          content: '',
          createdAt: 4,
          status: 'streaming',
          requestId
        }
      ]
    }
    useAppStore.setState({
      sessions: [avatarSession],
      activeRequests: { [session.id]: requestId },
      chatActivities: { [session.id]: { requestId, phase: 'reading' } },
      toolCalls: []
    })

    const { container } = render(createElement(ConversationPage))
    const historicalAvatar = container.querySelector('[data-kivo-avatar][data-state="idle"]')
    const activeAvatar = container.querySelector('[data-kivo-avatar][data-state="reading"]')

    expect(historicalAvatar?.getAttribute('data-animation')).toBe('static')
    expect((historicalAvatar as HTMLElement | null)?.style.width).toBe('36px')
    expect(activeAvatar?.getAttribute('data-animation')).toBe('reading')
    expect((activeAvatar as HTMLElement | null)?.style.width).toBe('36px')
    expect(screen.getByText('Kivo 正在读取资料')).toBeTruthy()

    act(() => {
      useAppStore.setState({
        chatActivities: { [session.id]: { requestId, phase: 'thinking' } }
      })
    })
    expect(container.querySelector('[data-kivo-avatar][data-state="thinking"]')?.getAttribute('data-animation')).toBe('thinking')
    expect(screen.getByText('Kivo 正在思考')).toBeTruthy()

    act(() => {
      useAppStore.setState({
        toolCalls: [{ ...toolCall, requestId, status: 'awaiting-confirmation' }]
      })
    })
    expect(screen.getByText('Kivo 正在等待工具确认')).toBeTruthy()
    expect(container.querySelectorAll('[data-animation="tool"]')).toHaveLength(0)

    act(() => {
      useAppStore.setState({
        toolCalls: [{ ...toolCall, requestId, status: 'running' }]
      })
    })
    expect(screen.getByText('Kivo 正在调用工具')).toBeTruthy()
    expect(container.querySelectorAll('[data-animation="tool"]')).toHaveLength(1)
  })

  it('plays terminal avatar feedback once, then returns the message to a static avatar', () => {
    vi.useFakeTimers()
    const requestId = 'request-avatar-feedback'
    const streamingSession: ChatSession = {
      ...session,
      messages: [
        ...session.messages,
        {
          id: 'message-assistant-feedback',
          sessionId: session.id,
          role: 'assistant',
          content: '正在完成',
          createdAt: 3,
          status: 'streaming',
          requestId
        }
      ]
    }
    useAppStore.setState({
      sessions: [streamingSession],
      activeRequests: { [session.id]: requestId },
      chatActivities: { [session.id]: { requestId, phase: 'generating' } },
      toolCalls: []
    })

    const { container } = render(createElement(ConversationPage))
    expect(container.querySelector('[data-state="generating"]')?.getAttribute('data-animation')).toBe('generating')

    act(() => {
      useAppStore.setState({
        activeRequests: {},
        chatActivities: {},
        sessions: [{
          ...streamingSession,
          messages: streamingSession.messages.map((message) => message.requestId === requestId
            ? { ...message, status: 'complete' as const }
            : message)
        }]
      })
    })

    expect(container.querySelector('[data-state="success"]')?.getAttribute('data-animation')).toBe('success')
    act(() => vi.advanceTimersByTime(520))
    expect(container.querySelector('[data-state="success"]')).toBeNull()
    expect(container.querySelectorAll('[data-animation="static"]')).not.toHaveLength(0)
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

  it('keeps the conversation pinned after message layout height changes later', () => {
    render(createElement(ConversationPage))
    const scrollArea = screen.getByTestId('conversation-scroll-area')
    let assignedScrollTop = 0
    let scrollHeight = 1200
    Object.defineProperties(scrollArea, {
      clientHeight: { configurable: true, get: () => 500 },
      scrollHeight: { configurable: true, get: () => scrollHeight },
      scrollTop: {
        configurable: true,
        get: () => assignedScrollTop,
        set: (value: number) => { assignedScrollTop = value }
      }
    })
    assignedScrollTop = 700

    scrollHeight = 1255
    act(() => {
      resizeObserverCallback?.([], {} as ResizeObserver)
    })

    expect(assignedScrollTop).toBe(700)
    act(() => flushAnimationFrames())
    expect(assignedScrollTop).toBe(1255)
  })

  it('does not pull the reader back when they have scrolled away from the bottom', () => {
    render(createElement(ConversationPage))
    const scrollArea = screen.getByTestId('conversation-scroll-area')
    let assignedScrollTop = 500
    Object.defineProperties(scrollArea, {
      clientHeight: { configurable: true, get: () => 400 },
      scrollHeight: { configurable: true, get: () => 1600 },
      scrollTop: {
        configurable: true,
        get: () => assignedScrollTop,
        set: (value: number) => { assignedScrollTop = value }
      }
    })
    fireEvent.scroll(scrollArea)

    act(() => {
      resizeObserverCallback?.([], {} as ResizeObserver)
      flushAnimationFrames()
    })

    expect(assignedScrollTop).toBe(500)
  })

  it('pauses token following after the reader scrolls up and resumes near the bottom', () => {
    const streamingRequestId = 'request-following'
    const streamingSession: ChatSession = {
      ...session,
      messages: [
        ...session.messages,
        {
          id: 'message-assistant-following',
          sessionId: session.id,
          role: 'assistant',
          content: '第一段',
          createdAt: 3,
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
    let assignedScrollTop = 500
    let scrollHeight = 1600
    Object.defineProperties(scrollArea, {
      clientHeight: { configurable: true, get: () => 400 },
      scrollHeight: { configurable: true, get: () => scrollHeight },
      scrollTop: {
        configurable: true,
        get: () => assignedScrollTop,
        set: (value: number) => { assignedScrollTop = value }
      }
    })

    fireEvent.scroll(scrollArea)
    act(() => {
      useAppStore.setState({
        sessions: [{
          ...streamingSession,
          messages: streamingSession.messages.map((message) => message.id === 'message-assistant-following'
            ? { ...message, content: '第一段，第二段' }
            : message)
        }]
      })
    })
    expect(assignedScrollTop).toBe(500)

    assignedScrollTop = 1110
    fireEvent.scroll(scrollArea)
    scrollHeight = 1700
    act(() => {
      useAppStore.setState((state) => ({
        sessions: state.sessions.map((current) => ({
          ...current,
          messages: current.messages.map((message) => message.id === 'message-assistant-following'
            ? { ...message, content: '第一段，第二段，第三段' }
            : message)
        }))
      }))
    })

    expect(assignedScrollTop).toBe(1700)
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('disconnects layout observation and cancels pending scrolling on unmount', () => {
    const { unmount } = render(createElement(ConversationPage))

    act(() => {
      resizeObserverCallback?.([], {} as ResizeObserver)
    })
    expect(animationFrames.size).toBe(1)

    unmount()

    expect(observe).toHaveBeenCalledTimes(1)
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(cancelAnimationFrame).toHaveBeenCalledTimes(1)
    expect(animationFrames.size).toBe(0)
  })
})
