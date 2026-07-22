import {
  Archive,
  Check,
  ChevronDown,
  Copy,
  Database,
  RefreshCw,
  RotateCcw
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChatMessage, Citation, ToolCallEvent } from '@shared/types'
import { bridge } from '../lib/bridge'
import { Composer } from '../components/Composer'
import { KivoAvatar, type KivoAvatarState } from '../components/brand/KivoAvatar'
import { MarkdownMessage } from '../components/MarkdownMessage'
import { SidebarExpandButton } from '../components/SidebarExpandButton'
import { ToolCallCard } from '../components/ToolCallCard'
import { WebPreviewBadge } from '../components/WebPreviewBadge'
import { useAppStore } from '../store/appStore'
import styles from './ConversationPage.module.css'

const AUTO_SCROLL_THRESHOLD = 96

const activeToolStatuses: ReadonlySet<ToolCallEvent['status']> = new Set(['pending', 'running'])
const visibleToolStatuses: ReadonlySet<ToolCallEvent['status']> = new Set(['pending', 'awaiting-confirmation', 'running'])

const activityText: Record<Extract<KivoAvatarState, 'reading' | 'thinking' | 'generating' | 'tool'>, string> = {
  reading: 'Kivo 正在读取资料',
  thinking: 'Kivo 正在思考',
  generating: 'Kivo 正在生成回答',
  tool: 'Kivo 正在调用工具'
}

const avatarAriaLabel: Record<KivoAvatarState, string> = {
  idle: 'Kivo AI 助手',
  reading: 'Kivo 正在读取资料',
  thinking: 'Kivo 正在思考',
  generating: 'Kivo 正在生成回答',
  tool: 'Kivo 正在调用工具',
  success: 'Kivo 已完成回答',
  error: 'Kivo 回答失败'
}

type AvatarFeedback = Extract<KivoAvatarState, 'success' | 'error'>

interface AvatarVisualState {
  state: KivoAvatarState
  animated: boolean
  text: string
}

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
  const [saveError, setSaveError] = useState<string>()
  const regenerate = useAppStore((state) => state.regenerate)
  const createArtifact = useAppStore((state) => state.createArtifact)
  const session = useAppStore((state) => state.sessions.find((item) => item.id === message.sessionId))

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(message.content)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const save = async (): Promise<void> => {
    setSaveError(undefined)
    try {
      await createArtifact({
        title: session?.title ?? '对话成果',
        content: message.content,
        skillId: message.skillId,
        sourceSessionId: message.sessionId
      })
      setSaved(true)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : '成果保存失败')
    }
  }

  return (
    <>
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
      {saveError && <p className={styles.messageActionError} role="alert">{saveError}</p>}
    </>
  )
}

