import { beforeAll, describe, expect, it, vi } from 'vitest'

type LifecycleHandler = (event?: { preventDefault(): void }) => void

const lifecycle = vi.hoisted(() => ({
  handlers: new Map<string, LifecycleHandler>(),
  initialize: vi.fn(async () => undefined),
  dispose: vi.fn<() => Promise<void>>(async () => undefined),
  quit: vi.fn(),
  registerIpc: vi.fn(),
  createMainWindow: vi.fn()
}))

vi.mock('electron', () => ({
  app: {
    whenReady: vi.fn(() => Promise.resolve()),
    getPath: vi.fn(() => '/tmp/kivo-user-data'),
    on: vi.fn((event: string, handler: LifecycleHandler) => {
      lifecycle.handlers.set(event, handler)
    }),
    quit: lifecycle.quit
  },
  BrowserWindow: {
    getAllWindows: vi.fn(() => [])
  }
}))

vi.mock('../src/main/runtime', () => ({
  MainRuntime: class {
    initialize = lifecycle.initialize
    dispose = lifecycle.dispose
  }
}))

vi.mock('../src/main/ipc', () => ({ registerIpc: lifecycle.registerIpc }))
vi.mock('../src/main/window', () => ({ createMainWindow: lifecycle.createMainWindow }))

describe('main process lifecycle', () => {
  beforeAll(async () => {
    await import('../src/main/index')
    await vi.waitFor(() => expect(lifecycle.initialize).toHaveBeenCalledOnce())
  })

  it('quits after the final window closes and blocks repeated quit attempts until disposal finishes', async () => {
    lifecycle.quit.mockClear()
    lifecycle.dispose.mockClear()
    let finishDisposal: (() => void) | undefined
    lifecycle.dispose.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishDisposal = resolve
    }))
    const windowAllClosed = lifecycle.handlers.get('window-all-closed')
    const beforeQuit = lifecycle.handlers.get('before-quit')
    expect(windowAllClosed).toBeTypeOf('function')
    expect(beforeQuit).toBeTypeOf('function')

    windowAllClosed?.()
    expect(lifecycle.quit).toHaveBeenCalledOnce()

    const event = { preventDefault: vi.fn() }
    beforeQuit?.(event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(lifecycle.dispose).toHaveBeenCalledOnce()

    const repeatedEvent = { preventDefault: vi.fn() }
    beforeQuit?.(repeatedEvent)
    expect(repeatedEvent.preventDefault).toHaveBeenCalledOnce()
    expect(lifecycle.dispose).toHaveBeenCalledOnce()
    expect(lifecycle.quit).toHaveBeenCalledOnce()

    finishDisposal?.()
    await vi.waitFor(() => expect(lifecycle.quit).toHaveBeenCalledTimes(2))

    const finalEvent = { preventDefault: vi.fn() }
    beforeQuit?.(finalEvent)
    expect(finalEvent.preventDefault).not.toHaveBeenCalled()
    expect(lifecycle.dispose).toHaveBeenCalledOnce()
  })
})
