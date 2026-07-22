// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatStreamEvent } from '../src/shared/types'
import { bridge, createDefaultBootstrap, loadMockBootstrap, saveMockBootstrap } from '../src/renderer/src/lib/bridge'

const encoder = new TextEncoder()

const configureChat = async (): Promise<void> => {
  await bridge.settings.save({
    chat: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    embedding: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'text-embedding-v4' },
    temperature: 0.3,
    theme: 'light'
  })
}

describe('web bridge real chat', () => {
  beforeEach(async () => {
    localStorage.clear()
    await configureChat()
  })

  afterEach(async () => {
    await bridge.settings.saveApiKey('chat', '')
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('keeps the API key in memory while streaming real provider events', async () => {
    const apiKey = 'sk-browser-memory-only'
    await bridge.settings.saveApiKey('chat', apiKey)
    expect(localStorage.getItem('kivo:mock-data:v2')).not.toContain(apiKey)

    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"真实"}}]}\n\n'))
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"回答"}}]}\n\ndata: [DONE]\n\n'))
          controller.close()
        }
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } }
    ))
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const completed = new Promise<void>((resolve) => {
      const unsubscribe = bridge.chat.onEvent((event) => {
        events.push(event)
        if (event.type === 'complete') {
          unsubscribe()
          resolve()
        }
      })
    })

    await bridge.chat.send({
      requestId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
      content: '你好',
      mode: 'chat'
    })
    await completed

    expect(events.flatMap((event) => event.type === 'token' ? [event.token] : [])).toEqual(['真实', '回答'])
    expect(events.at(-1)).toMatchObject({ type: 'complete', message: { content: '真实回答' } })
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: `Bearer ${apiKey}` })
  })

  it('aborts an active provider request without emitting a late error', async () => {
    await bridge.settings.saveApiKey('chat', 'sk-stop-test')
    let requestSignal: AbortSignal | undefined
    vi.stubGlobal('fetch', vi.fn((_url: string | URL, init?: RequestInit) => {
      requestSignal = init?.signal as AbortSignal
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      })
    }))

    const events: ChatStreamEvent[] = []
    const unsubscribe = bridge.chat.onEvent((event) => events.push(event))
    const requestId = '33333333-3333-4333-8333-333333333333'
    const sessionId = '44444444-4444-4444-8444-444444444444'

    await bridge.chat.send({ requestId, sessionId, content: '停止测试', mode: 'chat' })
    await bridge.chat.stop(requestId, sessionId)
    await Promise.resolve()
    unsubscribe()

    expect(requestSignal?.aborted).toBe(true)
    expect(events.filter((event) => event.type === 'stopped')).toHaveLength(1)
    expect(events.some((event) => event.type === 'error')).toBe(false)
  })

  it('marks persisted in-flight messages as stopped after a page reload', () => {
    const snapshot = createDefaultBootstrap()
    snapshot.sessions = [{
      id: '55555555-5555-4555-8555-555555555555',
      title: '刷新恢复',
      createdAt: 1,
      updatedAt: 1,
      mode: 'chat',
      toolsEnabled: true,
      messages: [{
        id: '66666666-6666-4666-8666-666666666666',
        sessionId: '55555555-5555-4555-8555-555555555555',
        role: 'assistant',
        content: '已经生成的部分',
        createdAt: 1,
        status: 'streaming',
        requestId: '77777777-7777-4777-8777-777777777777'
      }]
    }]
    saveMockBootstrap(snapshot)

    expect(loadMockBootstrap().sessions[0]?.messages[0]).toMatchObject({
      content: '已经生成的部分',
      status: 'stopped'
    })
  })

  it('uses the shared structured Skill contract and accepts the generated artifact', async () => {
    await bridge.settings.saveApiKey('chat', 'sk-skill-test')
    const content = [
      '## 会议概览',
      '项目周会。',
      '## 讨论要点',
      '- 讨论上线范围。',
      '## 决策',
      '- 先发布聊天版。',
      '## 行动项',
      '- 完成部署。',
      '## 待确认',
      '- 暂无。'
    ].join('\n\n')
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`))
          controller.close()
        }
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } }
    ))
    vi.stubGlobal('fetch', fetchMock)

    const completed = new Promise<string>((resolve) => {
      const unsubscribe = bridge.chat.onEvent((event) => {
        if (event.type !== 'complete') return
        unsubscribe()
        resolve(event.message.content)
      })
    })
    await bridge.chat.send({
      requestId: '88888888-8888-4888-8888-888888888888',
      sessionId: '99999999-9999-4999-8999-999999999999',
      content: '整理这段会议记录',
      mode: 'smart',
      skillId: 'meeting-minutes'
    })

    const generated = await completed
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      messages: Array<{ role: string; content: string }>
    }
    expect(requestBody.messages[0]?.content).toContain('模板版本 1.0.0')
    expect(requestBody.messages[0]?.content).toContain('Markdown 二级标题')
    await expect(bridge.artifacts.create({
      title: '会议纪要',
      content: generated,
      skillId: 'meeting-minutes'
    })).resolves.toMatchObject({ title: '会议纪要', content: generated })
  })

  it('aborts provider work when its session is deleted', async () => {
    await bridge.settings.saveApiKey('chat', 'sk-delete-test')
    let requestSignal: AbortSignal | undefined
    vi.stubGlobal('fetch', vi.fn((_url: string | URL, init?: RequestInit) => {
      requestSignal = init?.signal as AbortSignal
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      })
    }))
    const sessionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    await bridge.chat.send({
      requestId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      sessionId,
      content: '删除会话',
      mode: 'chat'
    })

    await bridge.sessions.remove(sessionId)
    await Promise.resolve()

    expect(requestSignal?.aborted).toBe(true)
  })
})
