import { ShieldCheck } from 'lucide-react'
import clsx from '../lib/clsx'
import { bridge } from '../lib/bridge'
import styles from './PrivacyNote.module.css'

export function PrivacyNote({ shield = false, prominent = false }: { shield?: boolean; prominent?: boolean }): React.JSX.Element {
  return (
    <p className={clsx(styles.note, prominent && styles.prominent)}>
      {shield && <ShieldCheck aria-hidden="true" />}
      <span>{bridge.isWeb ? 'API Key 仅当前页面保留' : '资料索引保存在本机'}</span>
      <i aria-hidden="true">·</i>
      <span>{bridge.isWeb ? '请求直达模型服务' : '工具执行前需要确认'}</span>
    </p>
  )
}
