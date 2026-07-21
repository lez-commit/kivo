import { ShieldCheck } from 'lucide-react'
import clsx from '../lib/clsx'
import styles from './PrivacyNote.module.css'

export function PrivacyNote({ shield = false, prominent = false }: { shield?: boolean; prominent?: boolean }): React.JSX.Element {
  return (
    <p className={clsx(styles.note, prominent && styles.prominent)}>
      {shield && <ShieldCheck aria-hidden="true" />}
      <span>资料索引保存在本机</span>
      <i aria-hidden="true">·</i>
      <span>工具执行前需要确认</span>
    </p>
  )
}
