// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettingsPage } from '../src/renderer/src/pages/SettingsPage'
import { useAppStore } from '../src/renderer/src/store/appStore'

describe('SettingsPage web preview safety', () => {
  beforeEach(() => {
    useAppStore.setState({
      loading: false,
      settings: {
        chat: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasApiKey: true },
        embedding: { baseUrl: '', model: '', hasApiKey: false },
        temperature: 0.4,
        theme: 'light'
      }
    })
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
  })

  it('keeps real credentials out of the browser-only preview', () => {
    render(<SettingsPage />)

    expect(screen.getByText('当前是网页演示环境')).toBeTruthy()
    expect(screen.queryByText('已安全保存')).toBeNull()

    const secretInputs = screen.getAllByPlaceholderText('请在 Kivo App 中配置')
    expect(secretInputs).toHaveLength(2)
    secretInputs.forEach((input) => expect((input as HTMLInputElement).disabled).toBe(true))

    const testButtons = screen.getAllByRole('button', { name: '请在 App 内测试' })
    expect(testButtons).toHaveLength(2)
    testButtons.forEach((button) => expect((button as HTMLButtonElement).disabled).toBe(true))
  })
})
