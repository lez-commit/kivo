import {
  Archive,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Home,
  Link2,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  UserRound
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { AppView } from '@shared/types'
import clsx from '../lib/clsx'
import { useAppStore } from '../store/appStore'
import { BrandLogo } from './BrandLogo'
import { IconButton } from './IconButton'
import styles from './AppSidebar.module.css'

const navItems: Array<{ view: AppView; label: string; icon: typeof BookOpen }> = [
  { view: 'knowledge', label: '知识库', icon: BookOpen },
  { view: 'skills', label: '快捷任务', icon: Sparkles },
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

export function AppSidebar(): React.JSX.Element {
  const [menuSessionId, setMenuSessionId] = useState<string>()
  const [renamingId, setRenamingId] = useState<string>()
  const [renameValue, setRenameValue] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const collapsed = useAppStore((state) => state.sidebarCollapsed)
  const sessions = useAppStore((state) => state.sessions)
  const activeSessionId = useAppStore((state) => state.activeSessionId)
  const view = useAppStore((state) => state.view)
  const navigate = useAppStore((state) => state.navigate)
  const toggleSidebar = useAppStore((state) => state.toggleSidebar)
  const createSession = useAppStore((state) => state.createSession)
  const selectSession = useAppStore((state) => state.selectSession)
  const renameSession = useAppStore((state) => state.renameSession)
  const deleteSession = useAppStore((state) => state.deleteSession)

  const visibleSessions = useMemo(
    () => sessions
      .filter((session) => !(session.title === '新对话' && session.messages.length === 0))
      .slice(0, showAll ? 20 : 5),
    [sessions, showAll]
  )

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        void createSession()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [createSession])

  const beginRename = (id: string, title: string): void => {
    setRenamingId(id)
    setRenameValue(title)
    setMenuSessionId(undefined)
  }

  const commitRename = (): void => {
    if (renamingId && renameValue.trim()) void renameSession(renamingId, renameValue)
    setRenamingId(undefined)
  }

  if (collapsed) {
    return (
      <aside className={clsx(styles.sidebar, styles.collapsed)} aria-label="主导航">
        <BrandLogo size="compact" onClick={() => navigate('home')} />
        <IconButton icon={ChevronRight} label="展开侧边栏" size="small" tone="ghost" onClick={toggleSidebar} />
        <IconButton icon={Plus} label="新建对话" tone="primary" onClick={() => void createSession()} />
        <nav className={styles.compactNav}>
          {navItems.map((item) => (
            <IconButton
              key={item.view}
              icon={item.icon}
              label={item.label}
              tone={view === item.view ? 'primary' : 'ghost'}
              onClick={() => navigate(item.view)}
            />
          ))}
        </nav>
        <button type="button" className={styles.compactAvatar} aria-label="用户菜单" title="用户菜单" onClick={() => setUserMenuOpen((open) => !open)}>L</button>
      </aside>
    )
  }

  return (
    <aside className={styles.sidebar} aria-label="主导航">
      <div className={styles.brandRow}>
        <BrandLogo size="sidebar" onClick={() => navigate('home')} />
        <IconButton icon={ChevronLeft} label="折叠侧边栏" size="small" onClick={toggleSidebar} />
      </div>

      <button type="button" className={styles.newChat} onClick={() => void createSession()}>
        <Plus aria-hidden="true" />
        <span>新建对话</span>
        <kbd>⌘ N</kbd>
      </button>

      <section className={styles.recent} aria-labelledby="recent-heading">
        <h2 id="recent-heading">最近对话</h2>
        <div className={styles.sessionList}>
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
                  onBlur={commitRename}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commitRename()
                    if (event.key === 'Escape') setRenamingId(undefined)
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
                aria-label={`管理会话：${session.title}`}
                title="管理会话"
                onClick={() => setMenuSessionId((id) => id === session.id ? undefined : session.id)}
              >
                <MoreHorizontal aria-hidden="true" />
              </button>
              {menuSessionId === session.id && (
                <div className={styles.sessionMenu} role="menu">
                  <button type="button" role="menuitem" onClick={() => beginRename(session.id, session.title)}>
                    <Pencil aria-hidden="true" />重命名
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.deleteAction}
                    onClick={() => {
                      setMenuSessionId(undefined)
                      if (window.confirm(`确定删除“${session.title}”吗？`)) void deleteSession(session.id)
                    }}
                  >
                    <Trash2 aria-hidden="true" />删除
                  </button>
                </div>
              )}
            </div>
          ))}
          {visibleSessions.length === 0 && <p className={styles.emptySessions}>还没有对话</p>}
        </div>
        {sessions.length > 5 && (
          <button type="button" className={styles.allChats} onClick={() => setShowAll((value) => !value)}>
            <span>{showAll ? '收起对话' : '查看全部对话'}</span>
            {showAll ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          </button>
        )}
      </section>

      <nav className={styles.navigation} aria-label="功能导航">
        {navItems.map((item) => {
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

      <div className={styles.userArea}>
        <button type="button" className={styles.userButton} onClick={() => setUserMenuOpen((open) => !open)} aria-expanded={userMenuOpen}>
          <span className={styles.avatar}>L</span>
          <span className={styles.userName}>
            <strong>Lemon</strong>
            <small>个人版</small>
          </span>
          <ChevronDown aria-hidden="true" />
        </button>
        {userMenuOpen && (
          <div className={styles.userMenu} role="menu">
            <button type="button" role="menuitem" onClick={() => { navigate('home'); setUserMenuOpen(false) }}><Home aria-hidden="true" />返回首页</button>
            <button type="button" role="menuitem" onClick={() => { navigate('settings'); setUserMenuOpen(false) }}><UserRound aria-hidden="true" />个人设置</button>
          </div>
        )}
      </div>
    </aside>
  )
}
