// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BrandLogo } from '../src/renderer/src/components/BrandLogo'

describe('BrandLogo asset resolution', () => {
  afterEach(cleanup)

  it('uses a page-relative URL in both web and packaged renderers', () => {
    const { container } = render(<BrandLogo />)

    expect(screen.getByRole('img', { name: 'Kivo' })).toBeTruthy()
    expect(container.querySelector('[data-kivo-avatar]')).toBeTruthy()
    const source = container.querySelector('img')?.getAttribute('src')
    expect(source).toBe('./brand/kivo-logo.png')
    expect(new URL(source!, 'http://localhost:4173/').href).toBe(
      'http://localhost:4173/brand/kivo-logo.png'
    )
    expect(new URL(source!, 'file:///Applications/Kivo.app/Contents/Resources/app.asar/out/renderer/index.html').href).toBe(
      'file:///Applications/Kivo.app/Contents/Resources/app.asar/out/renderer/brand/kivo-logo.png'
    )
  })
})
