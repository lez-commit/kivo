import {
  Archive,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Home,
  Link2,
  MessageCircle,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings,
  Sun,
  Trash2,
  UserRound,
  X
} from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AppView } from '@shared/types'
import clsx from '../lib/clsx'
import { bridge } from '../lib/bridge'
import { useAppStore } from '../store/appStore'
import { BrandLogo } from './BrandLogo'
import { IconButton } from './IconButton'
import styles from './AppSidebar.module.css'

const navItems: Array<{ view: AppView; label: string; icon: typeof BookOpen }> = [
  { view: 'knowledge', label: '知识库', icon: BookOpen },
  { view: 'artifacts', label: '成果库', icon: Archive },
  { view: 'tools', label: '工具连接', icon: Link2 },
  { view: 'settings', label: '设置', icon: Settings }
]

const relativeTime = (timestamp: number): string => {
  const diff = Date.now() - timestamp
  if (diff < 86_400_000) return new Date(timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  if (diff < 172_800_000) return '昨天'
  return `${Math.max(2, Math.round(diff / 86_400_000))} 天前`
}

const SESSION_MENU_WIDTH = 126
const SESSION_MENU_HEIGHT = 82
const POPUP_GAP = 6
const VIEWPORT_PADDING = 8

const getSessionMenuPosition = (
  anchor: HTMLButtonElement,
  menu?: HTMLDivElement | null
): { left: number; top: number } => {
  const rect = anchor.getBoundingClientRect()
  const width = menu?.offsetWidth || SESSION_MENU_WIDTH
  const height = menu?.offsetHeight || SESSION_MENU_HEIGHT
  const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - width - VIEWPORT_PADDING)
  const left = Math.min(Math.max(rect.right - width, VIEWPORT_PADDING), maxLeft)
  const below = rect.bottom + POPUP_GAP
  const top = below + height <= window.innerHeight - VIEWPORT_PADDING
    ? below
    : Math.max(VIEWPORT_PADDING, rect.top - height - POPUP_GAP)

  return { left, top }
}

const handleMenuNavigation = (event: React.KeyboardEvent<HTMLElement>): void => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
  )
  if (items.length === 0) return

  event.preventDefault()
  const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement)
  let nextIndex = 0
  if (event.key === 'End') nextIndex = items.length - 1
  if (event.key === 'ArrowDown') nextIndex = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length
  if (event.key === 'ArrowUp') nextIndex = activeIndex < 0 ? items.length - 1 : (activeIndex - 1 + items.length) % items.length
  items[nextIndex]?.focus()
}

