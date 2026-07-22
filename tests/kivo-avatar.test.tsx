// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  KivoAvatar,
  type KivoAvatarState
} from '../src/renderer/src/components/brand/KivoAvatar'

type ObserverCallback = ConstructorParameters<typeof IntersectionObserver>[0]

const originalIntersectionObserver = globalThis.IntersectionObserver
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia')
const originalVisibilityState = Object.getOwnPropertyDescriptor(document, 'visibilityState')

function mockMatchMedia(reducedMotion: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' && reducedMotion,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  })
}

function mockVisibilityState(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state
  })
}

function installIntersectionObserver(): {
  callbacks: ObserverCallback[]
  disconnect: ReturnType<typeof vi.fn>
  observe: ReturnType<typeof vi.fn>
} {
  const callbacks: ObserverCallback[] = []
  const disconnect = vi.fn()
  const observe = vi.fn()

  class MockIntersectionObserver implements IntersectionObserver {
    readonly root = null
    readonly rootMargin = '0px'
    readonly thresholds = [0.01]

    constructor(callback: ObserverCallback) {
      callbacks.push(callback)
    }

    disconnect = disconnect
    observe = observe
    takeRecords = (): IntersectionObserverEntry[] => []
    unobserve = vi.fn()
  }

  globalThis.IntersectionObserver = MockIntersectionObserver
  return { callbacks, disconnect, observe }
}

function setObservedVisibility(callback: ObserverCallback, visible: boolean): void {
  act(() => {
    callback(
      [
        {
          isIntersecting: visible,
          intersectionRatio: visible ? 1 : 0
        } as IntersectionObserverEntry
      ],
      {} as IntersectionObserver
    )
  })
}

