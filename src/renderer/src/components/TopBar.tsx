import { PanelLeft } from 'lucide-react'
import clsx from '../lib/clsx'
import { useAppStore } from '../store/appStore'
import { IconButton } from './IconButton'
import { SidebarExpandButton } from './SidebarExpandButton'
import styles from './TopBar.module.css'

interface TopBarProps {
  welcome?: boolean
}

export function TopBar({ welcome = false }: TopBarProps): React.JSX.Element | null {
  const createSession = useAppStore((state) => state.createSession)
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed)
  const toggleSidebar = useAppStore((state) => state.toggleSidebar)

  if (!welcome && !sidebarCollapsed) return null

  return (
    <header className={clsx(styles.bar, welcome && styles.welcome)}>
      {welcome ? (
        <IconButton
          icon={PanelLeft}
          label="打开工作台"
          size="small"
          tone="ghost"
          className={styles.leftButton}
          onClick={() => {
            if (sidebarCollapsed) toggleSidebar()
            void createSession()
          }}
        />
      ) : (
        <SidebarExpandButton className={styles.leftButton} />
      )}
    </header>
  )
}
