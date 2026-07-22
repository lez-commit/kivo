import { useEffect, useState, type RefObject } from 'react'

export function useElementVisibility(
  elementRef: RefObject<Element | null>,
  enabled: boolean
): boolean {
  const observerSupported = enabled && typeof IntersectionObserver !== 'undefined'
  const [isVisible, setIsVisible] = useState(!observerSupported)

  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === 'undefined') return

    const element = elementRef.current
    if (!element) return

    setIsVisible(false)
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(Boolean(entry?.isIntersecting && entry.intersectionRatio > 0))
      },
      { threshold: 0.01 }
    )

    observer.observe(element)
    return () => observer.disconnect()
  }, [elementRef, enabled])

  if (!observerSupported) return true
  return isVisible
}
