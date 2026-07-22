import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/channels'
import type { DeskMindAPI } from './api'
import type { ChatStreamEvent, ImportProgressEvent } from '../shared/types'

const api: DeskMindAPI = {
  app: {
    bootstrap: () => ipcRenderer.invoke(IPC.APP_BOOTSTRAP),
    chooseDirectory: () => ipcRenderer.invoke(IPC.APP_CHOOSE_DIRECTORY),
    openExternal: (url) => ipcRenderer.invoke(IPC.EXTERNAL_OPEN, { url })
  },
  sessions: {
    create: (title = '新对话') => ipcRenderer.invoke(IPC.SESSION_CREATE, { title }),
    rename: (id, title) => ipcRenderer.invoke(IPC.SESSION_RENAME, { id, title }),
    setContext: (id, patch) => ipcRenderer.invoke(IPC.SESSION_SET_CONTEXT, { id, ...patch }),
    remove: (id) => ipcRenderer.invoke(IPC.SESSION_DELETE, { id })
  },
  chat: {
    send: (request) => ipcRenderer.invoke(IPC.CHAT_SEND, request),
    stop: (requestId, sessionId) => ipcRenderer.invoke(IPC.CHAT_STOP, { requestId, sessionId }),
    regenerate: (sessionId, messageId, requestId) =>
      ipcRenderer.invoke(IPC.CHAT_REGENERATE, { sessionId, messageId, requestId }),
    onEvent: (callback) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: ChatStreamEvent): void => callback(payload)
      ipcRenderer.on(IPC.CHAT_EVENT, handler)
      return () => ipcRenderer.removeListener(IPC.CHAT_EVENT, handler)
    }
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
    save: (settings) => ipcRenderer.invoke(IPC.SETTINGS_SAVE, settings),
    saveApiKey: (provider, apiKey) => ipcRenderer.invoke(IPC.SETTINGS_SAVE_KEY, { provider, apiKey }),
    testConnection: (provider) => ipcRenderer.invoke(IPC.SETTINGS_TEST, { provider })
  },
  knowledge: {
    create: (name) => ipcRenderer.invoke(IPC.KNOWLEDGE_CREATE, { name }),
    rename: (id, name) => ipcRenderer.invoke(IPC.KNOWLEDGE_RENAME, { id, name }),
    remove: (id) => ipcRenderer.invoke(IPC.KNOWLEDGE_DELETE, { id }),
    importFiles: (knowledgeBaseId) => ipcRenderer.invoke(IPC.KNOWLEDGE_IMPORT_FILES, { knowledgeBaseId }),
    importUrl: (knowledgeBaseId, url) => ipcRenderer.invoke(IPC.KNOWLEDGE_IMPORT_URL, { knowledgeBaseId, url }),
    onProgress: (callback) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: ImportProgressEvent): void => callback(payload)
      ipcRenderer.on(IPC.KNOWLEDGE_PROGRESS, handler)
      return () => ipcRenderer.removeListener(IPC.KNOWLEDGE_PROGRESS, handler)
    }
  },
  artifacts: {
    create: (input) => ipcRenderer.invoke(IPC.ARTIFACT_CREATE, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.ARTIFACT_UPDATE, { id, ...patch }),
    remove: (id) => ipcRenderer.invoke(IPC.ARTIFACT_DELETE, { id }),
    export: (id) => ipcRenderer.invoke(IPC.ARTIFACT_EXPORT, { id })
  },
  tools: {
    getState: () => ipcRenderer.invoke(IPC.TOOLS_GET_STATE),
    connect: () => ipcRenderer.invoke(IPC.TOOLS_CONNECT),
    reconnect: () => ipcRenderer.invoke(IPC.TOOLS_RECONNECT),
    setEnabled: (name, enabled) => ipcRenderer.invoke(IPC.TOOLS_SET_ENABLED, { name, enabled }),
    confirm: (requestId, toolCallId, allowed) =>
      ipcRenderer.invoke(IPC.TOOLS_CONFIRM, { requestId, toolCallId, allowed })
  }
}

contextBridge.exposeInMainWorld('deskMind', api)
