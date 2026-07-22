import { bridge } from '../lib/bridge'
import styles from './WebPreviewBadge.module.css'

export function WebPreviewBadge(): React.JSX.Element | null {
  if (!bridge.isWeb) return null

  return (
    <span className={styles.badge} aria-label="当前为 Kivo Web 版">
      Web Beta
    </span>
  )
}
