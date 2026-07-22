import { ArrowUp, Check, ChevronDown, CircleAlert, CircleStop, Database, Paperclip, Plus, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { RunMode } from '@shared/types'
import clsx from '../lib/clsx'
import { bridge } from '../lib/bridge'
import { useAppStore } from '../store/appStore'
import { IconButton } from './IconButton'
import styles from './Composer.module.css'

const modeOptions: Array<{ value: RunMode; label: string; description: string }> = [
  { value: 'smart', label: '智能选择', description: '自动选择对话、资料或工具' },
  { value: 'chat', label: '仅对话', description: '不检索资料，不调用工具' },
  { value: 'knowledge', label: '资料问答', description: '基于所选知识库回答' },
  { value: 'tools', label: '工具模式', description: '按需调用已启用工具' }
]

const handlePopupNavigation = (
  event: React.KeyboardEvent<HTMLElement>,
  itemSelector: string
): void => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(`${itemSelector}:not(:disabled)`)
  )
  if (items.length === 0) return

  event.preventDefault()
  const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement)
  let nextIndex = 0
  if (event.key === 'End') nextIndex = items.length - 1
  if (event.key === 'ArrowDown') nextIndex = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length
  if (event.key === 'ArrowUp') nextIndex = activeIndex < 0 ? items.length - 1 : (activeIndex - 1 + items.length) % items.length
  items[nextIndex]?.focus()
}

interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  variant?: 'welcome' | 'workbench' | 'compact'
  autoFocus?: boolean
  className?: string
}

