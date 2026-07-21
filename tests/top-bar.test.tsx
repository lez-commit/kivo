// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TopBar } from '../src/renderer/src/components/TopBar'
import { useAppStore } from '../src/renderer/src/store/appStore'

describe('TopBar help dialog', () => {
  beforeEach(() => {
    useAppStore.setState({
      loading: false,
      sidebarCollapsed: false
    })
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
    vi.restoreAllMocks()
  })

  it('portals above page tooltips and restores trigger focus after Escape', async () => {
    render(<TopBar />)
    const trigger = screen.getByRole('button', { name: '帮助' })

    fireEvent.click(trigger)

    const dialog = screen.getByRole('dialog', { name: 'Kivo 帮助' })
    const closeButton = screen.getByRole('button', { name: '关闭帮助' })
    expect(dialog.parentElement).toBe(document.body)
    await waitFor(() => expect(document.activeElement).toBe(closeButton))

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: 'Kivo 帮助' })).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })
})
