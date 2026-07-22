import { CheckCircle2, Eye, EyeOff, FolderOpen, LoaderCircle, MonitorSmartphone, Save, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ProviderConfig, PublicSettings, TestConnectionResult } from '@shared/types'
import { bridge } from '../lib/bridge'
import { PageHeader } from '../components/PageHeader'
import { useAppStore } from '../store/appStore'
import common from './FeaturePages.module.css'
import styles from './SettingsPage.module.css'

interface ProviderEditorProps {
  title: string
  description: string
  config: ProviderConfig
  apiKey: string
  showKey: boolean
  result?: TestConnectionResult
  testing: boolean
  webMode: boolean
  disabled?: boolean
  onConfig: (config: ProviderConfig) => void
  onApiKey: (value: string) => void
  onToggleKey: () => void
  onTest: () => void
}

function ProviderEditor(props: ProviderEditorProps): React.JSX.Element {
  const keyStatus = props.config.hasApiKey
    ? props.webMode ? '当前页面已配置' : '已安全保存'
    : undefined

  return (
    <section className={styles.provider}>
      <div className={styles.providerTitle}>
        <div><h2>{props.title}</h2><p>{props.description}</p></div>
        <button type="button" className={common.secondaryButton} disabled={props.testing || props.disabled} onClick={props.onTest}>
          {props.testing ? <LoaderCircle className={styles.spin} aria-hidden="true" /> : null}
          {props.testing ? '测试中' : props.disabled ? '请在 App 内测试' : '测试连接'}
        </button>
      </div>
      {props.result && (
        <p className={props.result.ok ? styles.testSuccess : styles.testError}>
          {props.result.ok ? <CheckCircle2 aria-hidden="true" /> : <XCircle aria-hidden="true" />}
          {props.result.message}{props.result.ok ? ` · ${props.result.latencyMs}ms` : ''}
        </p>
      )}
      <div className={styles.providerFields}>
        <label className={common.field}>
          <span>Base URL</span>
          <input className={common.input} type="url" value={props.config.baseUrl} onChange={(event) => props.onConfig({ ...props.config, baseUrl: event.target.value })} placeholder="https://api.example.com/v1" disabled={props.disabled} />
          {props.webMode && !props.disabled ? <small>Web 版仅允许 DeepSeek 与 DashScope 兼容接口</small> : null}
        </label>
        <label className={common.field}>
          <span>模型名称</span>
          <input className={common.input} value={props.config.model} onChange={(event) => props.onConfig({ ...props.config, model: event.target.value })} placeholder="model-name" disabled={props.disabled} />
        </label>
        <label className={common.field}>
          <span>API Key {keyStatus && <small>{keyStatus}</small>}</span>
          <span className={styles.secretInput}>
            <input
              type={props.showKey ? 'text' : 'password'}
              value={props.apiKey}
              onChange={(event) => props.onApiKey(event.target.value)}
              placeholder={props.disabled ? '请在 Kivo App 中配置' : props.config.hasApiKey ? '留空则不更改' : '输入 API Key'}
              autoComplete="new-password"
              disabled={props.disabled}
            />
            <button type="button" disabled={props.disabled} aria-label={props.showKey ? '隐藏 API Key' : '显示 API Key'} title={props.showKey ? '隐藏 API Key' : '显示 API Key'} onClick={props.onToggleKey}>
              {props.showKey ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
          </span>
          <small>{props.disabled
            ? 'Embedding 与资料索引暂时仅在 Kivo App 中可用'
            : props.webMode
              ? '密钥只保留在当前页面内存，刷新或关闭页面后清除'
              : '密钥仅发送到主进程并使用系统安全存储加密'}</small>
        </label>
      </div>
    </section>
  )
}

export function SettingsPage(): React.JSX.Element {
  const webMode = bridge.isWeb
  const settings = useAppStore((state) => state.settings)
  const saveSettings = useAppStore((state) => state.saveSettings)
  const testConnection = useAppStore((state) => state.testConnection)
  const [form, setForm] = useState<PublicSettings>(settings)
  const [chatKey, setChatKey] = useState('')
  const [embeddingKey, setEmbeddingKey] = useState('')
  const [chatKeyTouched, setChatKeyTouched] = useState(false)
  const [embeddingKeyTouched, setEmbeddingKeyTouched] = useState(false)
  const [showChatKey, setShowChatKey] = useState(false)
  const [showEmbeddingKey, setShowEmbeddingKey] = useState(false)
  const [testing, setTesting] = useState<'chat' | 'embedding'>()
  const [results, setResults] = useState<Partial<Record<'chat' | 'embedding', TestConnectionResult>>>({})
  const [saved, setSaved] = useState(false)

  useEffect(() => setForm(settings), [settings])

  const keyChanges = (): { chat?: string; embedding?: string } => ({
    ...(chatKeyTouched ? { chat: chatKey } : {}),
    ...(embeddingKeyTouched ? { embedding: embeddingKey } : {})
  })

  const save = async (): Promise<void> => {
    await saveSettings(form, keyChanges())
    setChatKey('')
    setEmbeddingKey('')
    setChatKeyTouched(false)
    setEmbeddingKeyTouched(false)
    setSaved(true)
    window.setTimeout(() => setSaved(false), 1700)
  }

  const test = async (provider: 'chat' | 'embedding'): Promise<void> => {
    setTesting(provider)
    try {
      await saveSettings(form, keyChanges())
      const result = await testConnection(provider)
      setResults((current) => ({ ...current, [provider]: result }))
    } catch (error) {
      setResults((current) => ({ ...current, [provider]: { ok: false, latencyMs: 0, message: error instanceof Error ? error.message : '连接失败' } }))
    } finally {
      setTesting(undefined)
    }
  }

  const chooseDirectory = async (): Promise<void> => {
    const path = await bridge.app.chooseDirectory()
    if (path) setForm((current) => ({ ...current, authorizedRoot: path }))
  }

  return (
    <main className={common.page}>
      <PageHeader
        title="设置"
        description="模型、存储与外观"
        actions={<button type="button" className={common.primaryButton} onClick={() => void save()}>{saved ? <CheckCircle2 aria-hidden="true" /> : <Save aria-hidden="true" />}{saved ? '已保存' : '保存设置'}</button>}
      />
      <div className={common.content}>
        {webMode && (
          <aside className={styles.previewNotice} role="note">
            <MonitorSmartphone aria-hidden="true" />
            <div>
              <strong>Web 版已支持真实聊天</strong>
              <p>聊天请求从浏览器直达你选择的模型服务，Key 不会上传到 Kivo。知识库、Embedding 和本地工具仍需使用 Kivo App。</p>
            </div>
          </aside>
        )}
        <div className={styles.settings}>
          <ProviderEditor
            title="聊天模型"
            description="用于对话、快捷任务和 Agent 推理"
            config={form.chat}
            apiKey={chatKey}
            showKey={showChatKey}
            result={results.chat}
            testing={testing === 'chat'}
            webMode={webMode}
            onConfig={(chat) => setForm((current) => ({ ...current, chat }))}
            onApiKey={(value) => { setChatKey(value); setChatKeyTouched(true) }}
            onToggleKey={() => setShowChatKey((value) => !value)}
            onTest={() => void test('chat')}
          />
          <ProviderEditor
            title="Embedding 模型"
            description="仅用于资料分块向量化和检索"
            config={form.embedding}
            apiKey={embeddingKey}
            showKey={showEmbeddingKey}
            result={results.embedding}
            testing={testing === 'embedding'}
            webMode={webMode}
            disabled={webMode}
            onConfig={(embedding) => setForm((current) => ({ ...current, embedding }))}
            onApiKey={(value) => { setEmbeddingKey(value); setEmbeddingKeyTouched(true) }}
            onToggleKey={() => setShowEmbeddingKey((value) => !value)}
            onTest={() => void test('embedding')}
          />

          <section className={styles.general}>
            <div className={styles.providerTitle}><div><h2>常规</h2><p>运行参数与本地授权目录</p></div></div>
            <div className={styles.generalGrid}>
              <label className={common.field}>
                <span>主题</span>
                <select className={common.select} value={form.theme} onChange={(event) => setForm((current) => ({ ...current, theme: event.target.value as PublicSettings['theme'] }))}>
                  <option value="light">浅色</option>
                  <option value="dark">深色</option>
                  <option value="system">跟随系统</option>
                </select>
              </label>
              <label className={common.field}>
                <span>Temperature · {form.temperature.toFixed(1)}</span>
                <input className={styles.range} type="range" min="0" max="2" step="0.1" value={form.temperature} onChange={(event) => setForm((current) => ({ ...current, temperature: Number(event.target.value) }))} />
              </label>
              <div className={common.field}>
                <span>工具读取授权目录</span>
                <div className={styles.pathField}>
                  <input className={common.input} value={form.authorizedRoot ?? ''} readOnly placeholder="尚未选择" />
                  <button type="button" className={common.secondaryButton} disabled={webMode} onClick={() => void chooseDirectory()}><FolderOpen aria-hidden="true" />{webMode ? '仅桌面版支持' : '选择目录'}</button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}
