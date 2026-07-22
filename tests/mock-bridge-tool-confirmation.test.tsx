// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatRequest, ChatStreamEvent, ToolCallEvent } from '../src/shared/types'
import { bridge } from '../src/renderer/src/lib/bridge'

const toolEvents = (events: ChatStreamEvent[]): ToolCallEvent[] => events.flatMap((event) =>
  event.type === 'tool' ? [event.tool] : []
)

const completedContent = (events: ChatStreamEvent[]): string | undefined => [...events].reverse().find(
  (event): event is Extract<ChatStreamEvent, { type: 'complete' }> => event.type === 'complete'
)?.message.content

const saveRequest = (requestId: string, sessionId: string): ChatRequest => ({
  requestId,
  sessionId,
  content: '请保存这份笔记',
  mode: 'tools'
})

describe('mock tool confirmation lifecycle', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits indefinitely for an explicit decision instead of completing on its own', async () => {
    vi.useFakeTimers()
    const request = saveRequest(
      '10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001'
    )
    const events: ChatStreamEvent[] = []
    const unsubscribe = bridge.chat.onEvent((event) => events.push(event))

    await bridge.chat.send(request)
    await vi.advanceTimersByTimeAsync(600)

    expect(toolEvents(events)).toMatchObject([{ status: 'awaiting-confirmation' }])

    await vi.advanceTimersByTimeAsync(120_000)

    expect(events.some((event) => event.type === 'start')).toBe(false)
    expect(events.some((event) => event.type === 'complete')).toBe(false)

    await bridge.chat.stop(request.requestId, request.sessionId)
    unsubscribe()

    expect(toolEvents(events).at(-1)).toMatchObject({
      status: 'rejected',
      error: '请求已停止，工具未执行'
    })
    expect(events.at(-1)).toMatchObject({ type: 'stopped' })
  })

  it('runs only after allow and completes with a matching saved-note answer', async () => {
    vi.useFakeTimers()
    const request = saveRequest(
      '10000000-0000-4000-8000-000000000002',
      '20000000-0000-4000-8000-000000000002'
    )
    const events: ChatStreamEvent[] = []
    const unsubscribe = bridge.chat.onEvent((event) => events.push(event))

    await bridge.chat.send(request)
    await vi.advanceTimersByTimeAsync(600)
    const awaiting = toolEvents(events).at(-1)
    expect(awaiting?.status).toBe('awaiting-confirmation')

    await bridge.tools.confirm('wrong-request-id', awaiting!.toolCallId, true)
    expect(toolEvents(events).map((tool) => tool.status)).toEqual(['awaiting-confirmation'])

    await bridge.tools.confirm(request.requestId, awaiting!.toolCallId, true)
    expect(toolEvents(events).map((tool) => tool.status)).toEqual(['awaiting-confirmation', 'running'])
    expect(events.some((event) => event.type === 'start')).toBe(false)

    await vi.advanceTimersByTimeAsync(699)
    expect(toolEvents(events).at(-1)?.status).toBe('running')
    expect(events.some((event) => event.type === 'start')).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(toolEvents(events).at(-1)).toMatchObject({
      status: 'success',
      result: { saved: true, path: '成果/Kivo 笔记.md' }
    })
    expect(events.some((event) => event.type === 'start')).toBe(true)

    await vi.runAllTimersAsync()
    unsubscribe()

    expect(events.at(-1)?.type).toBe('complete')
    expect(completedContent(events)).toContain('笔记已保存到 Kivo 成果目录')
  })

  it('keeps rejection status and explains that the note was not written', async () => {
    vi.useFakeTimers()
    const request = saveRequest(
      '10000000-0000-4000-8000-000000000003',
      '20000000-0000-4000-8000-000000000003'
    )
    const events: ChatStreamEvent[] = []
    const unsubscribe = bridge.chat.onEvent((event) => events.push(event))

    await bridge.chat.send(request)
    await vi.advanceTimersByTimeAsync(600)
    const awaiting = toolEvents(events).at(-1)!

    await bridge.tools.confirm(request.requestId, awaiting.toolCallId, false)

    expect(toolEvents(events).map((tool) => tool.status)).toEqual(['awaiting-confirmation', 'rejected'])
    expect(toolEvents(events).at(-1)?.error).toBe('用户已拒绝执行')
    expect(events.some((event) => event.type === 'start')).toBe(true)

    await vi.runAllTimersAsync()
    unsubscribe()

    expect(events.at(-1)?.type).toBe('complete')
    expect(completedContent(events)).toContain('未执行')
    expect(completedContent(events)).toContain('没有写入任何位置')
  })

  it('stops during the thinking prelude, suppresses later work, and isolates the session pair', async () => {
    vi.useFakeTimers()
    const request = saveRequest(
      '10000000-0000-4000-8000-000000000004',
      '20000000-0000-4000-8000-000000000004'
    )
    const events: ChatStreamEvent[] = []
    const unsubscribe = bridge.chat.onEvent((event) => events.push(event))

    await bridge.chat.send(request)
    await vi.advanceTimersByTimeAsync(250)

    await bridge.chat.stop(request.requestId, 'wrong-session-id')
    expect(events.some((event) => event.type === 'stopped')).toBe(false)

    await bridge.chat.stop(request.requestId, request.sessionId)
    await vi.runAllTimersAsync()
    unsubscribe()

    expect(events.filter((event) => event.type === 'stopped')).toHaveLength(1)
    expect(events.some((event) => event.type === 'start' || event.type === 'complete')).toBe(false)
    expect(toolEvents(events)).toEqual([])
  })

  it('ignores a late allow after stop instead of returning the tool to running', async () => {
    vi.useFakeTimers()
    const request = saveRequest(
      '10000000-0000-4000-8000-000000000005',
      '20000000-0000-4000-8000-000000000005'
    )
    const events: ChatStreamEvent[] = []
    const unsubscribe = bridge.chat.onEvent((event) => events.push(event))

    await bridge.chat.send(request)
    await vi.advanceTimersByTimeAsync(600)
    const staleTool = toolEvents(events).at(-1)!

    await bridge.chat.stop(request.requestId, request.sessionId)
    await bridge.tools.confirm(request.requestId, staleTool.toolCallId, true)
    await vi.runAllTimersAsync()
    unsubscribe()

    expect(toolEvents(events).map((tool) => tool.status)).toEqual(['awaiting-confirmation', 'rejected'])
    expect(events.some((event) => event.type === 'start' || event.type === 'complete')).toBe(false)
  })
})
