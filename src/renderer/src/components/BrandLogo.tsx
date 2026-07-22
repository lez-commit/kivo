import clsx from '../lib/clsx'
import { KivoAvatar } from './brand/KivoAvatar'
import styles from './BrandLogo.module.css'

interface BrandLogoProps {
  size?: 'compact' | 'sidebar' | 'workbench' | 'welcome'
  animate?: boolean
  onClick?: () => void
}

export function BrandLogo({ size = 'workbench', animate = false, onClick }: BrandLogoProps): React.JSX.Element {
  const avatarSize = size === 'sidebar' ? 51 : size === 'compact' ? 18 : 115
  const content = (
    <span className={clsx(styles.frame, styles[size], animate && styles.animate)} role="img" aria-label="Kivo">
      <KivoAvatar
        state="idle"
        size={avatarSize}
        animated={animate}
        className={styles.avatar}
        decorative
      />
      <span className={styles.wordmark} aria-hidden="true">
        <img src="./brand/kivo-logo.png" alt="" className={styles.wordmarkImage} draggable={false} />
      </span>
      {animate && <span className={styles.highlight} aria-hidden="true" />}
    </span>
  )

  if (!onClick) return content
  return (
    <button type="button" className={styles.button} onClick={onClick} aria-label="返回 Kivo 欢迎页" title="返回首页">
      {content}
    </button>
  )
}
