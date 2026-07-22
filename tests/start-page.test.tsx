// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StartPage } from '../src/renderer/src/pages/StartPage'
import { useAppStore } from '../src/renderer/src/store/appStore'
import { BUILTIN_SKILLS } from '../src/shared/skills'

describe('StartPage', () => {
  beforeEach(() => {
    useAppStore.setState({
      loading: false,
      view: 'home',
      sidebarCollapsed: false,
      activeSessionId: undefined,
      sessions: [],
      skills: []
    })
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
  })

  it('preserves the shared logo, composer, and draft while welcome expands into the workbench', () => {
    const { rerender } = render(<StartPage state="welcome" />)
    const logo = screen.getByRole('img', { name: 'Kivo' })
    const composer = screen.getByRole('region', { name: '消息输入区' })
    const input = screen.getByRole('textbox', { name: '输入问题或任务' }) as HTMLTextAreaElement

    fireEvent.change(input, { target: { value: '保留这段草稿' } })
    rerender(<StartPage state="workbench" />)

    expect(screen.getByRole('img', { name: 'Kivo' })).toBe(logo)
    expect(screen.getByRole('region', { name: '消息输入区' })).toBe(composer)
    expect(screen.getByRole('textbox', { name: '输入问题或任务' })).toBe(input)
    expect(input.value).toBe('保留这段草稿')
    expect(screen.getByRole('button', { name: '知识库：未选择' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /你好，准备好探索你的\s*知识\s*了吗？/ })).toBeTruthy()
    expect(screen.getByLabelText('当前为网页演示环境').textContent).toBe('网页演示')
  })

  it('keeps the full shortcut-task details reachable from the top launcher', () => {
    const navigate = vi.fn()
    useAppStore.setState({ navigate, skills: BUILTIN_SKILLS })
    render(<StartPage state="workbench" />)

    for (const skill of BUILTIN_SKILLS) {
      expect(screen.getByRole('button', { name: skill.name })).toBeTruthy()
    }
    fireEvent.click(screen.getByRole('button', { name: '更多' }))

    expect(navigate).toHaveBeenCalledWith('skills')
  })
})
