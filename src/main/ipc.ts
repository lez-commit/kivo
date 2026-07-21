import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dialog, ipcMain, shell } from 'electron'
import { z, type ZodType } from 'zod'
import { IPC } from '../shared/channels'
import {
  artifactCreateSchema,
  artifactDeleteSchema,
  artifactExportSchema,
  artifactUpdateSchema,
  chatRequestSchema,
  chatStopSchema,
  externalUrlSchema,
  knowledgeCreateSchema,
  knowledgeDeleteSchema,
  knowledgeImportFilesSchema,
  knowledgeImportUrlSchema,
  knowledgeRenameSchema,
  secretSaveSchema,
  sessionCreateSchema,
  sessionDeleteSchema,
  sessionRenameSchema,
  settingsSaveSchema,
  toolConfirmSchema,
  toolSetEnabledSchema
} from '../shared/schemas'
import { BUILTIN_SKILLS } from '../shared/skills'
import { MainRuntime, isKnownToolName } from './runtime'

const providerTestSchema = z.object({ provider: z.enum(['chat', 'embedding']) })
const regenerateSchema = z.object({
  sessionId: z.string().uuid(),
  messageId: z.string().uuid(),
  requestId: z.string().uuid()
})

function handle<T>(channel: string, schema: ZodType<T>, handler: (payload: T) => unknown | Promise<unknown>): void {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, (_event, raw: unknown) => handler(schema.parse(raw)))
}

function editableSettings(runtime: MainRuntime, authorizedRoot?: string) {
  const current = runtime.settings.getPublicSettings()
  return {
    chat: { baseUrl: current.chat.baseUrl, model: current.chat.model },
    embedding: { baseUrl: current.embedding.baseUrl, model: current.embedding.model },
    temperature: current.temperature,
    theme: current.theme,
    authorizedRoot
  }
}

