import { Archive, Check, Copy, Download, FileText, Save, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { MarkdownMessage } from '../components/MarkdownMessage'
import { PageHeader } from '../components/PageHeader'
import { useAppStore } from '../store/appStore'
import common from './FeaturePages.module.css'
import styles from './ArtifactsPage.module.css'

export function ArtifactsPage(): React.JSX.Element {
  const artifacts = useAppStore((state) => state.artifacts)
  const updateArtifact = useAppStore((state) => state.updateArtifact)
  const deleteArtifact = useAppStore((state) => state.deleteArtifact)
  const exportArtifact = useAppStore((state) => state.exportArtifact)
  const [selectedId, setSelectedId] = useState<string>()
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [copied, setCopied] = useState(false)
  const [mode, setMode] = useState<'edit' | 'preview'>('preview')

  const selected = artifacts.find((artifact) => artifact.id === selectedId) ?? artifacts[0]

  useEffect(() => {
    if (!selected) {
      setSelectedId(undefined)
      setTitle('')
      setContent('')
      return
    }
    if (selectedId !== selected.id) setSelectedId(selected.id)
    setTitle(selected.title)
    setContent(selected.content)
  }, [selected?.id, selected?.updatedAt])

  const copy = async (): Promise<void> => {
    if (!selected) return
    await navigator.clipboard.writeText(`# ${title}\n\n${content}`)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <main className={common.page}>
      <PageHeader title="成果库" description="已保存的结构化内容" />
      <div className={common.content}>
        {!selected ? (
          <div className={common.empty}>
            <Archive aria-hidden="true" />
            <h2>成果库还是空的</h2>
            <p>对话或快捷任务的回答可以保存到这里</p>
          </div>
        ) : (
          <div className={styles.layout}>
            <aside className={styles.list} aria-label="成果列表">
              {artifacts.map((artifact) => (
                <button type="button" key={artifact.id} className={artifact.id === selected.id ? styles.selected : undefined} onClick={() => setSelectedId(artifact.id)}>
                  <span><FileText aria-hidden="true" /></span>
                  <div>
                    <strong>{artifact.title}</strong>
                    <small>{new Date(artifact.updatedAt).toLocaleDateString('zh-CN')}</small>
                  </div>
                </button>
              ))}
            </aside>

            <section className={styles.editor}>
              <div className={styles.editorHeader}>
                <input value={title} onChange={(event) => setTitle(event.target.value)} aria-label="成果标题" />
                <div className={styles.actions}>
                  <button type="button" className={common.secondaryButton} onClick={() => void copy()}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? '已复制' : '复制'}</button>
                  <button type="button" className={common.secondaryButton} onClick={() => void exportArtifact(selected.id)}><Download aria-hidden="true" />导出</button>
                  <button type="button" className={common.primaryButton} onClick={() => void updateArtifact(selected.id, { title: title.trim() || selected.title, content })}><Save aria-hidden="true" />保存</button>
                  <button type="button" className={styles.deleteButton} aria-label="删除成果" title="删除成果" onClick={() => { if (window.confirm(`确定删除“${selected.title}”吗？`)) void deleteArtifact(selected.id) }}><Trash2 aria-hidden="true" /></button>
                </div>
              </div>
              <div className={styles.tabs} role="tablist">
                <button type="button" role="tab" aria-selected={mode === 'preview'} className={mode === 'preview' ? styles.activeTab : undefined} onClick={() => setMode('preview')}>预览</button>
                <button type="button" role="tab" aria-selected={mode === 'edit'} className={mode === 'edit' ? styles.activeTab : undefined} onClick={() => setMode('edit')}>编辑 Markdown</button>
              </div>
              {mode === 'edit' ? (
                <textarea value={content} onChange={(event) => setContent(event.target.value)} aria-label="成果内容" spellCheck={false} />
              ) : (
                <div className={styles.preview}><MarkdownMessage content={content} /></div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  )
}
