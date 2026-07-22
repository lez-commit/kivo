// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettingsPage } from '../src/renderer/src/pages/SettingsPage'
import { useAppStore } from '../src/renderer/src/store/appStore'

describe('SettingsPage web BYOK safety', () => {
  beforeEach(() => {
    useAppStore.setState({
      loading: false,
      settings: {
        chat: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasApiKey: false },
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

  it('enables chat credentials without pretending browser storage is safeStorage', () => {
    render(<SettingsPage />)

    expect(screen.getByText('Web 版已支持真实聊天')).toBeTruthy()
    expect(screen.queryByText('已安全保存')).toBeNull()
    expect(screen.getByText('密钥只保留在当前页面内存，刷新或关闭页面后清除')).toBeTruthy()

    const chatKey = screen.getByPlaceholderText('输入 API Key') as HTMLInputElement
    expect(chatKey.disabled).toBe(false)

    const embeddingKey = screen.getByPlaceholderText('请在 Kivo App 中配置') as HTMLInputElement
    expect(embeddingKey.disabled).toBe(true)

    expect((screen.getByRole('button', { name: '测试连接' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '请在 App 内测试' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
