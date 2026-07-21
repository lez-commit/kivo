import { AlertCircle, BookOpen, CheckCircle2, FileText, Globe2, Link, LoaderCircle, MoreHorizontal, Plus, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import clsx from '../lib/clsx'
import { PageHeader } from '../components/PageHeader'
import { useAppStore } from '../store/appStore'
import common from './FeaturePages.module.css'
import styles from './KnowledgePage.module.css'

const importStageLabels = {
  reading: '读取中',
  parsing: '解析中',
  splitting: '切分中',
  embedding: '向量化中',
  saving: '保存索引',
  complete: '导入完成',
  error: '导入失败'
} as const

export function KnowledgePage(): React.JSX.Element {
  const [selectedId, setSelectedId] = useState<string>()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [urlError, setUrlError] = useState('')
  const knowledgeBases = useAppStore((state) => state.knowledgeBases)
  const importStates = useAppStore((state) => state.importStates)
  const createKnowledgeBase = useAppStore((state) => state.createKnowledgeBase)
  const renameKnowledgeBase = useAppStore((state) => state.renameKnowledgeBase)
  const deleteKnowledgeBase = useAppStore((state) => state.deleteKnowledgeBase)
  const importFiles = useAppStore((state) => state.importFiles)
  const importUrl = useAppStore((state) => state.importUrl)

  useEffect(() => {
    if (!selectedId && knowledgeBases[0]) setSelectedId(knowledgeBases[0].id)
    if (selectedId && !knowledgeBases.some((base) => base.id === selectedId)) setSelectedId(knowledgeBases[0]?.id)
  }, [knowledgeBases, selectedId])

  const selected = knowledgeBases.find((base) => base.id === selectedId)
  const visibleImports = useMemo(
    () => Object.values(importStates)
      .filter((item) => item.knowledgeBaseId === selectedId)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, 8),
    [importStates, selectedId]
  )

  const create = async (): Promise<void> => {
    const value = name.trim()
    if (!value) return
    await createKnowledgeBase(value)
    setName('')
    setCreating(false)
  }

  const addUrl = async (): Promise<void> => {
    if (!selected) return
    try {
      const parsed = new URL(url)
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error()
      setUrlError('')
      await importUrl(selected.id, parsed.toString())
      setUrl('')
    } catch {
      setUrlError('请输入有效的 http/https 网页地址')
    }
  }

  return (
    <main className={common.page}>
      <PageHeader
        title="知识库"
        description="本地资料与网页索引"
        actions={<button type="button" className={common.primaryButton} onClick={() => setCreating(true)}><Plus aria-hidden="true" />新建知识库</button>}
      />
      <div className={clsx(common.content, styles.layout)}>
        <aside className={styles.libraryList} aria-label="知识库列表">
          {creating && (
            <div className={styles.createRow}>
              <input
                autoFocus
                className={common.input}
                value={name}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') void create(); if (event.key === 'Escape') setCreating(false) }}
                placeholder="知识库名称"
                aria-label="知识库名称"
              />
              <button type="button" onClick={() => setCreating(false)} aria-label="取消" title="取消"><X aria-hidden="true" /></button>
            </div>
          )}
          {knowledgeBases.map((base) => (
            <button
              type="button"
              key={base.id}
              className={clsx(styles.libraryItem, base.id === selectedId && styles.selected)}
              onClick={() => setSelectedId(base.id)}
            >
              <span className={styles.libraryIcon}><BookOpen aria-hidden="true" /></span>
              <span>
                <strong>{base.name}</strong>
                <small>{base.sources.length} 项资料 · {base.chunkCount} Chunks</small>
              </span>
              <MoreHorizontal aria-hidden="true" />
            </button>
          ))}
          {!knowledgeBases.length && !creating && <p className={styles.noLibrary}>还没有知识库</p>}
        </aside>

        <section className={styles.detail}>
          {!selected ? (
            <div className={common.empty}>
              <BookOpen aria-hidden="true" />
              <h2>创建第一个知识库</h2>
              <p>支持 Markdown、TXT 和 http/https 网页</p>
              <button type="button" className={common.primaryButton} onClick={() => setCreating(true)}><Plus aria-hidden="true" />新建知识库</button>
            </div>
          ) : (
            <>
              <div className={styles.detailHeader}>
                <div>
                  <h2>{selected.name}</h2>
                  <p>{selected.sources.length}/20 个文件 · {selected.chunkCount}/5000 Chunks</p>
                </div>
                <div>
                  <button
                    type="button"
                    className={common.secondaryButton}
                    onClick={() => {
                      const value = window.prompt('新的知识库名称', selected.name)
                      if (value?.trim()) void renameKnowledgeBase(selected.id, value)
                    }}
                  >重命名</button>
                  <button
                    type="button"
                    className={common.dangerButton}
                    onClick={() => { if (window.confirm(`确定删除“${selected.name}”及其本地索引吗？`)) void deleteKnowledgeBase(selected.id) }}
                  >删除</button>
                </div>
              </div>

              <div className={styles.importBar}>
                <button type="button" className={common.primaryButton} onClick={() => void importFiles(selected.id)}>
                  <Upload aria-hidden="true" />导入 .md / .txt
                </button>
                <div className={styles.urlInput}>
                  <Link aria-hidden="true" />
                  <input value={url} onChange={(event) => { setUrl(event.target.value); setUrlError('') }} placeholder="https://example.com/article" aria-label="网页地址" />
                  <button type="button" onClick={() => void addUrl()} disabled={!url.trim()}>导入网页</button>
                </div>
              </div>
              {urlError && <p className={styles.urlError}>{urlError}</p>}

              {visibleImports.length > 0 && (
                <section className={styles.importProgress} aria-labelledby="import-progress-heading" aria-live="polite">
                  <h3 id="import-progress-heading">导入进度</h3>
                  <div className={styles.progressList}>
                    {visibleImports.map((item) => {
                      const sourceName = item.sourceName
                        ?? selected.sources.find((source) => source.id === item.sourceId)?.name
                        ?? '正在导入资料'
                      const failed = item.stage === 'error'
                      const complete = item.stage === 'complete'
                      const StatusIcon = failed ? AlertCircle : complete ? CheckCircle2 : LoaderCircle
                      return (
                        <article
                          key={item.sourceId}
                          className={clsx(styles.progressItem, failed && styles.progressError)}
                          role={failed ? 'alert' : 'status'}
                        >
                          <StatusIcon aria-hidden="true" />
                          <div className={styles.progressBody}>
                            <div className={styles.progressTitle}>
                              <strong>{sourceName}</strong>
                              <span>{importStageLabels[item.stage]} · {item.progress}%</span>
                            </div>
                            <progress
                              max="100"
                              value={item.progress}
                              aria-label={`${sourceName}导入进度`}
                              aria-valuetext={`${importStageLabels[item.stage]}，${item.progress}%`}
                            />
                            <p>{item.message}</p>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                </section>
              )}

              <div className={styles.sourceTable} role="table" aria-label="已导入资料">
                <div className={styles.tableHead} role="row">
                  <span>资料</span><span>类型</span><span>大小</span><span>状态</span>
                </div>
                {selected.sources.map((source) => (
                  <div className={styles.sourceRow} role="row" key={source.id}>
                    <span className={styles.sourceName}>{source.type === 'web' ? <Globe2 aria-hidden="true" /> : <FileText aria-hidden="true" />}<span><strong>{source.name}</strong><small>{source.url ?? source.path ?? `${source.chunkCount} 个 Chunks`}</small></span></span>
                    <span>{source.type === 'web' ? '网页' : '文件'}</span>
                    <span>{source.bytes ? `${(source.bytes / 1024).toFixed(1)} KB` : '-'}</span>
                    <span className={clsx(styles.status, styles[source.status])}>{source.status === 'ready' ? '已索引' : source.status === 'indexing' ? '索引中' : source.status === 'error' ? '失败' : '等待中'}</span>
                  </div>
                ))}
                {!selected.sources.length && (
                  <div className={styles.emptySources}><FileText aria-hidden="true" /><span>暂无资料</span></div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  )
}
