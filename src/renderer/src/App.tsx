import { AlertCircle, X } from 'lucide-react'
import { useEffect } from 'react'
import { bridge } from './lib/bridge'
import { AppSidebar } from './components/AppSidebar'
import { IconButton } from './components/IconButton'
import { ArtifactsPage } from './pages/ArtifactsPage'
import { ConversationPage } from './pages/ConversationPage'
import { KnowledgePage } from './pages/KnowledgePage'
import { SettingsPage } from './pages/SettingsPage'
import { SkillsPage } from './pages/SkillsPage'
import { ToolsPage } from './pages/ToolsPage'
import { WelcomePage } from './pages/WelcomePage'
import { WorkbenchPage } from './pages/WorkbenchPage'
import { useAppStore } from './store/appStore'
import styles from './App.module.css'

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

  if (view === 'home') return <WelcomePage />

  const content = (() => {
    if (view === 'knowledge') return <KnowledgePage />
    if (view === 'skills') return <SkillsPage />
    if (view === 'artifacts') return <ArtifactsPage />
    if (view === 'tools') return <ToolsPage />
    if (view === 'settings') return <SettingsPage />
    if (view === 'chat' && activeSession?.messages.length) return <ConversationPage />
    return <WorkbenchPage />
  })()

  return (
    <div className={styles.shell}>
      <AppSidebar />
      <div className={styles.pageTransition} key={view === 'chat' && activeSession?.messages.length ? 'conversation' : view}>
        {content}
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
