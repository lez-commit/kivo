// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const openExternal = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('../src/renderer/src/lib/bridge', () => ({
  bridge: {
    app: { openExternal }
  }
}))

import { MarkdownMessage } from '../src/renderer/src/components/MarkdownMessage'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('MarkdownMessage security', () => {
  it('does not mount raw HTML or executable elements', () => {
    const { container } = render(
      <MarkdownMessage content={'Before\n\n<script data-attack="script">alert("xss")</script>\n\n<iframe data-attack="frame" src="https://attacker.example"></iframe>\n\nAfter'} />
    )

    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('[data-attack]')).toBeNull()
  })

  it.each([
    ['JavaScript', 'javascript:alert(1)'],
    ['Data', 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='],
    ['File', 'file:///etc/passwd'],
    ['Mail', 'mailto:attacker@example.com']
  ])('makes the %s protocol inert', (label, url) => {
    render(<MarkdownMessage content={`[${label}](${url})`} />)

    const link = screen.getByText(label).closest('a')
    expect(link).not.toBeNull()
    if (!link) throw new Error(`Expected ${label} to render as an inert anchor`)
    expect(link.getAttribute('href')).toBe('')
    fireEvent.click(link)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('keeps HTTP(S) and fragment links while suppressing remote images', () => {
    const { container } = render(
      <MarkdownMessage
        content={'[Public](https://example.com/docs) [Section](#details)\n\n![Tracking pixel](https://attacker.example/pixel.png)'}
      />
    )

    expect(screen.getByRole('link', { name: 'Public' }).getAttribute('href')).toBe('https://example.com/docs')
    expect(screen.getByRole('link', { name: 'Section' }).getAttribute('href')).toBe('#details')
    expect(container.querySelector('img')).toBeNull()
    expect(container.innerHTML).not.toContain('attacker.example')
  })
})
