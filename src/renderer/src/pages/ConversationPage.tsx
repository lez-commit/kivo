import {
  Archive,
  Check,
  ChevronDown,
  Copy,
  Database,
  PanelLeft,
  RefreshCw,
  RotateCcw,
  Sparkles
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ChatMessage, Citation } from '@shared/types'
import { bridge } from '../lib/bridge'
import { Composer } from '../components/Composer'
import { IconButton } from '../components/IconButton'
import { MarkdownMessage } from '../components/MarkdownMessage'
import { ToolCallCard } from '../components/ToolCallCard'
import { useAppStore } from '../store/appStore'
import styles from './ConversationPage.module.css'

function CitationList({ citations }: { citations: Citation[] }): React.JSX.Element {
  return (
    <details className={styles.citations}>
      <summary><Database aria-hidden="true" />来源 · {citations.length}</summary>
      <div className={styles.citationList}>
        {citations.map((citation, index) => (
          <article key={citation.id}>
            <span className={styles.citationIndex}>{index + 1}</span>
            <div>
              <strong>{citation.sourceName}</strong>
              {citation.sourceUrl && (
                <button type="button" onClick={() => void bridge.app.openExternal(citation.sourceUrl!)}>{citation.sourceUrl}</button>
              )}
              <p>{citation.snippet}</p>
              <small>匹配度 {Math.round(citation.score * 100)}%</small>
            </div>
          </article>
        ))}
      </div>
    </details>
  )
}

function MessageActions({ message }: { message: ChatMessage }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const [saved, setSaved] = useState(false)
  const regenerate = useAppStore((state) => state.regenerate)
  const createArtifact = useAppStore((state) => state.createArtifact)
  const session = useAppStore((state) => state.sessions.find((item) => item.id === message.sessionId))

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(message.content)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const save = async (): Promise<void> => {
    await createArtifact({
      title: session?.title ?? '对话成果',
      content: message.content,
      skillId: message.skillId,
      sourceSessionId: message.sessionId
    })
    setSaved(true)
  }

  return (
    <div className={styles.messageActions}>
      <button type="button" onClick={() => void copy()} aria-label="复制回答" title="复制回答">
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
      <button type="button" onClick={() => void regenerate(message)} aria-label="重新生成" title="重新生成">
        <RefreshCw aria-hidden="true" />
      </button>
      <button type="button" onClick={() => void save()} aria-label="保存到成果库" title="保存到成果库">
        {saved ? <Check aria-hidden="true" /> : <Archive aria-hidden="true" />}
      </button>
    </div>
  )
}

export function ConversationPage(): React.JSX.Element | null {
  const [draft, setDraft] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const session = useAppStore((state) => state.sessions.find((item) => item.id === state.activeSessionId))
  const selectedSkill = useAppStore((state) => state.skills.find((skill) => skill.id === state.selectedSkillId))
  const toolCalls = useAppStore((state) => state.toolCalls.filter((tool) => tool.sessionId === state.activeSessionId))
  const activeRequests = useAppStore((state) => state.activeRequests)
  const sendMessage = useAppStore((state) => state.sendMessage)
  const retryLast = useAppStore((state) => state.retryLast)
  const toggleSidebar = useAppStore((state) => state.toggleSidebar)
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed)

  const isStreaming = Boolean(session && activeRequests[session.id])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [session?.messages, toolCalls])

  if (!session) return null

  const send = (): void => {
    const value = draft.trim()
    if (!value) return
    setDraft('')
    void sendMessage(value, { skillId: selectedSkill?.id })
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        {sidebarCollapsed && <IconButton icon={PanelLeft} label="展开侧边栏" size="small" tone="ghost" onClick={toggleSidebar} />}
        <div className={styles.heading}>
          <h1>{session.title}</h1>
          <span>{session.mode === 'knowledge' ? '资料问答' : session.mode === 'tools' ? '工具模式' : session.mode === 'chat' ? '仅对话' : '智能选择'}</span>
        </div>
      </header>

      <div className={styles.scrollArea}>
        <div className={styles.messages}>
          {session.messages.map((message) => {
            const relatedTools = toolCalls.filter((tool) => tool.requestId === message.requestId)
            return (
              <div key={message.id}>
                <article className={message.role === 'user' ? styles.userMessage : styles.assistantMessage}>
                  {message.role === 'assistant' && <span className={styles.assistantAvatar}><Sparkles aria-hidden="true" /></span>}
                  <div className={styles.messageBody}>
                    {message.role === 'assistant' ? <MarkdownMessage content={message.content} /> : <p>{message.content}</p>}
                    {message.status === 'streaming' && <span className={styles.cursor} aria-label="正在生成" />}
                    {message.status === 'stopped' && <small className={styles.stopped}>已停止生成</small>}
                    {message.status === 'error' && (
                      <button type="button" className={styles.retry} onClick={() => void retryLast()}>
                        <RotateCcw aria-hidden="true" />重试
                      </button>
                    )}
                    {message.citations?.length ? <CitationList citations={message.citations} /> : null}
                    {message.role === 'assistant' && message.status !== 'streaming' && message.content && <MessageActions message={message} />}
                  </div>
                </article>
                {message.role === 'user' && relatedTools.map((tool) => <ToolCallCard key={tool.toolCallId} tool={tool} />)}
              </div>
            )
          })}
          {isStreaming && !session.messages.some((message) => message.status === 'streaming') && (
            <div className={styles.thinking}><Sparkles aria-hidden="true" /><span>Kivo 正在思考</span><i /><i /><i /></div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className={styles.composerDock}>
        <Composer value={draft} onChange={setDraft} onSend={send} variant="compact" autoFocus />
        <p>资料索引保存在本机 · 工具执行前需要确认</p>
      </div>
    </main>
  )
}
