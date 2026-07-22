import { bridge } from '../lib/bridge'
import styles from './WebPreviewBadge.module.css'

export function WebPreviewBadge(): React.JSX.Element | null {
  if (!bridge.isMock) return null

  return (
    <span className={styles.badge} aria-label="当前为网页演示环境">
      网页演示
    </span>
  )
}
