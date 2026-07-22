import { CheckCircle2, CircleDashed, ShieldAlert, XCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ToolCallEvent } from '@shared/types'
import clsx from '../lib/clsx'
import { useAppStore } from '../store/appStore'
import { KivoAvatar, type KivoAvatarState } from './brand/KivoAvatar'
import styles from './ToolCallCard.module.css'

const statusText: Record<ToolCallEvent['status'], string> = {
  pending: '等待执行',
  'awaiting-confirmation': '需要确认',
  running: '执行中',
  success: '已完成',
  error: '执行失败',
  rejected: '已拒绝'
}

const activeToolStatuses = new Set<ToolCallEvent['status']>([
  'pending',
  'running'
])

const toolVisualStatuses = new Set<ToolCallEvent['status']>([
  ...activeToolStatuses,
  'awaiting-confirmation'
])

interface ToolCallCardProps {
  tool: ToolCallEvent
  animate?: boolean
}

export function ToolCallCard({ tool, animate = true }: ToolCallCardProps): React.JSX.Element {
  const previousStatusRef = useRef(tool.status)
  const feedbackTimerRef = useRef<number | undefined>(undefined)
  const [feedbackState, setFeedbackState] = useState<Extract<KivoAvatarState, 'success' | 'error'>>()
  const confirmTool = useAppStore((state) => state.confirmTool)
  const toolActive = activeToolStatuses.has(tool.status)
  const avatarState: KivoAvatarState = toolVisualStatuses.has(tool.status) ? 'tool' : feedbackState ?? 'idle'
  const StatusIcon = tool.status === 'success'
    ? CheckCircle2
    : tool.status === 'error' || tool.status === 'rejected'
      ? XCircle
      : tool.status === 'awaiting-confirmation'
        ? ShieldAlert
        : CircleDashed

  useEffect(() => {
    const previousStatus = previousStatusRef.current
    previousStatusRef.current = tool.status
    if (feedbackTimerRef.current !== undefined) {
      window.clearTimeout(feedbackTimerRef.current)
      feedbackTimerRef.current = undefined
    }

    if (!animate) {
      setFeedbackState(undefined)
      return
    }

    if (toolActive) {
      setFeedbackState(undefined)
      return
    }

    const completedLiveTool = activeToolStatuses.has(previousStatus)
    const nextFeedback = completedLiveTool && tool.status === 'success'
      ? 'success'
      : completedLiveTool && tool.status === 'error'
        ? 'error'
        : undefined
    setFeedbackState(nextFeedback)
    if (nextFeedback) {
      feedbackTimerRef.current = window.setTimeout(() => {
        setFeedbackState(undefined)
        feedbackTimerRef.current = undefined
      }, nextFeedback === 'success' ? 480 : 320)
    }

    return () => {
      if (feedbackTimerRef.current !== undefined) window.clearTimeout(feedbackTimerRef.current)
    }
  }, [animate, tool.status, toolActive])

  return (
    <section className={clsx(styles.card, styles[tool.status])} aria-label={`工具调用：${tool.toolName}`}>
      <div className={styles.header}>
        <span className={styles.toolIcon}>
          <KivoAvatar
            state={avatarState}
            size={34}
            animated={animate && (toolActive || Boolean(feedbackState))}
            decorative
          />
        </span>
        <div>
          <strong>{tool.toolName}</strong>
          <small>本地 MCP 工具</small>
        </div>
        <span className={styles.status}><StatusIcon aria-hidden="true" />{statusText[tool.status]}</span>
      </div>
      <details open={tool.status === 'awaiting-confirmation'}>
        <summary>查看调用参数</summary>
        <pre>{JSON.stringify(tool.args, null, 2)}</pre>
      </details>
      {tool.result !== undefined && <pre className={styles.result}>{JSON.stringify(tool.result, null, 2)}</pre>}
      {tool.error && <p className={styles.error}>{tool.error}</p>}
      {tool.status === 'awaiting-confirmation' && (
        <div className={styles.actions}>
          <button type="button" className={styles.reject} onClick={() => void confirmTool(tool, false)}>拒绝</button>
          <button type="button" className={styles.allow} onClick={() => void confirmTool(tool, true)}>允许执行</button>
        </div>
      )}
    </section>
  )
}
