// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatSession } from '../src/shared/types'
import { TopBar } from '../src/renderer/src/components/TopBar'
import { useAppStore } from '../src/renderer/src/store/appStore'

const emptySession: ChatSession = {
  id: 'top-bar-session',
  title: '新对话',
  createdAt: 1,
  updatedAt: 1,
  mode: 'smart',
  toolsEnabled: false,
  messages: []
}

describe('TopBar', () => {
  beforeEach(() => {
    useAppStore.setState({
      loading: false,
      sidebarCollapsed: false
    })
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
    vi.restoreAllMocks()
  })

  it('does not reserve an empty toolbar while the workbench sidebar is expanded', () => {
    const { container } = render(<TopBar />)

    expect(container.firstChild).toBeNull()
    expect(screen.queryByText('导入资料开始工作')).toBeNull()
    expect(screen.queryByRole('button', { name: '帮助' })).toBeNull()
  })

  it('keeps only the workbench entry on the welcome page', () => {
    const createSession = vi.fn(async () => emptySession)
    const toggleSidebar = vi.fn()
    useAppStore.setState({ createSession, toggleSidebar, sidebarCollapsed: true })
    render(<TopBar welcome />)

    const openButton = screen.getByRole('button', { name: '打开工作台' })
    expect(screen.getAllByRole('button')).toEqual([openButton])
    expect(screen.queryByText('导入资料开始工作')).toBeNull()

    fireEvent.click(openButton)
    expect(toggleSidebar).toHaveBeenCalledTimes(1)
    expect(createSession).toHaveBeenCalledTimes(1)
  })

  it('keeps only the sidebar expander when the workbench sidebar is collapsed', () => {
    useAppStore.setState({ sidebarCollapsed: true })
    render(<TopBar />)

    const expandButton = screen.getByRole('button', { name: '展开侧边栏' })
    expect(screen.getAllByRole('button')).toEqual([expandButton])
    expect(screen.queryByText('导入资料开始工作')).toBeNull()
  })
})