function markdownFileName(title: string): string {
  const safe = title.normalize('NFKC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim().slice(0, 100)
  return `${safe || 'Kivo-成果'}.md`
}

export function registerIpc(runtime: MainRuntime): void {
  handle(IPC.APP_BOOTSTRAP, z.undefined(), async () => ({
    settings: runtime.settings.getPublicSettings(),
    sessions: await runtime.sessions.list(),
    knowledgeBases: await runtime.knowledge.listKnowledgeBases(),
    artifacts: await runtime.artifacts.list(),
    skills: BUILTIN_SKILLS,
    tools: runtime.getToolsState()
  }))

  handle(IPC.APP_CHOOSE_DIRECTORY, z.undefined(), async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], title: '选择 Kivo 可读取的授权目录' })
    const root = result.canceled ? undefined : result.filePaths[0]
    if (!root) return undefined
    runtime.settings.saveSettings(editableSettings(runtime, root))
    await runtime.refreshProviderConfiguration()
    await runtime.setAuthorizedRoot(root)
    return root
  })

  handle(IPC.EXTERNAL_OPEN, externalUrlSchema, async ({ url }) => {
    await shell.openExternal(url)
  })

  handle(IPC.SESSION_CREATE, sessionCreateSchema, (payload) => runtime.sessions.create(payload))
  handle(IPC.SESSION_RENAME, sessionRenameSchema, (payload) => runtime.sessions.rename(payload))
  handle(IPC.SESSION_DELETE, sessionDeleteSchema, async (payload) => {
    runtime.chat.stopSession(payload.id)
    await runtime.sessions.delete(payload)
  })

  ipcMain.removeHandler(IPC.CHAT_SEND)
  ipcMain.handle(IPC.CHAT_SEND, (_event, raw: unknown) => {
    const request = chatRequestSchema.parse(raw)
    void runtime.chat.send(request).catch(() => undefined)
    return { requestId: request.requestId }
  })
  handle(IPC.CHAT_STOP, chatStopSchema, ({ requestId, sessionId }) => {
    runtime.approvals.cancelRequest(requestId)
    runtime.chat.stop({ requestId, sessionId })
  })
  handle(IPC.CHAT_REGENERATE, regenerateSchema, (payload) => {
    void runtime.chat.regenerate(payload).catch(() => undefined)
    return { requestId: payload.requestId }
  })

  handle(IPC.SETTINGS_GET, z.undefined(), () => runtime.settings.getPublicSettings())
  handle(IPC.SETTINGS_SAVE, settingsSaveSchema, async (payload) => {
    const before = runtime.settings.getPublicSettings().authorizedRoot
    const saved = runtime.settings.saveSettings(payload)
    await runtime.refreshProviderConfiguration()
    if (before !== saved.authorizedRoot) await runtime.setAuthorizedRoot(saved.authorizedRoot)
    return saved
  })
  handle(IPC.SETTINGS_SAVE_KEY, secretSaveSchema, async (payload) => {
    const saved = runtime.settings.setApiKey(payload)
    await runtime.refreshProviderConfiguration()
    return saved
  })
  handle(IPC.SETTINGS_TEST, providerTestSchema, ({ provider }) => runtime.settings.testConnection(provider))

  handle(IPC.KNOWLEDGE_CREATE, knowledgeCreateSchema, ({ name }) => runtime.knowledge.createKnowledgeBase(name))
  handle(IPC.KNOWLEDGE_RENAME, knowledgeRenameSchema, ({ id, name }) => runtime.knowledge.renameKnowledgeBase(id, name))
  handle(IPC.KNOWLEDGE_DELETE, knowledgeDeleteSchema, ({ id }) => runtime.knowledge.deleteKnowledgeBase(id))
  handle(IPC.KNOWLEDGE_IMPORT_URL, knowledgeImportUrlSchema, async ({ knowledgeBaseId, url }) => {
    await runtime.knowledge.importUrl(knowledgeBaseId, url)
    return runtime.knowledge.getKnowledgeBase(knowledgeBaseId)
  })
  handle(IPC.KNOWLEDGE_IMPORT_FILES, knowledgeImportFilesSchema, async ({ knowledgeBaseId }) => {
    let root = runtime.settings.getPublicSettings().authorizedRoot
    if (!root) {
      const directory = await dialog.showOpenDialog({ properties: ['openDirectory'], title: '先选择资料授权目录' })
      root = directory.canceled ? undefined : directory.filePaths[0]
      if (!root) return runtime.knowledge.getKnowledgeBase(knowledgeBaseId)
      runtime.settings.saveSettings(editableSettings(runtime, root))
      await runtime.refreshProviderConfiguration()
      await runtime.setAuthorizedRoot(root)
    }
    const result = await dialog.showOpenDialog({
      defaultPath: root,
      properties: ['openFile', 'multiSelections'],
      title: '导入 Markdown 或文本资料',
      filters: [{ name: '文本资料', extensions: ['md', 'txt'] }]
    })
    if (!result.canceled) {
      for (const filePath of result.filePaths.slice(0, 20)) {
        await runtime.knowledge.importFile(knowledgeBaseId, filePath)
      }
    }
    return runtime.knowledge.getKnowledgeBase(knowledgeBaseId)
  })

  handle(IPC.ARTIFACT_CREATE, artifactCreateSchema, (payload) => runtime.artifacts.create(payload))
  handle(IPC.ARTIFACT_UPDATE, artifactUpdateSchema, (payload) => runtime.artifacts.update(payload))
  handle(IPC.ARTIFACT_DELETE, artifactDeleteSchema, async (payload) => {
    await runtime.artifacts.delete(payload)
  })
  handle(IPC.ARTIFACT_EXPORT, artifactExportSchema, async ({ id }) => {
    const artifact = await runtime.artifacts.get(id)
    if (!artifact) throw new Error('成果不存在')
    const result = await dialog.showSaveDialog({
      title: '导出 Markdown',
      defaultPath: markdownFileName(artifact.title),
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    })
    if (result.canceled || !result.filePath) return undefined
    const target = path.resolve(result.filePath)
    await writeFile(target, `# ${artifact.title}\n\n${artifact.content}\n`, 'utf8')
    return target
  })

  handle(IPC.TOOLS_GET_STATE, z.undefined(), () => runtime.getToolsState())
  handle(IPC.TOOLS_SET_ENABLED, toolSetEnabledSchema, ({ name, enabled }) => {
    if (!isKnownToolName(name)) throw new Error('未知工具')
    return runtime.setToolEnabled(name, enabled)
  })
  handle(IPC.TOOLS_CONFIRM, toolConfirmSchema, ({ requestId, toolCallId, allowed }) => {
    runtime.confirmTool(requestId, toolCallId, allowed)
  })
}
