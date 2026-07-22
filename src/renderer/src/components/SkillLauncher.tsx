import { ArrowRight, FileText, MoreHorizontal, NotebookPen, Search, UsersRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { SkillDefinition } from '@shared/types'
import clsx from '../lib/clsx'
import { bridge } from '../lib/bridge'
import { useAppStore } from '../store/appStore'
import styles from './SkillLauncher.module.css'

const skillIcons: Record<SkillDefinition['id'], LucideIcon> = {
  'find-answer': Search,
  'summarize-document': FileText,
  'meeting-minutes': UsersRound,
  'study-notes': NotebookPen
}

const cardDescriptions: Record<SkillDefinition['id'], React.ReactNode> = {
  'find-answer': <>基于你的知识库<br />精准查找信息</>,
  'summarize-document': <>快速提炼要点<br />生成摘要</>,
  'meeting-minutes': <>提取关键信息<br />生成结构化纪要</>,
  'study-notes': <>针对主题生成<br />系统化笔记</>
}

interface SkillLauncherProps {
  variant?: 'pills' | 'cards'
  className?: string
}

export function SkillLauncher({ variant = 'cards', className }: SkillLauncherProps): React.JSX.Element {
  const skills = useAppStore((state) => state.skills)
  const selectSkill = useAppStore((state) => state.selectSkill)
  const navigate = useAppStore((state) => state.navigate)
  const availableSkills = bridge.isWeb ? skills.filter((skill) => skill.id !== 'find-answer') : skills

  if (variant === 'pills') {
    return (
      <div className={clsx(styles.pills, className)} aria-label="快捷任务">
        {availableSkills.map((skill) => {
          const Icon = skillIcons[skill.id]
          return (
            <button type="button" key={skill.id} onClick={() => void selectSkill(skill.id)}>
              <Icon aria-hidden="true" />
              <span>{skill.name}</span>
            </button>
          )
        })}
        <button type="button" onClick={() => navigate('skills')}>
          <MoreHorizontal aria-hidden="true" />
          <span>更多</span>
        </button>
      </div>
    )
  }

  return (
    <div className={clsx(styles.cards, className)} aria-label="快捷任务">
      {availableSkills.map((skill) => {
        const Icon = skillIcons[skill.id]
        return (
          <button type="button" className={styles.card} key={skill.id} onClick={() => void selectSkill(skill.id)}>
            <span className={styles.icon}><Icon aria-hidden="true" /></span>
            <strong>{skill.name}</strong>
            <small>{cardDescriptions[skill.id]}</small>
            <ArrowRight className={styles.arrow} aria-hidden="true" />
          </button>
        )
      })}
      <button type="button" className={styles.card} onClick={() => navigate('skills')}>
        <span className={styles.icon}><MoreHorizontal aria-hidden="true" /></span>
        <strong>更多任务</strong>
        <small>探索更多<br />智能能力</small>
        <ArrowRight className={styles.arrow} aria-hidden="true" />
      </button>
    </div>
  )
}
