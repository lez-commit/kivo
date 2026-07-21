import { z } from 'zod'

export const idSchema = z.string().uuid()
export const runModeSchema = z.enum(['smart', 'chat', 'knowledge', 'tools'])
export const themeSchema = z.enum(['light', 'dark', 'system'])

export const providerConfigSchema = z.object({
  baseUrl: z.string().trim().url().max(500).or(z.literal('')),
  model: z.string().trim().max(120),
  hasApiKey: z.boolean()
})

export const settingsSaveSchema = z.object({
  chat: providerConfigSchema.omit({ hasApiKey: true }),
  embedding: providerConfigSchema.omit({ hasApiKey: true }),
  temperature: z.number().min(0).max(2),
  theme: themeSchema,
  authorizedRoot: z.string().max(2000).optional()
})

export const secretSaveSchema = z.object({
  provider: z.enum(['chat', 'embedding']),
  apiKey: z.string().max(1000)
})

export const sessionCreateSchema = z.object({
  title: z.string().trim().min(1).max(80).default('新对话')
})

export const sessionRenameSchema = z.object({
  id: idSchema,
  title: z.string().trim().min(1).max(80)
})

export const sessionDeleteSchema = z.object({ id: idSchema })

export const chatRequestSchema = z.object({
  requestId: idSchema,
  sessionId: idSchema,
  content: z.string().trim().min(1).max(50_000),
  mode: runModeSchema,
  knowledgeBaseId: idSchema.optional(),
  skillId: z.enum(['find-answer', 'summarize-document', 'meeting-minutes', 'study-notes']).optional()
})

export const chatStopSchema = z.object({ requestId: idSchema, sessionId: idSchema })

export const knowledgeCreateSchema = z.object({ name: z.string().trim().min(1).max(80) })
export const knowledgeRenameSchema = z.object({ id: idSchema, name: z.string().trim().min(1).max(80) })
export const knowledgeDeleteSchema = z.object({ id: idSchema })
export const knowledgeImportFilesSchema = z.object({ knowledgeBaseId: idSchema })
export const knowledgeImportUrlSchema = z.object({
  knowledgeBaseId: idSchema,
  url: z.string().url().max(2048).refine((value) => ['http:', 'https:'].includes(new URL(value).protocol), '仅支持 http/https')
})

export const artifactCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  content: z.string().max(500_000),
  skillId: z.string().max(80).optional(),
  sourceSessionId: idSchema.optional()
})
export const artifactUpdateSchema = z.object({
  id: idSchema,
  title: z.string().trim().min(1).max(120).optional(),
  content: z.string().max(500_000).optional()
})
export const artifactDeleteSchema = z.object({ id: idSchema })
export const artifactExportSchema = z.object({ id: idSchema })

export const toolSetEnabledSchema = z.object({ name: z.string().min(1).max(100), enabled: z.boolean() })
export const toolConfirmSchema = z.object({ requestId: idSchema, toolCallId: z.string().min(1).max(200), allowed: z.boolean() })
export const externalUrlSchema = z.object({ url: z.string().url().refine((value) => ['http:', 'https:'].includes(new URL(value).protocol)) })

export const mcpListFilesSchema = z.object({ relativePath: z.string().max(1000).default('.'), maxDepth: z.number().int().min(1).max(5).default(2) })
export const mcpReadFileSchema = z.object({ relativePath: z.string().min(1).max(1000) })
export const mcpSaveNoteSchema = z.object({ title: z.string().trim().min(1).max(120), content: z.string().max(500_000) })
export const mcpSystemInfoSchema = z.object({})
