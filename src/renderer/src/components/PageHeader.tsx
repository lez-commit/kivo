import { PanelLeft } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { IconButton } from './IconButton'
import styles from './PageHeader.module.css'

interface PageHeaderProps {
  title: string
  description?: string
  actions?: React.ReactNode
}

export function PageHeader({ title, description, actions }: PageHeaderProps): React.JSX.Element {
  const collapsed = useAppStore((state) => state.sidebarCollapsed)
  const toggleSidebar = useAppStore((state) => state.toggleSidebar)

  return (
    <header className={styles.header}>
      {collapsed && <IconButton icon={PanelLeft} label="展开侧边栏" size="small" tone="ghost" onClick={toggleSidebar} />}
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  )
}