export function AppSidebar(): React.JSX.Element {
  const [menuSessionId, setMenuSessionId] = useState<string>()
  const [renamingId, setRenamingId] = useState<string>()
  const [renameValue, setRenameValue] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [sessionMenuPosition, setSessionMenuPosition] = useState<{ left: number; top: number }>()
  const sessionMenuId = useId()
  const userMenuId = useId()
  const userButtonRef = useRef<HTMLButtonElement>(null)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const helpDialogRef = useRef<HTMLElement>(null)
  const helpTriggerRef = useRef<HTMLButtonElement>(null)
  const sessionListRef = useRef<HTMLDivElement>(null)
  const sessionMenuRef = useRef<HTMLDivElement>(null)
  const sessionMenuButtonRefs = useRef(new Map<string, HTMLButtonElement>())
  const skipRenameBlurRef = useRef(false)
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed)
  const sessions = useAppStore((state) => state.sessions)
  const activeSessionId = useAppStore((state) => state.activeSessionId)
  const view = useAppStore((state) => state.view)
  const navigate = useAppStore((state) => state.navigate)
  const toggleSidebar = useAppStore((state) => state.toggleSidebar)
  const createSession = useAppStore((state) => state.createSession)
  const selectSession = useAppStore((state) => state.selectSession)
  const renameSession = useAppStore((state) => state.renameSession)
  const deleteSession = useAppStore((state) => state.deleteSession)
  const settings = useAppStore((state) => state.settings)
  const setTheme = useAppStore((state) => state.setTheme)
  const collapsed = view === 'home' || sidebarCollapsed

  const visibleSessions = useMemo(
    () => sessions
      .filter((session) => !(session.title === '新对话' && session.messages.length === 0))
      .slice(0, showAll ? 20 : 5),
    [sessions, showAll]
  )
  const menuSession = sessions.find((session) => session.id === menuSessionId)

  const closeHelp = useCallback((): void => {
    setHelpOpen(false)
    window.setTimeout(() => helpTriggerRef.current?.focus())
  }, [])

  const updateSessionMenuPosition = useCallback((sessionId: string): void => {
    const anchor = sessionMenuButtonRefs.current.get(sessionId)
    if (!anchor?.isConnected) {
      setMenuSessionId(undefined)
      return
    }

    const anchorRect = anchor.getBoundingClientRect()
    const listRect = sessionListRef.current?.getBoundingClientRect()
    const hasAnchorGeometry = anchorRect.width > 0 || anchorRect.height > 0
    const outsideViewport = hasAnchorGeometry && (anchorRect.bottom <= 0
      || anchorRect.top >= window.innerHeight
      || anchorRect.right <= 0
      || anchorRect.left >= window.innerWidth)
    const outsideSessionList = hasAnchorGeometry && listRect && listRect.height > 0
      ? anchorRect.bottom <= listRect.top || anchorRect.top >= listRect.bottom
      : false
    if (outsideViewport || outsideSessionList) {
      setMenuSessionId(undefined)
      return
    }

    setSessionMenuPosition(getSessionMenuPosition(anchor, sessionMenuRef.current))
  }, [])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        void createSession()
      }
      if (event.key === 'Escape') {
        if (helpOpen) {
          event.preventDefault()
          closeHelp()
          return
        }
        const focusTarget = menuSessionId
          ? sessionMenuButtonRefs.current.get(menuSessionId)
          : userMenuOpen
            ? userButtonRef.current
            : undefined
        setMenuSessionId(undefined)
        setSessionMenuPosition(undefined)
        setUserMenuOpen(false)
        if (focusTarget) window.setTimeout(() => focusTarget.focus())
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [closeHelp, createSession, helpOpen, menuSessionId, userMenuOpen])

  useEffect(() => {
    if (!menuSessionId) return
    updateSessionMenuPosition(menuSessionId)
    const handleLayoutChange = (): void => updateSessionMenuPosition(menuSessionId)
    window.addEventListener('resize', handleLayoutChange)
    window.addEventListener('scroll', handleLayoutChange, true)
    return () => {
      window.removeEventListener('resize', handleLayoutChange)
      window.removeEventListener('scroll', handleLayoutChange, true)
    }
  }, [menuSessionId, updateSessionMenuPosition])

  useEffect(() => {
    if (!menuSessionId) return
    sessionMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
  }, [menuSessionId])

  useEffect(() => {
    if (!userMenuOpen) return
    userMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
  }, [userMenuOpen])

  useEffect(() => {
    if (!helpOpen) return
    const focusTimer = window.setTimeout(() => {
      helpDialogRef.current?.querySelector<HTMLButtonElement>('[aria-label="关闭帮助"]')?.focus()
    })
    return () => window.clearTimeout(focusTimer)
  }, [helpOpen])

  useEffect(() => {
    if (!collapsed) return
    setMenuSessionId(undefined)
    setSessionMenuPosition(undefined)
    setUserMenuOpen(false)
    setHelpOpen(false)
    setRenamingId(undefined)
  }, [collapsed])

  const beginRename = (id: string, title: string): void => {
    skipRenameBlurRef.current = false
    setRenamingId(id)
    setRenameValue(title)
    setMenuSessionId(undefined)
    setSessionMenuPosition(undefined)
  }

  const commitRename = (): void => {
    if (renamingId && renameValue.trim()) void renameSession(renamingId, renameValue)
    setRenamingId(undefined)
  }

  const cancelRename = (id: string): void => {
    skipRenameBlurRef.current = true
    setRenamingId(undefined)
    setRenameValue('')
    window.setTimeout(() => sessionMenuButtonRefs.current.get(id)?.focus())
  }

  const toggleSessionMenu = (id: string, anchor: HTMLButtonElement): void => {
    setUserMenuOpen(false)
    if (menuSessionId === id) {
      setMenuSessionId(undefined)
      setSessionMenuPosition(undefined)
      return
    }
    setSessionMenuPosition(getSessionMenuPosition(anchor))
    setMenuSessionId(id)
  }

  const collapseSidebar = (event: React.MouseEvent<HTMLButtonElement>): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    toggleSidebar()
    if (event.detail === 0) {
      window.setTimeout(() => {
        document.querySelector<HTMLButtonElement>('[aria-label="展开侧边栏"]')?.focus()
      })
    }
  }

  return (
    <>
      <aside
        className={clsx(styles.sidebar, collapsed && styles.collapsed)}
        aria-label="主导航"
        aria-hidden={collapsed}
        inert={collapsed}
        data-collapsed={collapsed}
      >
      <div className={styles.sidebarInner}>
        <div className={styles.brandRow}>
          <BrandLogo size="sidebar" onClick={() => navigate('home')} />
          <IconButton
            icon={ChevronLeft}
            label="收起侧边栏"
            size="small"
            tone="ghost"
            aria-expanded={!collapsed}
            onClick={collapseSidebar}
          />
        </div>

        <button type="button" className={styles.newChat} onClick={() => void createSession()}>
          <Plus aria-hidden="true" />
          <span>新建对话</span>
          <kbd>⌘ N</kbd>
        </button>

        <nav className={styles.navigation} aria-label="功能导航">
          {navItems.filter((item) => !bridge.isWeb || (item.view !== 'knowledge' && item.view !== 'tools')).map((item) => {
            const Icon = item.icon
            return (
              <button
                type="button"
                key={item.view}
                className={clsx(view === item.view && styles.navActive)}
                aria-current={view === item.view ? 'page' : undefined}
                onClick={() => navigate(item.view)}
              >
                <Icon aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <section className={styles.recent} aria-labelledby="recent-heading">
          <h2 id="recent-heading">最近对话</h2>
          <div className={styles.sessionList} ref={sessionListRef}>
            {visibleSessions.map((session) => (
              <div
                className={clsx(styles.sessionRow, activeSessionId === session.id && view === 'chat' && styles.sessionActive)}
                key={session.id}
              >
                <MessageCircle aria-hidden="true" />
                {renamingId === session.id ? (
                  <input
                    autoFocus
                    value={renameValue}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onBlur={() => {
                      if (skipRenameBlurRef.current) {
                        skipRenameBlurRef.current = false
                        return
                      }
                      commitRename()
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitRename()
                      if (event.key === 'Escape') {
                        event.preventDefault()
                        event.stopPropagation()
                        cancelRename(session.id)
                      }
                    }}
                    aria-label="会话名称"
                  />
                ) : (
                  <button type="button" className={styles.sessionSelect} onClick={() => selectSession(session.id)} title={session.title}>
                    <span>{session.title}</span>
                    <time>{relativeTime(session.updatedAt)}</time>
                  </button>
                )}
                <button
                  type="button"
                  className={styles.sessionMore}
                  ref={(node) => {
                    if (node) sessionMenuButtonRefs.current.set(session.id, node)
                    else sessionMenuButtonRefs.current.delete(session.id)
                  }}
                  aria-label={`管理会话：${session.title}`}
                  title="管理会话"
                  aria-haspopup="menu"
                  aria-expanded={menuSessionId === session.id}
                  aria-controls={menuSessionId === session.id ? sessionMenuId : undefined}
                  onClick={(event) => toggleSessionMenu(session.id, event.currentTarget)}
                >
                  <MoreHorizontal aria-hidden="true" />
                </button>
              </div>
            ))}
            {visibleSessions.length === 0 && <p className={styles.emptySessions}>还没有对话</p>}
          </div>
          {sessions.length > 5 && (
            <button
              type="button"
              className={styles.allChats}
              aria-expanded={showAll}
              onClick={() => setShowAll((value) => !value)}
            >
              <span>{showAll ? '收起对话' : '查看全部对话'}</span>
              {showAll ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
            </button>
          )}
        </section>

        <div className={styles.userArea}>
          <button
            type="button"
            className={styles.userButton}
            ref={userButtonRef}
            aria-label="用户菜单"
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-controls={userMenuOpen ? userMenuId : undefined}
            onClick={() => {
              setMenuSessionId(undefined)
              setSessionMenuPosition(undefined)
              setUserMenuOpen((open) => !open)
            }}
          >
            <span className={styles.avatar}>L</span>
            <span className={styles.userName}>
              <strong>Lemon</strong>
              <small>个人版</small>
            </span>
            <ChevronDown aria-hidden="true" />
          </button>
          {userMenuOpen && (
            <div
              id={userMenuId}
              ref={userMenuRef}
              className={styles.userMenu}
              role="menu"
              aria-label="用户菜单"
              onKeyDown={handleMenuNavigation}
            >
              <button type="button" role="menuitem" onClick={() => { navigate('home'); setUserMenuOpen(false); window.setTimeout(() => userButtonRef.current?.focus()) }}><Home aria-hidden="true" />返回首页</button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void setTheme(settings.theme === 'dark' ? 'light' : 'dark')
                  setUserMenuOpen(false)
                  window.setTimeout(() => userButtonRef.current?.focus())
                }}
              >
                {settings.theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
                {settings.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              </button>
              <button
                type="button"
                role="menuitem"
                ref={helpTriggerRef}
                aria-haspopup="dialog"
                aria-expanded={helpOpen}
                onClick={() => setHelpOpen(true)}
              >
                <HelpCircle aria-hidden="true" />使用帮助
              </button>
              <button type="button" role="menuitem" onClick={() => { navigate('settings'); setUserMenuOpen(false); window.setTimeout(() => userButtonRef.current?.focus()) }}><UserRound aria-hidden="true" />个人设置</button>
            </div>
          )}
        </div>
        </div>
      </aside>
      {!collapsed && (
        <button
          type="button"
          className={styles.mobileBackdrop}
          aria-label="关闭侧边栏"
          onClick={collapseSidebar}
        />
      )}
      {menuSessionId && menuSession && sessionMenuPosition && createPortal(
        <div
          id={sessionMenuId}
          ref={sessionMenuRef}
          className={styles.sessionMenu}
          role="menu"
          aria-label={`管理会话：${menuSession.title}`}
          style={sessionMenuPosition}
          onKeyDown={handleMenuNavigation}
        >
          <button type="button" role="menuitem" onClick={() => beginRename(menuSession.id, menuSession.title)}>
            <Pencil aria-hidden="true" />重命名
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.deleteAction}
            onClick={() => {
              setMenuSessionId(undefined)
              setSessionMenuPosition(undefined)
              if (window.confirm(`确定删除“${menuSession.title}”吗？`)) void deleteSession(menuSession.id)
              else window.setTimeout(() => sessionMenuButtonRefs.current.get(menuSession.id)?.focus())
            }}
          >
            <Trash2 aria-hidden="true" />删除
          </button>
        </div>,
        document.body
      )}
      {helpOpen && createPortal(
        <section ref={helpDialogRef} className={styles.help} role="dialog" aria-label="Kivo 帮助">
          <div className={styles.helpTitle}>
            <strong>Kivo 使用帮助</strong>
            <IconButton icon={X} label="关闭帮助" size="small" tone="ghost" onClick={closeHelp} />
          </div>
          <p>输入问题即可开始对话，也可以先导入本地资料或网页。</p>
          <p>工具模式下，涉及写入的操作会先展示参数并等待你的确认。</p>
        </section>,
        document.body
      )}
    </>
  )
}
