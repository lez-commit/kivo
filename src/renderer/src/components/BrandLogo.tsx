import clsx from '../lib/clsx'
import styles from './BrandLogo.module.css'

interface BrandLogoProps {
  size?: 'compact' | 'sidebar' | 'workbench' | 'welcome'
  animate?: boolean
  onClick?: () => void
}

export function BrandLogo({ size = 'workbench', animate = false, onClick }: BrandLogoProps): React.JSX.Element {
  const content = (
    <span className={clsx(styles.frame, styles[size], animate && styles.animate)}>
      <img src="./brand/kivo-logo.png" alt="Kivo" className={styles.image} draggable={false} />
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
