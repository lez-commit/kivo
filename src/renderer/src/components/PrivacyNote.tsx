import { ShieldCheck } from 'lucide-react'
import styles from './PrivacyNote.module.css'

export function PrivacyNote({ shield = false }: { shield?: boolean }): React.JSX.Element {
  return (
    <p className={styles.note}>
      {shield && <ShieldCheck aria-hidden="true" />}
      <span>资料索引保存在本机</span>
      <i aria-hidden="true">·</i>
      <span>工具执行前需要确认</span>
    </p>
  )
}
