import type { LucideIcon } from 'lucide-react'
import clsx from '../lib/clsx'
import styles from './IconButton.module.css'

interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: LucideIcon
  label: string
  size?: 'small' | 'medium' | 'large'
  tone?: 'default' | 'primary' | 'danger' | 'ghost'
  indicator?: 'online' | 'offline'
}

export function IconButton({
  icon: Icon,
  label,
  size = 'medium',
  tone = 'default',
  indicator,
  className,
  ...props
}: IconButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      {...props}
      className={clsx(styles.button, styles[size], styles[tone], className)}
      aria-label={label}
      title={label}
      data-tooltip={label}
    >
      <Icon aria-hidden="true" />
      {indicator && <span className={clsx(styles.indicator, styles[indicator])} aria-hidden="true" />}
    </button>
  )
}
