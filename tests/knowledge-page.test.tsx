// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { KnowledgeBase } from '../src/shared/types'
import { KnowledgePage } from '../src/renderer/src/pages/KnowledgePage'
import { useAppStore } from '../src/renderer/src/store/appStore'

const knowledgeBase: KnowledgeBase = {
  id: '10000000-1000-4000-8000-100000000001',
  name: '导入测试库',
  createdAt: 1,
  updatedAt: 1,
  chunkCount: 0,
  sources: [
    {
      id: 'source-error',
      knowledgeBaseId: '10000000-1000-4000-8000-100000000001',
      type: 'file',
      name: '损坏资料.txt',
      bytes: 0,
      chunkCount: 0,
      status: 'error',
      error: '文件超过限制',
      importedAt: 1
    }
  ]
}

describe('KnowledgePage import progress', () => {
  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true)
    useAppStore.setState({ loading: false, knowledgeBases: [knowledgeBase], importStates: {} })
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
  })

  it('exposes stage, percentage, detail, and failures accessibly', async () => {
    act(() => {
      useAppStore.getState().handleImportProgress({
        knowledgeBaseId: knowledgeBase.id,
        sourceId: 'source-active',
        progress: 61,
        stage: 'embedding',
        message: '正在生成向量'
      })
      useAppStore.getState().handleImportProgress({
        knowledgeBaseId: knowledgeBase.id,
        sourceId: 'source-error',
        progress: 100,
        stage: 'error',
        message: '文件超过限制'
      })
    })

    render(<KnowledgePage />)

    expect(await screen.findByRole('heading', { name: '导入进度' })).toBeTruthy()
    const activeProgress = screen.getByRole('progressbar', { name: '正在导入资料导入进度' })
    expect(activeProgress.getAttribute('value')).toBe('61')
    expect(activeProgress.getAttribute('aria-valuetext')).toBe('向量化中，61%')
    expect(screen.getByText('正在生成向量')).toBeTruthy()

    const failure = screen.getByRole('alert')
    expect(failure.textContent).toContain('损坏资料.txt')
    expect(failure.textContent).toContain('导入失败 · 100%')
    expect(failure.textContent).toContain('文件超过限制')
  })
})
