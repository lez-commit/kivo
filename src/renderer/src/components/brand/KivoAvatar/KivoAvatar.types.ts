export type KivoAvatarState =
  | 'idle'
  | 'reading'
  | 'thinking'
  | 'generating'
  | 'tool'
  | 'success'
  | 'error'

export interface KivoAvatarProps {
  state?: KivoAvatarState
  size?: number
  animated?: boolean
  className?: string
  ariaLabel?: string
  decorative?: boolean
}
