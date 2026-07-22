import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '../src/shared/channels'

const electron = vi.hoisted(() => {
  const windowInstance = {
    loadFile: vi.fn(),
    loadURL: vi.fn(),
    once: vi.fn(),
    show: vi.fn(),
    webContents: {
      getURL: vi.fn(() => 'file:///renderer/index.html'),
      on: vi.fn(),
      setWindowOpenHandler: vi.fn()
    }
  }

  return {
    browserWindowOptions: [] as unknown[],
    exposeInMainWorld: vi.fn(),
    invoke: vi.fn(async () => undefined),
    on: vi.fn(),
    openExternal: vi.fn(),
    removeListener: vi.fn(),
    windowInstance
  }
})

vi.mock('electron', () => ({
  BrowserWindow: class BrowserWindow {
    loadFile = electron.windowInstance.loadFile
    loadURL = electron.windowInstance.loadURL
    once = electron.windowInstance.once
    show = electron.windowInstance.show
    webContents = electron.windowInstance.webContents

    constructor(options: unknown) {
      electron.browserWindowOptions.push(options)
    }
  },
  contextBridge: {
    exposeInMainWorld: electron.exposeInMainWorld
  },
  ipcRenderer: {
    invoke: electron.invoke,
    on: electron.on,
    removeListener: electron.removeListener
  },
  shell: {
    openExternal: electron.openExternal
  }
}))

import { createMainWindow } from '../src/main/window'

describe('Electron renderer isolation', () => {
  beforeEach(() => {
    electron.browserWindowOptions.length = 0
    vi.clearAllMocks()
    vi.stubEnv('ELECTRON_RENDERER_URL', '')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('creates the window with renderer isolation and Chromium sandboxing enabled', () => {
    createMainWindow()

    expect(electron.browserWindowOptions).toHaveLength(1)
    expect(electron.browserWindowOptions[0]).toMatchObject({
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false
      }
    })

    const options = electron.browserWindowOptions[0] as {
      webPreferences: { preload: string }
    }
    expect(options.webPreferences.preload).toMatch(/[/\\]preload[/\\]index\.cjs$/)
  })

  it('exposes exactly one named API instead of the raw ipcRenderer', async () => {
    await import('../src/preload/index')

    expect(electron.exposeInMainWorld).toHaveBeenCalledTimes(1)
    const [globalName, exposedApi] = electron.exposeInMainWorld.mock.calls[0] as [string, Record<string, unknown>]

    expect(globalName).toBe('deskMind')
    const allowedApi = {
      app: ['bootstrap', 'chooseDirectory', 'openExternal'],
      artifacts: ['create', 'export', 'remove', 'update'],
      chat: ['onEvent', 'regenerate', 'send', 'stop'],
      knowledge: ['create', 'importFiles', 'importUrl', 'onProgress', 'remove', 'rename'],
      sessions: ['create', 'remove', 'rename', 'setContext'],
      settings: ['get', 'save', 'saveApiKey', 'testConnection'],
      tools: ['confirm', 'connect', 'getState', 'reconnect', 'setEnabled']
    }
    expect(Object.keys(exposedApi).sort()).toEqual(Object.keys(allowedApi).sort())
    for (const [namespace, methods] of Object.entries(allowedApi)) {
      expect(Object.keys(exposedApi[namespace] as object).sort()).toEqual(methods.sort())
    }
    expect(exposedApi).not.toHaveProperty('ipcRenderer')

    const appApi = exposedApi.app as { bootstrap: () => Promise<unknown> }
    await appApi.bootstrap()
    expect(electron.invoke).toHaveBeenCalledWith(IPC.APP_BOOTSTRAP)
  })
})
