// @vitest-environment jsdom

import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToolsPage } from '../src/renderer/src/pages/ToolsPage'
import { useAppStore } from '../src/renderer/src/store/appStore'

describe('ToolsPage lazy MCP connection', () => {
  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true)
    useAppStore.setState({
      loading: false,
      tools: {
        connected: false,
        serverName: 'Kivo 本地工具',
        serverVersion: '1.0.0',
        tools: []
      }
    })
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
  })

  it('connects idempotently after the tools page is opened', async () => {
    const connectTools = vi.fn(async () => undefined)
    const reconnectTools = vi.fn(async () => undefined)
    useAppStore.setState({ connectTools, reconnectTools })

    render(<ToolsPage />)

    await waitFor(() => expect(connectTools).toHaveBeenCalledOnce())
    expect(reconnectTools).not.toHaveBeenCalled()
  })
})