export function Composer({
  value,
  onChange,
  onSend,
  variant = 'workbench',
  autoFocus = false,
  className
}: ComposerProps): React.JSX.Element {
  const [modeOpen, setModeOpen] = useState(false)
  const [knowledgeOpen, setKnowledgeOpen] = useState(false)
  const knowledgeHintId = useId()
  const knowledgeMenuId = useId()
  const modeMenuId = useId()
  const knowledgeButtonRef = useRef<HTMLButtonElement>(null)
  const modeButtonRef = useRef<HTMLButtonElement>(null)
  const knowledgeMenuRef = useRef<HTMLDivElement>(null)
  const modeMenuRef = useRef<HTMLDivElement>(null)
  const activeSessionId = useAppStore((state) => state.activeSessionId)
  const session = useAppStore((state) => state.sessions.find((item) => item.id === state.activeSessionId))
  const preferredMode = useAppStore((state) => state.preferredMode)
  const knowledgeBases = useAppStore((state) => state.knowledgeBases)
  const selectedSkillId = useAppStore((state) => state.selectedSkillId)
  const skills = useAppStore((state) => state.skills)
  const activeRequests = useAppStore((state) => state.activeRequests)
  const setRunMode = useAppStore((state) => state.setRunMode)
  const setKnowledgeBase = useAppStore((state) => state.setKnowledgeBase)
  const navigate = useAppStore((state) => state.navigate)
  const stopGeneration = useAppStore((state) => state.stopGeneration)
  const webMode = bridge.isWeb

  const contextualSession = variant === 'welcome' ? undefined : session
  const requestedMode = contextualSession?.mode ?? preferredMode
  const mode = webMode && requestedMode !== 'smart' && requestedMode !== 'chat' ? 'smart' : requestedMode
  const availableModes = webMode ? modeOptions.filter((option) => option.value === 'smart' || option.value === 'chat') : modeOptions
  const selectedMode = availableModes.find((option) => option.value === mode) ?? availableModes[0]!
  const selectedKnowledge = knowledgeBases.find((item) => item.id === contextualSession?.knowledgeBaseId)
  const selectedSkill = skills.find((item) => item.id === selectedSkillId)
  const isSending = Boolean(activeSessionId && activeRequests[activeSessionId])
  const requiresKnowledge = !webMode && (mode === 'knowledge' || selectedSkillId === 'find-answer')
  const missingKnowledge = requiresKnowledge && !selectedKnowledge
  const canSend = Boolean(value.trim()) && !isSending && !missingKnowledge

  useEffect(() => {
    if (!webMode || requestedMode === 'smart' || requestedMode === 'chat') return
    void setRunMode('smart')
  }, [requestedMode, setRunMode, webMode])

  useEffect(() => {
    if (!knowledgeOpen) return
    const currentOption = knowledgeMenuRef.current?.querySelector<HTMLButtonElement>(
      '[role="option"][aria-selected="true"]'
    )
    const firstOption = knowledgeMenuRef.current?.querySelector<HTMLButtonElement>('[role="option"]')
    ;(currentOption ?? firstOption)?.focus()
  }, [knowledgeOpen])

  useEffect(() => {
    if (!modeOpen) return
    const currentOption = modeMenuRef.current?.querySelector<HTMLButtonElement>(
      '[role="menuitemradio"][aria-checked="true"]'
    )
    const firstOption = modeMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"]')
    ;(currentOption ?? firstOption)?.focus()
  }, [modeOpen])

  const restoreTriggerFocus = (trigger: HTMLButtonElement | null): void => {
    window.setTimeout(() => trigger?.focus())
  }

  const selectKnowledge = (id?: string): void => {
    void setKnowledgeBase(id)
    setKnowledgeOpen(false)
    restoreTriggerFocus(knowledgeButtonRef.current)
  }

  const selectMode = (nextMode: RunMode): void => {
    void setRunMode(nextMode)
    setModeOpen(false)
    restoreTriggerFocus(modeButtonRef.current)
  }

  const handleKnowledgeRequiredAction = (): void => {
    if (variant !== 'welcome' && knowledgeBases.length > 0) {
      setModeOpen(false)
      setKnowledgeOpen(true)
      return
    }
    navigate('knowledge')
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (canSend) onSend()
    }
  }

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape') return
    const focusTarget = knowledgeOpen ? knowledgeButtonRef.current : modeOpen ? modeButtonRef.current : null
    if (!focusTarget) return
    event.preventDefault()
    event.stopPropagation()
    setKnowledgeOpen(false)
    setModeOpen(false)
    restoreTriggerFocus(focusTarget)
  }

  return (
    <section
      className={clsx(styles.composer, styles[variant], className)}
      aria-label="消息输入区"
      onKeyDown={handleComposerKeyDown}
    >
      <textarea
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        className={styles.input}
        placeholder={selectedSkill ? `输入内容，开始“${selectedSkill.name}”...` : webMode ? '输入问题，开始对话...' : '输入问题，粘贴网页链接，或拖入文件...'}
        aria-label="输入问题或任务"
        aria-invalid={missingKnowledge}
        aria-describedby={missingKnowledge ? knowledgeHintId : undefined}
      />

      {variant === 'workbench' && <span className={styles.dotPattern} aria-hidden="true" />}

      {missingKnowledge && (
        <div id={knowledgeHintId} className={styles.knowledgeRequired} role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{selectedSkillId === 'find-answer' ? '从资料中查找答案需要知识库' : '资料问答需要知识库'}</span>
          <button type="button" onClick={handleKnowledgeRequiredAction}>
            {knowledgeBases.length > 0 && variant !== 'welcome' ? '选择知识库' : '前往知识库'}
          </button>
        </div>
      )}

      <div className={styles.controls}>
        <div className={styles.leftControls}>
          <IconButton
            icon={variant === 'compact' ? Paperclip : Plus}
            label={webMode ? '导入资料仅在桌面版可用' : '导入资料'}
            size={variant === 'compact' ? 'medium' : 'large'}
            disabled={webMode}
            onClick={() => navigate('knowledge')}
          />

          {variant !== 'welcome' && !webMode && (
            <div className={styles.popoverWrap}>
              <button
                type="button"
                ref={knowledgeButtonRef}
                className={styles.knowledgeButton}
                onClick={() => {
                  setModeOpen(false)
                  setKnowledgeOpen((open) => !open)
                }}
                aria-haspopup="listbox"
                aria-expanded={knowledgeOpen}
                aria-controls={knowledgeOpen ? knowledgeMenuId : undefined}
              >
                <Database aria-hidden="true" />
                <span>知识库：{selectedKnowledge?.name ?? '未选择'}</span>
              </button>
              {knowledgeOpen && (
                <div
                  id={knowledgeMenuId}
                  ref={knowledgeMenuRef}
                  className={styles.knowledgeMenu}
                  role="listbox"
                  aria-label="选择知识库"
                  onKeyDown={(event) => handlePopupNavigation(event, '[role="option"]')}
                >
                  <button type="button" role="option" aria-selected={!selectedKnowledge} onClick={() => selectKnowledge()}>
                    <span>不使用知识库</span>
                    {!selectedKnowledge && <Check aria-hidden="true" />}
                  </button>
                  {knowledgeBases.map((base) => (
                    <button key={base.id} type="button" role="option" aria-selected={base.id === selectedKnowledge?.id} onClick={() => selectKnowledge(base.id)}>
                      <span>{base.name}</span>
                      {base.id === selectedKnowledge?.id && <Check aria-hidden="true" />}
                    </button>
                  ))}
                  {knowledgeBases.length === 0 && <p>请先在知识库页面导入资料</p>}
                </div>
              )}
            </div>
          )}

          {selectedSkill && (
            <span className={styles.skillBadge}>
              {selectedSkill.name}
              <button type="button" aria-label="取消快捷任务" title="取消快捷任务" onClick={() => void useAppStore.getState().selectSkill(undefined)}>
                <X aria-hidden="true" />
              </button>
            </span>
          )}
        </div>

        <div className={styles.rightControls}>
          <div className={styles.popoverWrap}>
            <button
              type="button"
              ref={modeButtonRef}
              className={styles.modeButton}
              onClick={() => {
                setKnowledgeOpen(false)
                setModeOpen((open) => !open)
              }}
              aria-haspopup="menu"
              aria-expanded={modeOpen}
              aria-controls={modeOpen ? modeMenuId : undefined}
            >
              <span>{selectedMode.label}</span>
              <ChevronDown aria-hidden="true" />
            </button>
            {modeOpen && (
              <div
                id={modeMenuId}
                ref={modeMenuRef}
                className={styles.modeMenu}
                role="menu"
                aria-label="选择运行模式"
                onKeyDown={(event) => handlePopupNavigation(event, '[role="menuitemradio"]')}
              >
                {availableModes.map((option) => (
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={mode === option.value}
                    key={option.value}
                    onClick={() => selectMode(option.value)}
                  >
                    <span>
                      <strong>{option.label}</strong>
                      <small>{option.description}</small>
                    </span>
                    {mode === option.value && <Check aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          {isSending ? (
            <IconButton icon={CircleStop} label="停止生成" size={variant === 'compact' ? 'medium' : 'large'} tone="primary" onClick={() => void stopGeneration()} />
          ) : (
            <IconButton icon={ArrowUp} label="发送" size={variant === 'compact' ? 'medium' : 'large'} tone="primary" disabled={!canSend} onClick={onSend} />
          )}
        </div>
      </div>
    </section>
  )
}
