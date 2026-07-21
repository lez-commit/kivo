import { CheckCircle2, CircleDashed, ShieldAlert, Wrench, XCircle } from 'lucide-react'
import type { ToolCallEvent } from '@shared/types'
import clsx from '../lib/clsx'
import { useAppStore } from '../store/appStore'
import styles from './ToolCallCard.module.css'

const statusText: Record<ToolCallEvent['status'], string> = {
  pending: '等待执行',
  'awaiting-confirmation': '需要确认',
  running: '执行中',
  success: '已完成',
  error: '执行失败',
  rejected: '已拒绝'
}

export function ToolCallCard({ tool }: { tool: ToolCallEvent }): React.JSX.Element {
  const confirmTool = useAppStore((state) => state.confirmTool)
  const StatusIcon = tool.status === 'success'
    ? CheckCircle2
    : tool.status === 'error' || tool.status === 'rejected'
      ? XCircle
      : tool.status === 'awaiting-confirmation'
        ? ShieldAlert
        : CircleDashed

  return (
    <section className={clsx(styles.card, styles[tool.status])} aria-label={`工具调用：${tool.toolName}`}>
      <div className={styles.header}>
        <span className={styles.toolIcon}><Wrench aria-hidden="true" /></span>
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