export function ConversationPage(): React.JSX.Element | null {
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const scrollAreaRef = useRef<HTMLDivElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const layoutScrollFrameRef = useRef<number | null>(null)
  const shouldFollowOutputRef = useRef(true)
  const previousSessionIdRef = useRef<string | undefined>(undefined)
  const wasStreamingRef = useRef(false)
  const session = useAppStore((state) => state.sessions.find((item) => item.id === state.activeSessionId))
  const selectedSkill = useAppStore((state) => state.skills.find((skill) => skill.id === state.selectedSkillId))
  const allToolCalls = useAppStore((state) => state.toolCalls)
  const activeSessionId = useAppStore((state) => state.activeSessionId)
  const activeRequests = useAppStore((state) => state.activeRequests)
  const chatActivity = useAppStore((state) => activeSessionId ? state.chatActivities[activeSessionId] : undefined)
  const sendMessage = useAppStore((state) => state.sendMessage)
  const retryLast = useAppStore((state) => state.retryLast)
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed)
  const toolCalls = useMemo(
    () => allToolCalls.filter((tool) => tool.sessionId === activeSessionId),
    [allToolCalls, activeSessionId]
  )

  const activeRequestId = session ? activeRequests[session.id] : undefined
  const isStreaming = Boolean(activeRequestId)
  const [avatarFeedback, setAvatarFeedback] = useState<{
    sessionId: string
    requestId: string
    state: AvatarFeedback
  }>()
  const feedbackTimerRef = useRef<number | null>(null)
  const previousActiveRequestRef = useRef({ sessionId: activeSessionId, requestId: activeRequestId })

  const clearAvatarFeedback = (): void => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current)
      feedbackTimerRef.current = null
    }
    setAvatarFeedback(undefined)
  }

  useEffect(() => {
    const previous = previousActiveRequestRef.current
    previousActiveRequestRef.current = { sessionId: activeSessionId, requestId: activeRequestId }

    if (previous.sessionId !== activeSessionId || activeRequestId) {
      clearAvatarFeedback()
      return
    }
    if (!session || !previous.requestId) return

    const terminalMessage = [...session.messages].reverse().find((message) =>
      message.role === 'assistant' &&
      message.requestId === previous.requestId &&
      (message.status === 'complete' || message.status === 'error')
    )
    if (!terminalMessage) return

    const feedbackState: AvatarFeedback = terminalMessage.status === 'error' ? 'error' : 'success'
    setAvatarFeedback({
      sessionId: session.id,
      requestId: previous.requestId,
      state: feedbackState
    })
    feedbackTimerRef.current = window.setTimeout(() => {
      setAvatarFeedback(undefined)
      feedbackTimerRef.current = null
    }, feedbackState === 'success' ? 520 : 340)
  }, [activeRequestId, activeSessionId, session])

  useEffect(() => () => {
    if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current)
  }, [])

  useLayoutEffect(() => {
    if (!session) return

    const sessionChanged = previousSessionIdRef.current !== session.id
    const finishedStreaming = !sessionChanged && wasStreamingRef.current && !isStreaming
    const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const scrollArea = scrollAreaRef.current
    if (sessionChanged) shouldFollowOutputRef.current = true
    if (scrollArea && shouldFollowOutputRef.current) {
      if (finishedStreaming && !reduceMotion) {
        scrollArea.scrollTo({ top: scrollArea.scrollHeight, behavior: 'smooth' })
      } else {
        scrollArea.scrollTop = scrollArea.scrollHeight
      }
    }
    previousSessionIdRef.current = session.id
    wasStreamingRef.current = isStreaming
  }, [isStreaming, session, toolCalls])

  useLayoutEffect(() => {
    const scrollArea = scrollAreaRef.current
    const messages = messagesRef.current
    if (!session || !scrollArea || !messages || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(() => {
      if (!shouldFollowOutputRef.current) return
      if (layoutScrollFrameRef.current !== null) return

      layoutScrollFrameRef.current = window.requestAnimationFrame(() => {
        layoutScrollFrameRef.current = null
        if (!shouldFollowOutputRef.current) return
        // Observe the content container rather than the scroller so this write cannot
        // resize the observed element and recursively trigger the observer.
        scrollArea.scrollTop = scrollArea.scrollHeight
      })
    })

    observer.observe(messages)

    return () => {
      observer.disconnect()
      if (layoutScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(layoutScrollFrameRef.current)
        layoutScrollFrameRef.current = null
      }
    }
  }, [session?.id])

  if (!session) return null

  const draft = drafts[session.id] ?? ''
  const setDraft = (value: string): void => {
    const sessionId = session.id
    setDrafts((current) => {
      if ((current[sessionId] ?? '') === value) return current
      if (!value) {
        const next = { ...current }
        delete next[sessionId]
        return next
      }
      return { ...current, [sessionId]: value }
    })
  }

  const send = (): void => {
    const value = draft.trim()
    if (!value) return
    setDraft('')
    void sendMessage(value, { skillId: selectedSkill?.id })
  }

  const updateOutputFollowing = (): void => {
    const scrollArea = scrollAreaRef.current
    if (!scrollArea) return
    const distanceFromBottom = scrollArea.scrollHeight - scrollArea.clientHeight - scrollArea.scrollTop
    shouldFollowOutputRef.current = distanceFromBottom <= AUTO_SCROLL_THRESHOLD
  }

  const resolveActiveVisual = (requestId: string, relatedTools: ToolCallEvent[]): AvatarVisualState => {
    const visibleTool = relatedTools.find((tool) => visibleToolStatuses.has(tool.status))
    if (visibleTool) {
      const toolRunning = activeToolStatuses.has(visibleTool.status)
      return {
        state: 'tool',
        animated: toolRunning,
        text: toolRunning ? activityText.tool : 'Kivo 正在等待工具确认'
      }
    }

    const phase = chatActivity?.requestId === requestId ? chatActivity.phase : 'thinking'
    return { state: phase, animated: true, text: activityText[phase] }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        {sidebarCollapsed && <SidebarExpandButton />}
        <div className={styles.heading}>
          <h1>{session.title}</h1>
          <span>{session.mode === 'knowledge' ? '资料问答' : session.mode === 'tools' ? '工具模式' : session.mode === 'chat' ? '仅对话' : '智能选择'}</span>
        </div>
      </header>

      <div
        ref={scrollAreaRef}
        className={styles.scrollArea}
        data-testid="conversation-scroll-area"
        onScroll={updateOutputFollowing}
      >
        <div ref={messagesRef} className={styles.messages}>
          {session.messages.map((message) => {
            const relatedTools = toolCalls.filter((tool) => tool.requestId === message.requestId)
            const isActiveAssistant = message.role === 'assistant' && message.requestId === activeRequestId
            const feedbackState = !activeRequestId &&
              avatarFeedback?.sessionId === session.id &&
              avatarFeedback.requestId === message.requestId
              ? avatarFeedback.state
              : undefined
            const avatarVisual = isActiveAssistant && message.requestId
              ? resolveActiveVisual(message.requestId, relatedTools)
              : feedbackState
                ? { state: feedbackState, animated: true, text: avatarAriaLabel[feedbackState] }
                : { state: 'idle' as const, animated: false, text: avatarAriaLabel.idle }
            const currentAvatar = isActiveAssistant || Boolean(feedbackState)
            return (
              <div key={message.id}>
                <article className={message.role === 'user' ? styles.userMessage : styles.assistantMessage}>
                  {message.role === 'assistant' && (
                    <span className={styles.assistantAvatar} data-active={currentAvatar || undefined}>
                      <KivoAvatar
                        state={avatarVisual.state}
                        size={36}
                        animated={avatarVisual.animated}
                        ariaLabel={avatarAriaLabel[avatarVisual.state]}
                        decorative={!currentAvatar}
                      />
                    </span>
                  )}
                  <div className={styles.messageBody}>
                    {message.role === 'assistant' ? <MarkdownMessage content={message.content} /> : <p>{message.content}</p>}
                    {isActiveAssistant && !message.content && (
                      <p className={styles.activityStatus} role="status">{avatarVisual.text}</p>
                    )}
                    {message.status === 'streaming' && <span className={styles.cursor} aria-label="正在生成" />}
                    {message.status === 'stopped' && <small className={styles.stopped}>已停止生成</small>}
                    {message.status === 'error' && (
                      <button type="button" className={styles.retry} onClick={() => void retryLast(message)}>
                        <RotateCcw aria-hidden="true" />重试
                      </button>
                    )}
                    {message.citations?.length ? <CitationList citations={message.citations} /> : null}
                    {message.role === 'assistant' && message.status !== 'streaming' && message.content && <MessageActions message={message} />}
                  </div>
                </article>
                {message.role === 'user' && relatedTools.map((tool) => (
                  <ToolCallCard key={tool.toolCallId} tool={tool} animate={false} />
                ))}
              </div>
            )
          })}
          {activeRequestId && !session.messages.some((message) => message.role === 'assistant' && message.requestId === activeRequestId) && (() => {
            const visual = resolveActiveVisual(activeRequestId, toolCalls.filter((tool) => tool.requestId === activeRequestId))
            return (
              <div className={styles.thinking} role="status">
                <KivoAvatar
                  state={visual.state}
                  size={36}
                  animated={visual.animated}
                  ariaLabel={avatarAriaLabel[visual.state]}
                />
                <span>{visual.text}</span>
              </div>
            )
          })()}
        </div>
      </div>

      <div className={styles.composerDock}>
        <Composer value={draft} onChange={setDraft} onSend={send} variant="compact" autoFocus />
        <p><WebPreviewBadge /><span>{bridge.isWeb ? 'API Key 仅当前页面保留 · 请求直达模型服务' : '资料索引保存在本机 · 工具执行前需要确认'}</span></p>
      </div>
    </main>
  )
}
