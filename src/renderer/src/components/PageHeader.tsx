import { useAppStore } from '../store/appStore'
import clsx from '../lib/clsx'
import { SidebarExpandButton } from './SidebarExpandButton'
import styles from './PageHeader.module.css'

interface PageHeaderProps {
  title: string
  description?: string
  actions?: React.ReactNode
}

export function PageHeader({ title, description, actions }: PageHeaderProps): React.JSX.Element {
  const collapsed = useAppStore((state) => state.sidebarCollapsed)

  return (
    <header className={styles.header}>
      <span className={clsx(styles.sidebarToggleSlot, collapsed && styles.sidebarToggleSlotVisible)}>
        {collapsed && <SidebarExpandButton />}
      </span>
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  )
}
