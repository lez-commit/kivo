import { ArrowRight, FileText, NotebookPen, Search, Sparkles, UsersRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { SkillDefinition } from '@shared/types'
import { PageHeader } from '../components/PageHeader'
import { bridge } from '../lib/bridge'
import { useAppStore } from '../store/appStore'
import common from './FeaturePages.module.css'
import styles from './SkillsPage.module.css'

const icons: Record<SkillDefinition['id'], LucideIcon> = {
  'find-answer': Search,
  'summarize-document': FileText,
  'meeting-minutes': UsersRound,
  'study-notes': NotebookPen
}

export function SkillsPage(): React.JSX.Element {
  const skills = useAppStore((state) => state.skills)
  const availableSkills = bridge.isWeb ? skills.filter((skill) => skill.id !== 'find-answer') : skills
  const selectSkill = useAppStore((state) => state.selectSkill)
  const [selectedId, setSelectedId] = useState<SkillDefinition['id']>(bridge.isWeb ? 'summarize-document' : 'find-answer')
  const selected = availableSkills.find((skill) => skill.id === selectedId) ?? availableSkills[0]

  return (
    <main className={common.page}>
      <PageHeader title="快捷任务" description="固定模板 · 结构化输出" />
      <div className={common.content}>
        <div className={styles.grid}>
          <section className={styles.skillList} aria-label="快捷任务列表">
            {availableSkills.map((skill) => {
              const Icon = icons[skill.id]
              return (
                <button type="button" key={skill.id} className={selected?.id === skill.id ? styles.selected : undefined} onClick={() => setSelectedId(skill.id)}>
                  <span><Icon aria-hidden="true" /></span>
                  <div><strong>{skill.name}</strong><small>{skill.description}</small></div>
                  <ArrowRight aria-hidden="true" />
                </button>
              )
            })}
          </section>

          {selected && (
            <section className={styles.detail}>
              <span className={styles.detailIcon}><Sparkles aria-hidden="true" /></span>
              <div className={styles.titleRow}>
                <div><h2>{selected.name}</h2><p>{selected.description}</p></div>
                <span>v{selected.version}</span>
              </div>
              <div className={styles.definition}>
                <h3>输出结构</h3>
                <ol>{selected.outputSections.map((section) => <li key={section}>{section}</li>)}</ol>
              </div>
              <div className={styles.definition}>
                <h3>任务模板</h3>
                <p>{selected.promptTemplate}</p>
              </div>
              <button type="button" className={common.primaryButton} onClick={() => void selectSkill(selected.id)}>
                使用此任务<ArrowRight aria-hidden="true" />
              </button>
            </section>
          )}
        </div>
      </div>
    </main>
  )
}
