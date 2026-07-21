// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Composer } from '../src/renderer/src/components/Composer'
import { useAppStore } from '../src/renderer/src/store/appStore'
import { BUILTIN_SKILLS } from '../src/shared/skills'
import type { ChatSession } from '../src/shared/types'

const session: ChatSession = {
  id: '11111111-1111-4111-8111-111111111111',
  title: '资料问答',
  createdAt: 1,
  updatedAt: 1,
  mode: 'knowledge',
  toolsEnabled: true,
  messages: []
}

describe('Composer knowledge requirements', () => {
  beforeEach(() => {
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
})
