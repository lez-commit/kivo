import { PanelLeft } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { IconButton } from './IconButton'

interface SidebarExpandButtonProps {
  className?: string
}

export function SidebarExpandButton({ className }: SidebarExpandButtonProps): React.JSX.Element {
  const toggleSidebar = useAppStore((state) => state.toggleSidebar)

  const expandSidebar = (event: React.MouseEvent<HTMLButtonElement>): void => {
    toggleSidebar()
    if (event.detail === 0) {
      window.setTimeout(() => {
        document.querySelector<HTMLButtonElement>('[aria-label="收起侧边栏"]')?.focus()
      })
    }
  }

  return (
    <IconButton
      icon={PanelLeft}
      label="展开侧边栏"
      size="small"
      tone="ghost"
      className={className}
      aria-expanded={false}
      onClick={expandSidebar}
    />
  )
}
