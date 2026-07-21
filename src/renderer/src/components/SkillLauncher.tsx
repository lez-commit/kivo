import { ArrowRight, FileText, MoreHorizontal, NotebookPen, Search, UsersRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { SkillDefinition } from '@shared/types'
import clsx from '../lib/clsx'
import { useAppStore } from '../store/appStore'
import styles from './SkillLauncher.module.css'

const skillIcons: Record<SkillDefinition['id'], LucideIcon> = {
  'find-answer': Search,
  'summarize-document': FileText,
  'meeting-minutes': UsersRound,
  'study-notes': NotebookPen
}

interface SkillLauncherProps {
  variant?: 'pills' | 'cards'
  className?: string
}

export function SkillLauncher({ variant = 'cards', className }: SkillLauncherProps): React.JSX.Element {
  const skills = useAppStore((state) => state.skills)
  const selectSkill = useAppStore((state) => state.selectSkill)
  const navigate = useAppStore((state) => state.navigate)

  if (variant === 'pills') {
    return (
      <div className={clsx(styles.pills, className)} aria-label="快捷任务">
        {skills.map((skill) => {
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
      {skills.map((skill) => {
        const Icon = skillIcons[skill.id]
        return (
          <button type="button" className={styles.card} key={skill.id} onClick={() => void selectSkill(skill.id)}>
            <span className={styles.icon}><Icon aria-hidden="true" /></span>
            <strong>{skill.name}</strong>
            <small>{skill.description}</small>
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
