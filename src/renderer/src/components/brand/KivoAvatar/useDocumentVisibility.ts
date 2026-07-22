import { useCallback, useSyncExternalStore } from 'react'

function readDocumentVisibility(enabled: boolean): boolean {
  return !enabled || typeof document === 'undefined' || document.visibilityState === 'visible'
}

export function useDocumentVisibility(enabled: boolean): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!enabled || typeof document === 'undefined') return () => undefined

      document.addEventListener('visibilitychange', onStoreChange)
      return () => document.removeEventListener('visibilitychange', onStoreChange)
    },
    [enabled]
  )

  const getSnapshot = useCallback(() => readDocumentVisibility(enabled), [enabled])
  const getServerSnapshot = useCallback(() => true, [])

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
