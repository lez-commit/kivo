// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatSession } from '../src/shared/types'
import { AppSidebar } from '../src/renderer/src/components/AppSidebar'
import { IconButton } from '../src/renderer/src/components/IconButton'
import { PageHeader } from '../src/renderer/src/components/PageHeader'
import { TopBar } from '../src/renderer/src/components/TopBar'
import { ConversationPage } from '../src/renderer/src/pages/ConversationPage'
import { X } from 'lucide-react'
import { useAppStore } from '../src/renderer/src/store/appStore'
import { bridge } from '../src/renderer/src/lib/bridge'

const conversationSession: ChatSession = {
  id: 'sidebar-conversation',
  title: '侧边栏交互验证',
  createdAt: 1,
  updatedAt: 2,
  mode: 'chat',
  toolsEnabled: false,
  messages: []
}

const activateWithKeyboard = (button: HTMLElement, key: 'Enter' | ' '): void => {
  button.focus()
  fireEvent.keyDown(button, { key })
  // Native buttons dispatch a click with detail 0 for keyboard activation. jsdom
  // does not synthesize that click from key events, so mirror the browser event.
  fireEvent.click(button, { detail: 0 })
  fireEvent.keyUp(button, { key })
}

describe('AppSidebar', () => {
  beforeEach(() => {
    bridge.isWeb = false
    useAppStore.setState({
      loading: false,
      view: 'knowledge',
      sidebarCollapsed: false,
      activeSessionId: undefined,
      sessions: []
    })
  })

  afterEach(() => {
    bridge.isWeb = true
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
    vi.restoreAllMocks()
  })

  it('keeps the sidebar mounted but inert on the welcome state so it can animate open', () => {
    useAppStore.setState({ view: 'home', sidebarCollapsed: false })
    const { container } = render(<AppSidebar />)
    const sidebar = container.querySelector('aside')

    expect(sidebar).not.toBeNull()
    expect(sidebar?.getAttribute('aria-hidden')).toBe('true')
    expect(sidebar?.getAttribute('data-collapsed')).toBe('true')
    expect(sidebar?.hasAttribute('inert')).toBe(true)
  })

  it('keeps one stable navigation tree through pointer collapse and expand controls', () => {
    const { container } = render(
      <>
        <AppSidebar />
        <TopBar />
      </>
    )
    const sidebar = screen.getByRole('complementary', { name: '主导航' })
    const navigation = screen.getByRole('navigation', { name: '功能导航' })
    const collapseButton = screen.getByRole('button', { name: '收起侧边栏' })

    expect(screen.getByRole('button', { name: '知识库' }).getAttribute('aria-current')).toBe('page')
    expect(collapseButton.getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(collapseButton, { detail: 1 })

    expect(sidebar.getAttribute('aria-hidden')).toBe('true')
    expect(sidebar.hasAttribute('inert')).toBe(true)
    expect(sidebar.getAttribute('data-collapsed')).toBe('true')
    expect(container.querySelector('aside')).toBe(sidebar)
    expect(container.querySelector('nav[aria-label="功能导航"]')).toBe(navigation)
    expect(container.querySelector('button[aria-label="收起侧边栏"]')).toBe(collapseButton)
    expect(collapseButton.getAttribute('aria-expanded')).toBe('false')

    const expandButton = screen.getByRole('button', { name: '展开侧边栏' })
    expect(expandButton.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(expandButton, { detail: 1 })

    expect(sidebar.getAttribute('aria-hidden')).toBe('false')
    expect(sidebar.hasAttribute('inert')).toBe(false)
    expect(container.querySelector('aside')).toBe(sidebar)
    expect(container.querySelector('nav[aria-label="功能导航"]')).toBe(navigation)
    expect(container.querySelector('button[aria-label="收起侧边栏"]')).toBe(collapseButton)
  })

  it('lets the compact drawer backdrop close the same sidebar tree', () => {
    const { container } = render(<AppSidebar />)
    const sidebar = screen.getByRole('complementary', { name: '主导航' })
    const backdrop = screen.getByRole('button', { name: '关闭侧边栏' })

    fireEvent.click(backdrop)

    expect(sidebar.getAttribute('aria-hidden')).toBe('true')
    expect(sidebar.hasAttribute('inert')).toBe(true)
    expect(container.querySelector('aside')).toBe(sidebar)
    expect(screen.queryByRole('button', { name: '关闭侧边栏' })).toBeNull()
  })

  it('places product navigation above conversation history without duplicating shortcut tasks', () => {
    render(<AppSidebar />)
    const navigation = screen.getByRole('navigation', { name: '功能导航' })
    const recent = screen.getByRole('region', { name: '最近对话' })

    expect(navigation.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(within(navigation).queryByRole('button', { name: '快捷任务' })).toBeNull()
    expect(within(navigation).getAllByRole('button').map((button) => button.textContent)).toEqual([
      '知识库',
      '成果库',
      '工具连接',
      '设置'
    ])
  })

  it('hands focus between the sidebar controls after keyboard activation', async () => {
    const { container } = render(
      <>
        <AppSidebar />
        <TopBar />
      </>
    )
    const sidebar = screen.getByRole('complementary', { name: '主导航' })
    const collapseButton = screen.getByRole('button', { name: '收起侧边栏' })

    activateWithKeyboard(collapseButton, 'Enter')

    const expandButton = screen.getByRole('button', { name: '展开侧边栏' })
    await waitFor(() => expect(document.activeElement).toBe(expandButton))
    expect(sidebar.getAttribute('aria-hidden')).toBe('true')
    expect(sidebar.hasAttribute('inert')).toBe(true)
    expect(container.querySelector('aside')).toBe(sidebar)

    activateWithKeyboard(expandButton, ' ')

    await waitFor(() => expect(document.activeElement).toBe(collapseButton))
    expect(sidebar.getAttribute('aria-hidden')).toBe('false')
    expect(sidebar.hasAttribute('inert')).toBe(false)
    expect(container.querySelector('aside')).toBe(sidebar)
  })

  it('exposes a working user menu and restores focus after Escape', async () => {
    render(<AppSidebar />)
    const userButton = screen.getByRole('button', { name: '用户菜单' })

    expect(userButton.getAttribute('aria-haspopup')).toBe('menu')
    expect(userButton.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(userButton)
    expect(userButton.getAttribute('aria-expanded')).toBe('true')
    const firstItem = screen.getByRole('menuitem', { name: '返回首页' })
    const lastItem = screen.getByRole('menuitem', { name: '个人设置' })
    await waitFor(() => expect(document.activeElement).toBe(firstItem))

    fireEvent.keyDown(firstItem, { key: 'End' })
    expect(document.activeElement).toBe(lastItem)
    fireEvent.keyDown(lastItem, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(firstItem)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(userButton.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('menu')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(userButton))
  })

  it('moves theme and help actions into the user menu with nested focus restoration', async () => {
    const setTheme = vi.fn(async () => undefined)
    useAppStore.setState({ setTheme, settings: { ...useAppStore.getState().settings, theme: 'light' } })
    render(<AppSidebar />)
    const userButton = screen.getByRole('button', { name: '用户菜单' })

    fireEvent.click(userButton)
    fireEvent.click(screen.getByRole('menuitem', { name: '切换到深色主题' }))
    expect(setTheme).toHaveBeenCalledWith('dark')
    expect(screen.queryByRole('menu')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(userButton))

    fireEvent.click(userButton)
    const helpTrigger = screen.getByRole('menuitem', { name: '使用帮助' })
    fireEvent.click(helpTrigger)

    const dialog = screen.getByRole('dialog', { name: 'Kivo 帮助' })
    const closeButton = screen.getByRole('button', { name: '关闭帮助' })
    expect(dialog.parentElement).toBe(document.body)
    await waitFor(() => expect(document.activeElement).toBe(closeButton))

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Kivo 帮助' })).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(helpTrigger))

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(userButton))
  })

  it('portals the session menu, supports roving focus, and restores the manage button', async () => {
    useAppStore.setState({ sessions: [conversationSession] })
    render(<AppSidebar />)
    const manageButton = screen.getByRole('button', { name: '管理会话：侧边栏交互验证' })

    fireEvent.click(manageButton)
    const menu = screen.getByRole('menu', { name: '管理会话：侧边栏交互验证' })
    const renameItem = screen.getByRole('menuitem', { name: '重命名' })
    const deleteItem = screen.getByRole('menuitem', { name: '删除' })

    expect(menu.parentElement).toBe(document.body)
    expect(manageButton.parentElement?.contains(menu)).toBe(false)
    await waitFor(() => expect(document.activeElement).toBe(renameItem))

    fireEvent.keyDown(renameItem, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(deleteItem)
    fireEvent.keyDown(deleteItem, { key: 'Home' })
    expect(document.activeElement).toBe(renameItem)
    fireEvent.keyDown(renameItem, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(deleteItem)

    fireEvent.keyDown(deleteItem, { key: 'Escape' })
    expect(screen.queryByRole('menu', { name: '管理会话：侧边栏交互验证' })).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(manageButton))
  })

  it('cancels session rename with Escape without committing and restores focus', async () => {
    const renameSession = vi.fn(async () => undefined)
    useAppStore.setState({ sessions: [conversationSession], renameSession })
    render(<AppSidebar />)
    const manageButton = screen.getByRole('button', { name: '管理会话：侧边栏交互验证' })

    fireEvent.click(manageButton)
    const renameItem = screen.getByRole('menuitem', { name: '重命名' })
    await waitFor(() => expect(document.activeElement).toBe(renameItem))
    fireEvent.click(renameItem)

    const input = screen.getByRole('textbox', { name: '会话名称' })
    fireEvent.change(input, { target: { value: '不应保存的标题' } })
    fireEvent.keyDown(input, { key: 'Escape' })

    expect(screen.queryByRole('textbox', { name: '会话名称' })).toBeNull()
    expect(renameSession).not.toHaveBeenCalled()
    await waitFor(() => expect(document.activeElement).toBe(manageButton))
  })

  it.each([
    ['TopBar', () => <TopBar />],
    ['PageHeader', () => <PageHeader title="知识库" />],
    ['ConversationPage', () => <ConversationPage />]
  ])('expands the same hidden sidebar from the %s host', async (_hostName, renderHost) => {
    useAppStore.setState({
      view: _hostName === 'ConversationPage' ? 'chat' : 'knowledge',
      sidebarCollapsed: true,
      activeSessionId: conversationSession.id,
      sessions: [conversationSession]
    })
    const { container } = render(
      <>
        <AppSidebar />
        {renderHost()}
      </>
    )
    const sidebar = container.querySelector('aside[aria-label="主导航"]')

    expect(sidebar).not.toBeNull()
    expect(sidebar?.getAttribute('aria-hidden')).toBe('true')
    expect(sidebar?.hasAttribute('inert')).toBe(true)
    expect(screen.getAllByRole('button', { name: '展开侧边栏' })).toHaveLength(1)

    const expandButton = screen.getByRole('button', { name: '展开侧边栏' })
    activateWithKeyboard(expandButton, 'Enter')

    const collapseButton = screen.getByRole('button', { name: '收起侧边栏' })
    await waitFor(() => expect(document.activeElement).toBe(collapseButton))
    expect(sidebar?.getAttribute('aria-hidden')).toBe('false')
    expect(sidebar?.hasAttribute('inert')).toBe(false)
    expect(container.querySelector('aside[aria-label="主导航"]')).toBe(sidebar)
    expect(screen.queryByRole('button', { name: '展开侧边栏' })).toBeNull()
  })
})

describe('IconButton tooltip contract', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('keeps one accessible tooltip open while either hover or focus remains', async () => {
    render(<IconButton icon={X} label="关闭" aria-describedby="existing-description" />)
    const button = screen.getByRole('button', { name: '关闭' })

    expect(button.hasAttribute('title')).toBe(false)
    fireEvent.mouseEnter(button)
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip.textContent).toBe('关闭')
    expect(button.getAttribute('aria-describedby')?.split(' ')).toEqual(['existing-description', tooltip.id])

    button.focus()
    fireEvent.mouseLeave(button)
    expect(screen.getByRole('tooltip')).toBe(tooltip)

    fireEvent.keyDown(button, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(document.activeElement).toBe(button)

    button.blur()
    button.focus()
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('关闭'))
  })

  it('repositions the tooltip when the viewport layout changes', async () => {
    render(<IconButton icon={X} label="关闭" />)
    const button = screen.getByRole('button', { name: '关闭' })
    let left = 100
    vi.spyOn(button, 'getBoundingClientRect').mockImplementation(() => ({
      x: left,
      y: 120,
      left,
      top: 120,
      right: left + 32,
      bottom: 152,
      width: 32,
      height: 32,
      toJSON: () => undefined
    }))

    button.focus()
    await waitFor(() => expect(screen.getByRole('tooltip').style.left).toBe('116px'))

    left = 200
    fireEvent(window, new Event('resize'))
    await waitFor(() => expect(screen.getByRole('tooltip').style.left).toBe('216px'))
  })
})
