import { FolderOpen, HelpCircle, PanelLeft, Plug, Sun, Moon, X } from 'lucide-react'
import { useState } from 'react'
import clsx from '../lib/clsx'
import { useAppStore } from '../store/appStore'
import { IconButton } from './IconButton'
import styles from './TopBar.module.css'

interface TopBarProps {
  welcome?: boolean
}

export function TopBar({ welcome = false }: TopBarProps): React.JSX.Element {
  const [helpOpen, setHelpOpen] = useState(false)
  const navigate = useAppStore((state) => state.navigate)
  const createSession = useAppStore((state) => state.createSession)
  const settings = useAppStore((state) => state.settings)
  const setTheme = useAppStore((state) => state.setTheme)
  const tools = useAppStore((state) => state.tools)
  const toggleSidebar = useAppStore((state) => state.toggleSidebar)

  const openWorkbench = (): void => {
    if (welcome) void createSession()
    else toggleSidebar()
  }

  return (
    <header className={clsx(styles.bar, welcome && styles.welcome)}>
      {welcome ? (
        <IconButton icon={PanelLeft} label="打开工作台" tone="ghost" className={styles.leftButton} onClick={openWorkbench} />
      ) : <span />}

      <button type="button" className={styles.importButton} onClick={() => navigate('knowledge')}>
        <FolderOpen aria-hidden="true" />
        <span>导入资料开始工作</span>
      </button>

      {!welcome && (
        <div className={styles.actions}>
          <IconButton
            icon={Plug}
            label={tools.connected ? '内置工具已连接' : '内置工具未连接'}
            indicator={tools.connected ? 'online' : 'offline'}
            onClick={() => navigate('tools')}
          />
          <IconButton
            icon={settings.theme === 'dark' ? Moon : Sun}
            label={settings.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
            onClick={() => void setTheme(settings.theme === 'dark' ? 'light' : 'dark')}
          />
          <IconButton icon={HelpCircle} label="帮助" onClick={() => setHelpOpen((open) => !open)} />
        </div>
      )}

      {helpOpen && (
        <section className={styles.help} role="dialog" aria-label="Kivo 帮助">
          <div className={styles.helpTitle}>
            <strong>Kivo 使用帮助</strong>
            <IconButton icon={X} label="关闭帮助" size="small" tone="ghost" onClick={() => setHelpOpen(false)} />
          </div>
          <p>输入问题即可开始对话，也可以先导入本地资料或网页。</p>
          <p>工具模式下，涉及写入的操作会先展示参数并等待你的确认。</p>
        </section>
      )}
    </header>
  )
}
