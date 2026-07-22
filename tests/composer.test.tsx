// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Composer } from '../src/renderer/src/components/Composer'
import { bridge } from '../src/renderer/src/lib/bridge'
import { useAppStore } from '../src/renderer/src/store/appStore'
import { BUILTIN_SKILLS } from '../src/shared/skills'
import type { ChatSession, KnowledgeBase } from '../src/shared/types'

const session: ChatSession = {
  id: '11111111-1111-4111-8111-111111111111',
  title: '资料问答',
  createdAt: 1,
  updatedAt: 1,
  mode: 'knowledge',
  toolsEnabled: true,
  messages: []
}

const knowledgeBases: KnowledgeBase[] = [
  {
    id: '10000000-1000-4000-8000-100000000001',
    name: '产品资料',
    createdAt: 1,
    updatedAt: 1,
    chunkCount: 3,
    sources: []
  },
  {
    id: '10000000-1000-4000-8000-100000000002',
    name: '学习笔记',
    createdAt: 1,
    updatedAt: 1,
    chunkCount: 5,
    sources: []
  }
]

describe('Composer knowledge requirements', () => {
  beforeEach(() => {
    bridge.isWeb = false
    useAppStore.setState(useAppStore.getInitialState(), true)
    useAppStore.setState({
      loading: false,
      view: 'chat',
      activeSessionId: session.id,
      sessions: [session],
      knowledgeBases: [],
      skills: BUILTIN_SKILLS
    })
  })

  afterEach(() => {
    bridge.isWeb = true
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
  })

  it('shows an actionable warning and disables send until a knowledge base is selected', () => {
    const onSend = vi.fn()
    render(<Composer value="请根据资料回答" onChange={vi.fn()} onSend={onSend} variant="compact" />)

    expect(screen.getByRole('alert').textContent).toContain('资料问答需要知识库')
    const send = screen.getByRole('button', { name: '发送' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.click(send)
    expect(onSend).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '前往知识库' }))
    expect(useAppStore.getState().view).toBe('knowledge')
  })

  it('keeps selectors mutually exclusive and restores focus after Escape', async () => {
    useAppStore.setState({ sessions: [{ ...session, mode: 'smart' }] })
    render(<Composer value="" onChange={vi.fn()} onSend={vi.fn()} variant="workbench" />)

    const knowledgeButton = screen.getByRole('button', { name: '知识库：未选择' })
    const modeButton = screen.getByRole('button', { name: '智能选择' })

    fireEvent.click(knowledgeButton)
    expect(screen.getByRole('listbox', { name: '选择知识库' })).toBeTruthy()

    fireEvent.click(modeButton)
    expect(screen.queryByRole('listbox', { name: '选择知识库' })).toBeNull()
    const smartOption = screen.getByRole('menuitemradio', { name: /智能选择/ })
    const chatOption = screen.getByRole('menuitemradio', { name: /仅对话/ })
    await waitFor(() => expect(document.activeElement).toBe(smartOption))
    fireEvent.keyDown(smartOption, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(chatOption)
    fireEvent.keyDown(chatOption, { key: 'Escape' })

    expect(screen.queryByRole('menu')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(modeButton))
  })

  it('moves through selector options and restores trigger focus after selection', async () => {
    const setKnowledgeBase = vi.fn(async () => undefined)
    const setRunMode = vi.fn(async () => undefined)
    useAppStore.setState({
      sessions: [{ ...session, mode: 'smart', knowledgeBaseId: knowledgeBases[1]!.id }],
      knowledgeBases,
      setKnowledgeBase,
      setRunMode
    })
    render(<Composer value="" onChange={vi.fn()} onSend={vi.fn()} variant="workbench" />)

    const knowledgeButton = screen.getByRole('button', { name: '知识库：学习笔记' })
    fireEvent.click(knowledgeButton)
    const noKnowledge = screen.getByRole('option', { name: '不使用知识库' })
    const productKnowledge = screen.getByRole('option', { name: '产品资料' })
    const selectedKnowledge = screen.getByRole('option', { name: '学习笔记' })
    await waitFor(() => expect(document.activeElement).toBe(selectedKnowledge))

    fireEvent.keyDown(selectedKnowledge, { key: 'Home' })
    expect(document.activeElement).toBe(noKnowledge)
    fireEvent.keyDown(noKnowledge, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(selectedKnowledge)
    fireEvent.keyDown(selectedKnowledge, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(noKnowledge)
    fireEvent.keyDown(noKnowledge, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(productKnowledge)
    fireEvent.click(productKnowledge)

    expect(setKnowledgeBase).toHaveBeenCalledWith(knowledgeBases[0]!.id)
    await waitFor(() => expect(document.activeElement).toBe(knowledgeButton))

    const modeButton = screen.getByRole('button', { name: '智能选择' })
    fireEvent.click(modeButton)
    const smartOption = screen.getByRole('menuitemradio', { name: /智能选择/ })
    const toolsOption = screen.getByRole('menuitemradio', { name: /工具模式/ })
    await waitFor(() => expect(document.activeElement).toBe(smartOption))

    fireEvent.keyDown(smartOption, { key: 'End' })
    expect(document.activeElement).toBe(toolsOption)
    fireEvent.click(toolsOption)

    expect(setRunMode).toHaveBeenCalledWith('tools')
    await waitFor(() => expect(document.activeElement).toBe(modeButton))
  })

  it('limits the Web composer to real chat modes and desktop-only import actions', () => {
    bridge.isWeb = true
    useAppStore.setState({ sessions: [{ ...session, mode: 'smart' }] })
    render(<Composer value="你好" onChange={vi.fn()} onSend={vi.fn()} variant="workbench" />)

    expect(screen.queryByRole('button', { name: '知识库：未选择' })).toBeNull()
    expect((screen.getByRole('button', { name: '导入资料仅在桌面版可用' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '智能选择' }))
    expect(screen.getByRole('menuitemradio', { name: /仅对话/ })).toBeTruthy()
    expect(screen.queryByRole('menuitemradio', { name: /资料问答/ })).toBeNull()
    expect(screen.queryByRole('menuitemradio', { name: /工具模式/ })).toBeNull()
  })
})
