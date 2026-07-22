import { AlertCircle, X } from 'lucide-react'
import { lazy, Suspense, useEffect } from 'react'
import { bridge } from './lib/bridge'
import { AppSidebar } from './components/AppSidebar'
import { IconButton } from './components/IconButton'
import { StartPage } from './pages/StartPage'
import { useAppStore } from './store/appStore'
import styles from './App.module.css'

const ConversationPage = lazy(() =>
  import('./pages/ConversationPage').then(({ ConversationPage: Page }) => ({ default: Page }))
)
const KnowledgePage = lazy(() =>
  import('./pages/KnowledgePage').then(({ KnowledgePage: Page }) => ({ default: Page }))
)
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then(({ SettingsPage: Page }) => ({ default: Page }))
)
const SkillsPage = lazy(() =>
  import('./pages/SkillsPage').then(({ SkillsPage: Page }) => ({ default: Page }))
)
const ArtifactsPage = lazy(() =>
  import('./pages/ArtifactsPage').then(({ ArtifactsPage: Page }) => ({ default: Page }))
)
const ToolsPage = lazy(() =>
  import('./pages/ToolsPage').then(({ ToolsPage: Page }) => ({ default: Page }))
)

function RouteLoading(): React.JSX.Element {
  return (
    <div className={`${styles.loading} ${styles.routeLoading}`} role="status">
      <span />
      <p>正在加载</p>
    </div>
  )
}

export function App(): React.JSX.Element {
  const loading = useAppStore((state) => state.loading)
  const error = useAppStore((state) => state.error)
  const view = useAppStore((state) => state.view)
  const activeSession = useAppStore((state) => state.sessions.find((item) => item.id === state.activeSessionId))
  const initialize = useAppStore((state) => state.initialize)
  const handleChatEvent = useAppStore((state) => state.handleChatEvent)
  const handleImportProgress = useAppStore((state) => state.handleImportProgress)
  const clearError = useAppStore((state) => state.clearError)

  useEffect(() => {
    void initialize()
    const unsubscribeChat = bridge.chat.onEvent(handleChatEvent)
    const unsubscribeProgress = bridge.knowledge.onProgress(handleImportProgress)
    return () => {
      unsubscribeChat()
      unsubscribeProgress()
    }
  }, [handleChatEvent, handleImportProgress, initialize])

  if (loading) {
    return (
      <div className={styles.loading} role="status">
        <span />
        <p>正在打开 Kivo</p>
      </div>
    )
  }

  const isStartPage = view === 'home' || (view === 'chat' && !activeSession?.messages.length)

  const content = (() => {
    if (isStartPage) return <StartPage state={view === 'home' ? 'welcome' : 'workbench'} />
    if (view === 'knowledge') return <KnowledgePage />
    if (view === 'skills') return <SkillsPage />
    if (view === 'artifacts') return <ArtifactsPage />
    if (view === 'tools') return <ToolsPage />
    if (view === 'settings') return <SettingsPage />
    return <ConversationPage />
  })()

  return (
    <div className={styles.shell}>
      <AppSidebar />
      <div className={styles.pageTransition} key={isStartPage ? 'start' : view === 'chat' ? 'conversation' : view}>
        <Suspense fallback={<RouteLoading />}>{content}</Suspense>
      </div>
      {error && (
        <div className={styles.toast} role="alert">
          <AlertCircle aria-hidden="true" />
          <span>{error}</span>
          <IconButton icon={X} label="关闭提示" size="small" tone="ghost" onClick={clearError} />
        </div>
      )}
    </div>
  )
}