describe('KivoAvatar', () => {
  beforeEach(() => {
    mockMatchMedia(false)
    mockVisibilityState('visible')
    delete (globalThis as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()

    if (originalIntersectionObserver) {
      globalThis.IntersectionObserver = originalIntersectionObserver
    } else {
      delete (globalThis as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver
    }

    if (originalMatchMedia) {
      Object.defineProperty(window, 'matchMedia', originalMatchMedia)
    } else {
      delete (window as { matchMedia?: typeof window.matchMedia }).matchMedia
    }

    if (originalVisibilityState) {
      Object.defineProperty(document, 'visibilityState', originalVisibilityState)
    } else {
      delete (document as { visibilityState?: DocumentVisibilityState }).visibilityState
    }
  })

  it('renders the original Kivo geometry as accessible, independently addressable SVG layers', () => {
    const { container } = render(<KivoAvatar />)

    expect(screen.getByRole('img', { name: 'Kivo AI 助手' }).getAttribute('viewBox')).toBe('0 0 128 100')
    expect(container.querySelector('[data-layer="avatar-shell"]')).not.toBeNull()
    expect(container.querySelector('[data-layer="antenna-dot"]')).not.toBeNull()
    expect(container.querySelector('[data-layer="left-eye"]')).not.toBeNull()
    expect(container.querySelector('[data-layer="right-eye"]')).not.toBeNull()
    expect(container.querySelector('[data-layer="input-mark"]')).not.toBeNull()
    expect(container.querySelector('[data-layer="output-base-path"]')).not.toBeNull()
    expect(container.querySelector('[data-layer="output-blue-path"]')).not.toBeNull()
    expect(container.querySelector('[data-layer="scan-line"]')).not.toBeNull()
    expect(container.querySelector('[data-layer="thinking-dots"]')?.children).toHaveLength(3)
    expect(container.querySelector('[data-layer="generating-dots"]')?.children).toHaveLength(3)
    expect(container.querySelector('[data-layer="tool-progress"]')).not.toBeNull()
  })

  it.each<KivoAvatarState>([
    'idle',
    'reading',
    'thinking',
    'generating',
    'tool',
    'success',
    'error'
  ])('activates only the %s state animation', (state) => {
    const { container } = render(<KivoAvatar state={state} />)
    const avatar = container.querySelector('[data-kivo-avatar]')

    expect(avatar?.getAttribute('data-state')).toBe(state)
    expect(avatar?.getAttribute('data-animation')).toBe(state)
  })

  it('supports custom sizing, labels, classes and decorative rendering', () => {
    const { container, rerender } = render(
      <KivoAvatar size={64} className="host-avatar" ariaLabel="正在调用工具" />
    )
    const root = container.querySelector('[data-kivo-avatar]')

    expect((root as HTMLElement | null)?.style.width).toBe('64px')
    expect((root as HTMLElement | null)?.style.height).toBe('64px')
    expect(root?.classList.contains('host-avatar')).toBe(true)
    expect(screen.getByRole('img', { name: '正在调用工具' })).not.toBeNull()

    rerender(<KivoAvatar decorative />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('does not create observers or timers when animation is disabled', () => {
    vi.useFakeTimers()
    const observer = installIntersectionObserver()
    const timeoutSpy = vi.spyOn(window, 'setTimeout')
    const { container } = render(<KivoAvatar animated={false} />)

    expect(observer.callbacks).toHaveLength(0)
    expect(timeoutSpy).not.toHaveBeenCalled()
    expect(container.querySelector('[data-kivo-avatar]')?.getAttribute('data-animation')).toBe('static')
  })

  it('uses the compact static mode below 28px without observers or timers', () => {
    vi.useFakeTimers()
    const observer = installIntersectionObserver()
    const timeoutSpy = vi.spyOn(window, 'setTimeout')
    const { container } = render(<KivoAvatar size={24} state="tool" />)
    const avatar = container.querySelector('[data-kivo-avatar]')

    expect(observer.callbacks).toHaveLength(0)
    expect(timeoutSpy).not.toHaveBeenCalled()
    expect(avatar?.getAttribute('data-compact')).toBe('true')
    expect(avatar?.getAttribute('data-animation')).toBe('static')
  })

  it('honors reduced-motion without creating an observer or blink timer', () => {
    vi.useFakeTimers()
    mockMatchMedia(true)
    const observer = installIntersectionObserver()
    const timeoutSpy = vi.spyOn(window, 'setTimeout')
    const { container } = render(<KivoAvatar />)

    expect(observer.callbacks).toHaveLength(0)
    expect(timeoutSpy).not.toHaveBeenCalled()
    expect(container.querySelector('[data-kivo-avatar]')?.getAttribute('data-animation')).toBe('static')
  })

  it('starts a low-frequency idle blink only while intersecting', () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const observer = installIntersectionObserver()
    const { container, unmount } = render(<KivoAvatar />)
    const avatar = container.querySelector('[data-kivo-avatar]')

    expect(observer.observe).toHaveBeenCalledTimes(1)
    expect(avatar?.getAttribute('data-animation')).toBe('static')

    setObservedVisibility(observer.callbacks[0]!, true)
    expect(avatar?.getAttribute('data-animation')).toBe('idle')
    expect(vi.getTimerCount()).toBe(1)

    act(() => vi.advanceTimersByTime(5_000))
    expect(avatar?.getAttribute('data-blinking')).toBe('true')

    act(() => vi.advanceTimersByTime(180))
    expect(avatar?.hasAttribute('data-blinking')).toBe(false)
    expect(vi.getTimerCount()).toBe(1)

    setObservedVisibility(observer.callbacks[0]!, false)
    expect(avatar?.getAttribute('data-animation')).toBe('static')
    expect(vi.getTimerCount()).toBe(0)

    unmount()
    expect(observer.disconnect).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('pauses in the background, resumes when visible and clears idle timers on state change', () => {
    vi.useFakeTimers()
    const { container, rerender } = render(<KivoAvatar />)
    const avatar = container.querySelector('[data-kivo-avatar]')

    expect(avatar?.getAttribute('data-animation')).toBe('idle')
    expect(vi.getTimerCount()).toBe(1)

    mockVisibilityState('hidden')
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(avatar?.getAttribute('data-animation')).toBe('static')
    expect(vi.getTimerCount()).toBe(0)

    mockVisibilityState('visible')
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(avatar?.getAttribute('data-animation')).toBe('idle')
    expect(vi.getTimerCount()).toBe(1)

    rerender(<KivoAvatar state="thinking" />)
    expect(avatar?.getAttribute('data-animation')).toBe('thinking')
    expect(vi.getTimerCount()).toBe(0)
  })
})
