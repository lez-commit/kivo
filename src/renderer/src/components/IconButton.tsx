import type { LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  onKeyDown,
  'aria-describedby': ariaDescribedBy,
  ...props
}: IconButtonProps): React.JSX.Element {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const tooltipId = useId()
  const [tooltip, setTooltip] = useState<{ left: number; top: number; above: boolean }>()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const tooltipVisible = (hovered || focused) && !dismissed

  const updateTooltip = useCallback((): void => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
      setTooltip(undefined)
      return
    }
    const above = rect.bottom + 44 > window.innerHeight
    setTooltip({
      left: Math.min(Math.max(rect.left + rect.width / 2, 84), window.innerWidth - 84),
      top: above ? rect.top - 8 : rect.bottom + 8,
      above
    })
  }, [])

  useEffect(() => {
    if (!tooltipVisible) {
      setTooltip(undefined)
      return
    }

    updateTooltip()
    const handleLayoutChange = (): void => updateTooltip()
    window.addEventListener('resize', handleLayoutChange)
    window.addEventListener('scroll', handleLayoutChange, true)
    return () => {
      window.removeEventListener('resize', handleLayoutChange)
      window.removeEventListener('scroll', handleLayoutChange, true)
    }
  }, [tooltipVisible, updateTooltip])

  const describedBy = [ariaDescribedBy, tooltipVisible && tooltip ? tooltipId : undefined]
    .filter(Boolean)
    .join(' ') || undefined

  return (
    <>
      <button
        type="button"
        {...props}
        ref={buttonRef}
        className={clsx(styles.button, styles[size], styles[tone], className)}
        aria-label={label}
        aria-describedby={describedBy}
        onMouseEnter={(event) => {
          onMouseEnter?.(event)
          setHovered(true)
          setDismissed(false)
          updateTooltip()
        }}
        onMouseLeave={(event) => {
          onMouseLeave?.(event)
          setHovered(false)
        }}
        onFocus={(event) => {
          onFocus?.(event)
          setFocused(true)
          setDismissed(false)
          updateTooltip()
        }}
        onBlur={(event) => {
          onBlur?.(event)
          setFocused(false)
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.key === 'Escape') setDismissed(true)
        }}
      >
        <Icon aria-hidden="true" />
        {indicator && <span className={clsx(styles.indicator, styles[indicator])} aria-hidden="true" />}
      </button>
      {tooltipVisible && tooltip && createPortal(
        <span
          id={tooltipId}
          role="tooltip"
          className={clsx(styles.tooltip, tooltip.above && styles.tooltipAbove)}
          style={{ left: tooltip.left, top: tooltip.top }}
        >
          {label}
        </span>,
        document.body
      )}
    </>
  )
}
