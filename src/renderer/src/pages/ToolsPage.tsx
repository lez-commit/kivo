import { CheckCircle2, CircleOff, Link2, RefreshCw, ShieldCheck, Wrench } from 'lucide-react'
import { useEffect } from 'react'
import { PageHeader } from '../components/PageHeader'
import { useAppStore } from '../store/appStore'
import common from './FeaturePages.module.css'
import styles from './ToolsPage.module.css'

const displayNames: Record<string, string> = {
  list_workspace_files: '列出工作区文件',
  read_text_file: '读取文本文件',
  save_note: '保存笔记',
  get_system_info: '获取系统信息'
}

export function ToolsPage(): React.JSX.Element {
  const tools = useAppStore((state) => state.tools)
  const connectTools = useAppStore((state) => state.connectTools)
  const reconnectTools = useAppStore((state) => state.reconnectTools)
  const setToolEnabled = useAppStore((state) => state.setToolEnabled)

  useEffect(() => {
    void connectTools()
  }, [connectTools])

  return (
    <main className={common.page}>
      <PageHeader title="工具连接" description="内置 MCP Server" />
      <div className={common.content}>
        <section className={styles.connection}>
          <span className={styles.serverIcon}><Link2 aria-hidden="true" /></span>
          <div>
            <h2>{tools.serverName}</h2>
            <p>本地 stdio · v{tools.serverVersion}</p>
          </div>
          <span className={tools.connected ? styles.connected : styles.disconnected}>
            {tools.connected ? <CheckCircle2 aria-hidden="true" /> : <CircleOff aria-hidden="true" />}
            {tools.connected ? '已连接' : '未连接'}
          </span>
        </section>

        {tools.error && <p className={styles.connectionError}>{tools.error}</p>}

        <div className={styles.sectionTitle}>
          <div><h2>可用工具</h2><p>{tools.tools.filter((tool) => tool.enabled).length}/{tools.tools.length} 已启用</p></div>
          <button type="button" className={common.secondaryButton} onClick={() => void reconnectTools()}><RefreshCw aria-hidden="true" />重新连接</button>
        </div>

        <section className={styles.toolList} aria-label="内置 MCP 工具">
          {tools.tools.map((tool) => (
            <article key={tool.name} className={styles.toolRow}>
              <span className={styles.toolIcon}><Wrench aria-hidden="true" /></span>
              <div className={styles.toolInfo}>
                <strong>{displayNames[tool.name] ?? tool.name}</strong>
                <code>{tool.name}</code>
                <p>{tool.description}</p>
              </div>
              {tool.requiresConfirmation && <span className={styles.confirmBadge}><ShieldCheck aria-hidden="true" />执行前确认</span>}
              <button
                type="button"
                className={styles.switch}
                role="switch"
                aria-checked={tool.enabled}
                aria-label={`${tool.enabled ? '停用' : '启用'} ${displayNames[tool.name] ?? tool.name}`}
                title={`${tool.enabled ? '停用' : '启用'}工具`}
                onClick={() => void setToolEnabled(tool.name, !tool.enabled)}
              >
                <span />
              </button>
            </article>
          ))}
        </section>
      </div>
    </main>
  )
}
