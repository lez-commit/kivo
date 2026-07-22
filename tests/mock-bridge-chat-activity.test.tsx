// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatStreamEvent } from '../src/shared/types'
import { bridge } from '../src/renderer/src/lib/bridge'

describe('mock chat activity events', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('holds reading, thinking, and generating long enough to be perceived before tokens', async () => {
    vi.useFakeTimers()
    const events: ChatStreamEvent[] = []
    const unsubscribe = bridge.chat.onEvent((event) => events.push(event))

    await bridge.chat.send({
      requestId: '77777777-7777-4777-8777-777777777777',
      sessionId: '88888888-8888-4888-8888-888888888888',
      content: '请根据资料回答',
      mode: 'knowledge',
      knowledgeBaseId: '99999999-9999-4999-8999-999999999999'
    })

    expect(events.map((event) => event.type === 'activity' ? event.phase : event.type)).toEqual(['reading'])

    await vi.advanceTimersByTimeAsync(599)
    expect(events.flatMap((event) => event.type === 'activity' ? [event.phase] : [])).toEqual(['reading'])

    await vi.advanceTimersByTimeAsync(1)
    expect(events.flatMap((event) => event.type === 'activity' ? [event.phase] : [])).toEqual(['reading', 'thinking'])

    await vi.advanceTimersByTimeAsync(600)
    expect(events.flatMap((event) => event.type === 'activity' ? [event.phase] : [])).toEqual(['reading', 'thinking', 'generating'])
    expect(events.some((event) => event.type === 'token')).toBe(false)

    await vi.advanceTimersByTimeAsync(479)
    expect(events.some((event) => event.type === 'token')).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(events.some((event) => event.type === 'token')).toBe(true)

    await vi.runAllTimersAsync()
    unsubscribe()

    const phases = events.flatMap((event) => event.type === 'activity' ? [event.phase] : [])
    const generatingIndex = events.findIndex(
      (event) => event.type === 'activity' && event.phase === 'generating'
    )
    expect(phases).toEqual(['reading', 'thinking', 'generating'])
    expect(phases.filter((phase) => phase === 'generating')).toHaveLength(1)
    expect(generatingIndex).toBeLessThan(events.findIndex((event) => event.type === 'token'))
    expect(events.at(-1)?.type).toBe('complete')
  })

  it('holds the tool phase between thinking and generation in the browser mock', async () => {
    vi.useFakeTimers()
    const events: ChatStreamEvent[] = []
    const unsubscribe = bridge.chat.onEvent((event) => events.push(event))

    await bridge.chat.send({
      requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sessionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      content: '读取系统信息',
      mode: 'tools'
    })

    expect(events.flatMap((event) => event.type === 'activity' ? [event.phase] : [])).toEqual(['thinking'])
    await vi.advanceTimersByTimeAsync(599)
    expect(events.some((event) => event.type === 'tool')).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(events.find((event) => event.type === 'tool')).toMatchObject({
      type: 'tool',
      tool: { status: 'running' }
    })

    await vi.advanceTimersByTimeAsync(699)
    expect(events.flatMap((event) => event.type === 'activity' ? [event.phase] : [])).toEqual(['thinking'])

    await vi.advanceTimersByTimeAsync(1)
    expect(events.flatMap((event) => event.type === 'activity' ? [event.phase] : [])).toEqual(['thinking', 'generating'])
    expect(events.some((event) => event.type === 'token')).toBe(false)

    await vi.runAllTimersAsync()
    unsubscribe()
    expect(events.at(-1)?.type).toBe('complete')
  })
})
