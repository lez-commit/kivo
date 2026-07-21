import { ArrowUp, Check, ChevronDown, CircleAlert, CircleStop, Database, Paperclip, Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import type { RunMode } from '@shared/types'
import clsx from '../lib/clsx'
import { useAppStore } from '../store/appStore'
import { IconButton } from './IconButton'
import styles from './Composer.module.css'

const modeOptions: Array<{ value: RunMode; label: string; description: string }> = [
  { value: 'smart', label: '智能选择', description: '自动选择对话、资料或工具' },
  { value: 'chat', label: '仅对话', description: '不检索资料，不调用工具' },
  { value: 'knowledge', label: '资料问答', description: '基于所选知识库回答' },
  { value: 'tools', label: '工具模式', description: '按需调用已启用工具' }
]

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

  const contextualSession = variant === 'welcome' ? undefined : session
  const mode = contextualSession?.mode ?? preferredMode
  const selectedMode = modeOptions.find((option) => option.value === mode) ?? modeOptions[0]!
  const selectedKnowledge = knowledgeBases.find((item) => item.id === contextualSession?.knowledgeBaseId)
  const selectedSkill = skills.find((item) => item.id === selectedSkillId)
  const isSending = Boolean(activeSessionId && activeRequests[activeSessionId])
  const requiresKnowledge = mode === 'knowledge' || selectedSkillId === 'find-answer'
  const missingKnowledge = requiresKnowledge && !selectedKnowledge
  const canSend = Boolean(value.trim()) && !isSending && !missingKnowledge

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

  return (
    <section className={clsx(styles.composer, styles[variant], className)} aria-label="消息输入区">
      <textarea
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        className={styles.input}
        placeholder={selectedSkill ? `输入内容，开始“${selectedSkill.name}”...` : '输入问题，粘贴网页链接，或拖入文件...'}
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
            label="导入资料"
            size={variant === 'compact' ? 'medium' : 'large'}
            onClick={() => navigate('knowledge')}
          />

          {variant !== 'welcome' && (
            <div className={styles.popoverWrap}>
              <button
                type="button"
                className={styles.knowledgeButton}
                onClick={() => setKnowledgeOpen((open) => !open)}
                aria-haspopup="listbox"
                aria-expanded={knowledgeOpen}
              >
                <Database aria-hidden="true" />
                <span>知识库：{selectedKnowledge?.name ?? '未选择'}</span>
              </button>
              {knowledgeOpen && (
                <div className={styles.knowledgeMenu} role="listbox" aria-label="选择知识库">
                  <button type="button" role="option" aria-selected={!selectedKnowledge} onClick={() => { setKnowledgeBase(undefined); setKnowledgeOpen(false) }}>
                    <span>不使用知识库</span>
                    {!selectedKnowledge && <Check aria-hidden="true" />}
                  </button>
                  {knowledgeBases.map((base) => (
                    <button key={base.id} type="button" role="option" aria-selected={base.id === selectedKnowledge?.id} onClick={() => { setKnowledgeBase(base.id); setKnowledgeOpen(false) }}>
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
              className={styles.modeButton}
              onClick={() => setModeOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={modeOpen}
            >
              <span>{selectedMode.label}</span>
              <ChevronDown aria-hidden="true" />
            </button>
            {modeOpen && (
              <div className={styles.modeMenu} role="menu">
                {modeOptions.map((option) => (
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={mode === option.value}
                    key={option.value}
                    onClick={() => { setRunMode(option.value); setModeOpen(false) }}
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
