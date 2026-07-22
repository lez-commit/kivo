import { memo, useEffect, useId, useRef } from 'react'
import clsx from '../../../lib/clsx'
import styles from './KivoAvatar.module.css'
import type { KivoAvatarProps, KivoAvatarState } from './KivoAvatar.types'
import { useDocumentVisibility } from './useDocumentVisibility'
import { useElementVisibility } from './useElementVisibility'
import { useReducedMotion } from './useReducedMotion'

const COMPACT_SIZE = 28
const MINIMUM_SIZE = 1
const BLINK_MINIMUM_DELAY = 5_000
const BLINK_DELAY_RANGE = 3_000
const BLINK_DURATION = 180

const stateClasses: Record<KivoAvatarState, string> = {
  idle: styles.stateIdle!,
  reading: styles.stateReading!,
  thinking: styles.stateThinking!,
  generating: styles.stateGenerating!,
  tool: styles.stateTool!,
  success: styles.stateSuccess!,
  error: styles.stateError!
}

function KivoAvatarComponent({
  state = 'idle',
  size = 40,
  animated = true,
  className,
  ariaLabel = 'Kivo AI 助手',
  decorative = false
}: KivoAvatarProps): React.JSX.Element {
  const resolvedSize = Number.isFinite(size) ? Math.max(MINIMUM_SIZE, size) : 40
  const compact = resolvedSize < COMPACT_SIZE
  const motionRequested = animated && !compact
  const prefersReducedMotion = useReducedMotion(motionRequested)
  const visibilityTrackingEnabled = motionRequested && !prefersReducedMotion
  const rootRef = useRef<HTMLSpanElement>(null)
  const elementVisible = useElementVisibility(rootRef, visibilityTrackingEnabled)
  const documentVisible = useDocumentVisibility(visibilityTrackingEnabled)
  const motionEnabled = visibilityTrackingEnabled && elementVisible && documentVisible
  const clipId = `kivo-face-${useId().replace(/:/g, '')}`

  useEffect(() => {
    const element = rootRef.current
    if (!element || !motionEnabled || state !== 'idle') return

    let blinkTimer: number | undefined
    let blinkEndTimer: number | undefined

    const scheduleBlink = (): void => {
      const delay = BLINK_MINIMUM_DELAY + Math.random() * BLINK_DELAY_RANGE
      blinkTimer = window.setTimeout(() => {
        element.classList.add(styles.blinking!)
        element.dataset.blinking = 'true'
        blinkEndTimer = window.setTimeout(() => {
          element.classList.remove(styles.blinking!)
          delete element.dataset.blinking
          scheduleBlink()
        }, BLINK_DURATION)
      }, delay)
    }

    scheduleBlink()
    return () => {
      if (blinkTimer !== undefined) window.clearTimeout(blinkTimer)
      if (blinkEndTimer !== undefined) window.clearTimeout(blinkEndTimer)
      element.classList.remove(styles.blinking!)
      delete element.dataset.blinking
    }
  }, [motionEnabled, state])

  const accessibilityProps = decorative
    ? ({ 'aria-hidden': true } as const)
    : ({ role: 'img', 'aria-label': ariaLabel } as const)

  return (
    <span
      ref={rootRef}
      className={clsx(
        styles.root,
        stateClasses[state],
        motionEnabled && styles.motion,
        compact && styles.compact,
        className
      )}
      style={{ width: resolvedSize, height: resolvedSize }}
      data-kivo-avatar=""
      data-state={state}
      data-animation={motionEnabled ? state : 'static'}
      data-animated={motionEnabled ? 'true' : 'false'}
      data-compact={compact ? 'true' : 'false'}
    >
      <svg
        className={styles.avatarSvg}
        viewBox="0 0 128 100"
        preserveAspectRatio="xMidYMid meet"
        focusable="false"
        {...accessibilityProps}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x="17.8" y="30.3" width="92.4" height="61.7" rx="20" />
          </clipPath>
        </defs>

        <g className={styles.antenna} data-layer="antenna">
          <rect x="61.45" y="10.8" width="5.1" height="14.2" rx="2.55" />
          <circle className={styles.antennaDot} data-layer="antenna-dot" cx="64" cy="7.4" r="6.8" />
        </g>

        <path
          className={styles.ear}
          data-layer="left-ear"
          d="M8.7 45.8H7.2A7.2 7.2 0 0 0 0 53v16.1a7.2 7.2 0 0 0 7.2 7.2h1.5V45.8Z"
        />
        <path
          className={styles.ear}
          data-layer="right-ear"
          d="M119.3 45.8h1.5A7.2 7.2 0 0 1 128 53v16.1a7.2 7.2 0 0 1-7.2 7.2h-1.5V45.8Z"
        />

        <g className={styles.shell} data-layer="avatar-shell">
          <rect x="10.2" y="22.8" width="107.6" height="76.4" rx="28" />
        </g>

        <rect
          className={styles.face}
          data-layer="face"
          x="17.8"
          y="30.3"
          width="92.4"
          height="61.7"
          rx="20"
        />

        <g clipPath={`url(#${clipId})`}>
          <rect
            className={styles.scanLine}
            data-layer="scan-line"
            x="18.5"
            y="31.5"
            width="14"
            height="59.3"
            rx="7"
          />
        </g>

        <g className={styles.thinkingDots} data-layer="thinking-dots">
          <circle className={styles.thinkingDot} cx="55" cy="43.5" r="2.4" />
          <circle className={styles.thinkingDot} cx="64" cy="43.5" r="2.4" />
          <circle className={styles.thinkingDot} cx="73" cy="43.5" r="2.4" />
        </g>

        <path
          className={styles.inputMark}
          data-layer="input-mark"
          d="M44.2 44.1 23.5 62.1l20.7 17.8"
          pathLength="100"
        />

        <g className={styles.eyes} data-layer="eyes">
          <rect
            className={clsx(styles.eye, styles.leftEye)}
            data-layer="left-eye"
            x="51.3"
            y="55.9"
            width="8.1"
            height="14.2"
            rx="4.05"
          />
          <rect
            className={clsx(styles.eye, styles.rightEye)}
            data-layer="right-eye"
            x="76.4"
            y="55.9"
            width="8.1"
            height="14.2"
            rx="4.05"
          />
        </g>

        <g className={styles.outputGroup} data-layer="output">
          <path
            className={styles.outputBase}
            data-layer="output-base-path"
            d="M73.5 80.1H88.4"
            pathLength="100"
          />
          <path
            className={styles.outputBlue}
            data-layer="output-blue-path"
            d="m88.4 80.1 9.3-9.2h10.5"
            pathLength="100"
          />
        </g>

        <g className={styles.generatingDots} data-layer="generating-dots">
          <circle className={styles.generatingDot} cx="91.5" cy="77" r="2.2" />
          <circle className={styles.generatingDot} cx="98" cy="71" r="2.2" />
          <circle className={styles.generatingDot} cx="107" cy="71" r="2.2" />
        </g>

        <rect
          className={styles.toolProgress}
          data-layer="tool-progress"
          x="11.2"
          y="23.8"
          width="105.6"
          height="74.4"
          rx="27"
          pathLength="100"
        />

        <path
          className={styles.successPath}
          data-layer="success-path"
          d="m75.5 75.8 7.3 7.1 15.5-17.4"
          pathLength="100"
        />
      </svg>
    </span>
  )
}

export const KivoAvatar = memo(KivoAvatarComponent)
KivoAvatar.displayName = 'KivoAvatar'
