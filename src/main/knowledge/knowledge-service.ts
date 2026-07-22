import { randomUUID } from 'node:crypto'
import { mkdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { RecursiveCharacterTextSplitter } from '@langchain/textsplitters'
import { z } from 'zod'
import type {
  Citation,
  ImportProgressEvent,
  KnowledgeBase,
  KnowledgeImportFilesResult,
  KnowledgeSource
} from '../../shared/types'
import { resolveExistingWithinRoot } from '../security/path-guard'
import {
  DEFAULT_WEB_MAX_BYTES,
  fetchPublicText,
  type SafeFetchOptions,
  type SafeFetchResult
} from '../security/safe-url'
import { readValidatedJson, writeJsonAtomic } from './atomic-json'
import {
  createEmbeddingProvider,
  type EmbeddingProvider,
  type EmbeddingProviderConfig
} from './embedding'
import { JsonVectorStore, type VectorRecord } from './vector-store'
import { extractStructuredPage } from './web-parser'

export const KNOWLEDGE_LIMITS = Object.freeze({
  maxFileBytes: 2 * 1024 * 1024,
  maxFiles: 20,
  maxChunks: 5_000,
  chunkSize: 500,
  chunkOverlap: 100,
  retrievalTopK: 4
})

export interface KnowledgeLimits {
  maxFileBytes: number
  maxFiles: number
  maxChunks: number
  chunkSize: number
  chunkOverlap: number
  retrievalTopK: number
}

export type KnowledgeErrorCode =
  | 'INVALID_NAME'
  | 'KNOWLEDGE_BASE_NOT_FOUND'
  | 'SOURCE_NOT_FOUND'
  | 'AUTHORIZED_ROOT_REQUIRED'
  | 'UNSUPPORTED_FILE'
  | 'NOT_A_FILE'
  | 'FILE_TOO_LARGE'
  | 'SOURCE_LIMIT'
  | 'CHUNK_LIMIT'
  | 'EMPTY_SOURCE'
  | 'INVALID_URL'
  | 'EMBEDDING_FAILED'
  | 'EMBEDDING_MODEL_CHANGED'

export class KnowledgeError extends Error {
  readonly code: KnowledgeErrorCode

  constructor(code: KnowledgeErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'KnowledgeError'
    this.code = code
  }
}

export interface KnowledgeRetrievalResult {
  context: string
  citations: Citation[]
}

export interface KnowledgeRetrievalInput {
  knowledgeBaseId: string
  query: string
  topK?: number
  signal?: AbortSignal
}

export type KnowledgeProgressListener = (event: ImportProgressEvent) => void
export type KnowledgeWebFetcher = (input: string | URL, options?: SafeFetchOptions) => Promise<SafeFetchResult>

export interface KnowledgeServiceOptions {
  dataDir: string
  authorizedRoot?: string
  embeddingProvider?: EmbeddingProvider
  embeddingConfig?: EmbeddingProviderConfig
  onProgress?: KnowledgeProgressListener
  webFetcher?: KnowledgeWebFetcher
  safeFetchOptions?: SafeFetchOptions
  limits?: Partial<KnowledgeLimits>
  now?: () => number
  idFactory?: () => string
}

const sourceSchema = z.object({
  id: z.string().uuid(),
  knowledgeBaseId: z.string().uuid(),
  type: z.enum(['file', 'web']),
  name: z.string().min(1),
  path: z.string().optional(),
  url: z.string().optional(),
  bytes: z.number().int().min(0),
  chunkCount: z.number().int().min(0),
  status: z.enum(['queued', 'indexing', 'ready', 'error']),
  error: z.string().optional(),
  importedAt: z.number().int().nonnegative()
})

const knowledgeBaseSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(80),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  chunkCount: z.number().int().min(0),
  sources: z.array(sourceSchema)
})

const knowledgeStateSchema = z.object({
  version: z.literal(1),
  knowledgeBases: z.array(knowledgeBaseSchema)
})

type KnowledgeState = z.infer<typeof knowledgeStateSchema>

const EMPTY_STATE: KnowledgeState = { version: 1, knowledgeBases: [] }

function clone<T>(value: T): T {
  return structuredClone(value)
}

function validateName(name: string): string {
  const parsed = z.string().trim().min(1).max(80).safeParse(name)
  if (!parsed.success) {
    throw new KnowledgeError('INVALID_NAME', '知识库名称必须为 1 到 80 个字符')
  }
  return parsed.data
}

function displayError(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message.slice(0, 300)
  }
  return '导入失败'
}

function assertLimits(limits: KnowledgeLimits): KnowledgeLimits {
  const schema = z
    .object({
      maxFileBytes: z.number().int().positive(),
      maxFiles: z.number().int().positive(),
      maxChunks: z.number().int().positive(),
      chunkSize: z.number().int().positive(),
      chunkOverlap: z.number().int().nonnegative(),
      retrievalTopK: z.number().int().positive().max(100)
    })
    .refine((value) => value.chunkOverlap < value.chunkSize, 'chunkOverlap 必须小于 chunkSize')
  return schema.parse(limits)
}

export class KnowledgeService {
  readonly metadataPath: string
  readonly vectorsPath: string
  readonly limits: KnowledgeLimits

  private authorizedRoot?: string
  private embeddingProvider: EmbeddingProvider
  private readonly onProgress?: KnowledgeProgressListener
  private readonly webFetcher: KnowledgeWebFetcher
  private readonly safeFetchOptions: SafeFetchOptions
  private readonly now: () => number
  private readonly idFactory: () => string
  private readonly vectorStore: JsonVectorStore
  private splitterPromise?: Promise<RecursiveCharacterTextSplitter>
  private state: KnowledgeState = clone(EMPTY_STATE)
  private initializePromise?: Promise<void>
  private mutationTail: Promise<void> = Promise.resolve()

  constructor(options: KnowledgeServiceOptions) {
    const storageDirectory = join(options.dataDir, 'knowledge')
    this.metadataPath = join(storageDirectory, 'metadata.json')
    this.vectorsPath = join(storageDirectory, 'vectors.json')
    this.authorizedRoot = options.authorizedRoot
    this.embeddingProvider = options.embeddingProvider ?? createEmbeddingProvider(options.embeddingConfig)
    this.onProgress = options.onProgress
    this.webFetcher = options.webFetcher ?? fetchPublicText
    this.safeFetchOptions = { ...options.safeFetchOptions, maxBytes: DEFAULT_WEB_MAX_BYTES }
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
    this.limits = assertLimits({ ...KNOWLEDGE_LIMITS, ...options.limits })
    this.vectorStore = new JsonVectorStore(this.vectorsPath)
  }

  setAuthorizedRoot(root?: string): void {
    this.authorizedRoot = root
  }

  setEmbeddingProvider(provider: EmbeddingProvider): void {
    this.embeddingProvider = provider
  }

  private getSplitter(): Promise<RecursiveCharacterTextSplitter> {
    this.splitterPromise ??= import('@langchain/textsplitters').then(({ RecursiveCharacterTextSplitter }) =>
      new RecursiveCharacterTextSplitter({
        chunkSize: this.limits.chunkSize,
        chunkOverlap: this.limits.chunkOverlap
      })
    )
    return this.splitterPromise
  }

  async initialize(): Promise<void> {
    this.initializePromise ??= this.loadState()
    return this.initializePromise
  }

  private async loadState(): Promise<void> {
    await mkdir(dirname(this.metadataPath), { recursive: true })
    this.state = await readValidatedJson(this.metadataPath, knowledgeStateSchema, clone(EMPTY_STATE))

    const interruptedSources = this.state.knowledgeBases.flatMap((knowledgeBase) =>
      knowledgeBase.sources.filter((source) => source.status === 'queued' || source.status === 'indexing')
    )
    if (interruptedSources.length === 0) {
      return
    }

    for (const source of interruptedSources) {
      source.status = 'error'
      source.error = '上次导入未完成，请重新导入'
      source.chunkCount = 0
      await this.vectorStore.deleteSource(source.id)
    }
    for (const knowledgeBase of this.state.knowledgeBases) {
      this.recalculateKnowledgeBase(knowledgeBase)
    }
    await this.saveState()
  }

  private async saveState(): Promise<void> {
    const validated = knowledgeStateSchema.parse(this.state)
    await writeJsonAtomic(this.metadataPath, validated)
  }

  private async mutate<T>(operation: () => Promise<T>): Promise<T> {
    await this.initialize()
    const previous = this.mutationTail
    let release: (() => void) | undefined
    this.mutationTail = new Promise<void>((resolvePromise) => {
      release = resolvePromise
    })
    await previous

    try {
      return await operation()
    } finally {
      release?.()
    }
  }

  private getKnowledgeBaseOrThrow(id: string): KnowledgeBase {
    const knowledgeBase = this.state.knowledgeBases.find((candidate) => candidate.id === id)
    if (!knowledgeBase) {
      throw new KnowledgeError('KNOWLEDGE_BASE_NOT_FOUND', '知识库不存在')
    }
    return knowledgeBase
  }

  private recalculateKnowledgeBase(knowledgeBase: KnowledgeBase): void {
    knowledgeBase.chunkCount = knowledgeBase.sources.reduce(
      (sum, source) => sum + (source.status === 'ready' ? source.chunkCount : 0),
      0
    )
    knowledgeBase.updatedAt = this.now()
  }

  private emit(
    knowledgeBaseId: string,
    sourceId: string,
    progress: number,
    stage: ImportProgressEvent['stage'],
    message: string,
    listener?: KnowledgeProgressListener
  ): void {
    const event: ImportProgressEvent = { knowledgeBaseId, sourceId, progress, stage, message }
    for (const callback of [this.onProgress, listener]) {
      try {
        callback?.(clone(event))
      } catch {
        // UI progress observers must not be able to abort an import.
      }
    }
  }

  async listKnowledgeBases(): Promise<KnowledgeBase[]> {
    await this.initialize()
    await this.mutationTail
    return clone(this.state.knowledgeBases)
  }

  async getKnowledgeBase(id: string): Promise<KnowledgeBase> {
    await this.initialize()
    await this.mutationTail
    return clone(this.getKnowledgeBaseOrThrow(id))
  }

  async createKnowledgeBase(name: string): Promise<KnowledgeBase> {
    return this.mutate(async () => {
      const timestamp = this.now()
      const knowledgeBase: KnowledgeBase = {
        id: this.idFactory(),
        name: validateName(name),
        createdAt: timestamp,
        updatedAt: timestamp,
        chunkCount: 0,
        sources: []
      }
      knowledgeBaseSchema.parse(knowledgeBase)
      this.state.knowledgeBases.push(knowledgeBase)
      await this.saveState()
      return clone(knowledgeBase)
    })
  }

  async renameKnowledgeBase(id: string, name: string): Promise<KnowledgeBase> {
    return this.mutate(async () => {
      const knowledgeBase = this.getKnowledgeBaseOrThrow(id)
      knowledgeBase.name = validateName(name)
      knowledgeBase.updatedAt = this.now()
      await this.saveState()
      return clone(knowledgeBase)
    })
  }

  async deleteKnowledgeBase(id: string): Promise<void> {
    await this.mutate(async () => {
      this.getKnowledgeBaseOrThrow(id)
      await this.vectorStore.deleteKnowledgeBase(id)
      this.state.knowledgeBases = this.state.knowledgeBases.filter((knowledgeBase) => knowledgeBase.id !== id)
      await this.saveState()
    })
  }

  async deleteSource(knowledgeBaseId: string, sourceId: string): Promise<void> {
    await this.mutate(async () => {
      const knowledgeBase = this.getKnowledgeBaseOrThrow(knowledgeBaseId)
      const source = knowledgeBase.sources.find((candidate) => candidate.id === sourceId)
      if (!source) {
        throw new KnowledgeError('SOURCE_NOT_FOUND', '知识来源不存在')
      }
      await this.vectorStore.deleteSource(sourceId)
      knowledgeBase.sources = knowledgeBase.sources.filter((candidate) => candidate.id !== sourceId)
      this.recalculateKnowledgeBase(knowledgeBase)
      await this.saveState()
    })
  }

  async importFile(
    knowledgeBaseId: string,
    filePath: string,
    listener?: KnowledgeProgressListener
  ): Promise<KnowledgeSource> {
    return this.mutate(async () => {
      const knowledgeBase = this.getKnowledgeBaseOrThrow(knowledgeBaseId)
      const currentFileCount = knowledgeBase.sources.filter(
        (source) => source.type === 'file' && source.status !== 'error'
      ).length
      if (currentFileCount >= this.limits.maxFiles) {
        throw new KnowledgeError('SOURCE_LIMIT', `每个知识库最多导入 ${this.limits.maxFiles} 个文件`)
      }
      if (!this.authorizedRoot) {
        throw new KnowledgeError('AUTHORIZED_ROOT_REQUIRED', '请先选择文件授权目录')
      }

      const canonicalPath = await resolveExistingWithinRoot(this.authorizedRoot, filePath)
      const extension = extname(canonicalPath).toLowerCase()
      if (extension !== '.md' && extension !== '.txt') {
        throw new KnowledgeError('UNSUPPORTED_FILE', '仅支持 .md 和 .txt 文件')
      }

      const fileStats = await stat(canonicalPath)
      if (!fileStats.isFile()) {
        throw new KnowledgeError('NOT_A_FILE', '选择的路径不是普通文件')
      }
      if (fileStats.size > this.limits.maxFileBytes) {
        throw new KnowledgeError('FILE_TOO_LARGE', `单个文件不能超过 ${this.limits.maxFileBytes} 字节`)
      }

      const source: KnowledgeSource = {
        id: this.idFactory(),
        knowledgeBaseId,
        type: 'file',
        name: basename(canonicalPath),
        path: canonicalPath,
        bytes: fileStats.size,
        chunkCount: 0,
        status: 'queued',
        importedAt: this.now()
      }
      knowledgeBase.sources.push(source)
      await this.saveState()

      try {
        this.emit(knowledgeBaseId, source.id, 5, 'reading', '正在读取文件', listener)
        const buffer = await readFile(canonicalPath)
        if (buffer.byteLength > this.limits.maxFileBytes) {
          throw new KnowledgeError('FILE_TOO_LARGE', `单个文件不能超过 ${this.limits.maxFileBytes} 字节`)
        }
        if (buffer.includes(0)) {
          throw new KnowledgeError('UNSUPPORTED_FILE', '文件包含二进制内容，无法建立索引')
        }
        source.bytes = buffer.byteLength
        this.emit(knowledgeBaseId, source.id, 25, 'parsing', '正在解析文本', listener)
        return await this.indexSource(knowledgeBase, source, buffer.toString('utf8'), listener)
      } catch (error) {
        await this.failSource(knowledgeBase, source, error, listener)
        throw error
      }
    })
  }

  async importFiles(knowledgeBaseId: string, filePaths: string[]): Promise<KnowledgeImportFilesResult> {
    const failures: KnowledgeImportFilesResult['failures'] = []

    for (const filePath of filePaths) {
      const before = new Set((await this.getKnowledgeBase(knowledgeBaseId)).sources.map((source) => source.id))
      try {
        await this.importFile(knowledgeBaseId, filePath)
      } catch (error) {
        const current = await this.getKnowledgeBase(knowledgeBaseId)
        const failedSource = [...current.sources]
          .reverse()
          .find((source) => !before.has(source.id) && source.status === 'error')
        failures.push({
          sourceId: failedSource?.id,
          sourceName: failedSource?.name ?? basename(filePath),
          message: displayError(error)
        })
      }
    }

    return {
      knowledgeBase: await this.getKnowledgeBase(knowledgeBaseId),
      failures
    }
  }

  async importUrl(
    knowledgeBaseId: string,
    inputUrl: string,
    listener?: KnowledgeProgressListener
  ): Promise<KnowledgeSource> {
    let parsedUrl: URL
    try {
      parsedUrl = new URL(inputUrl)
    } catch (error) {
      throw new KnowledgeError('INVALID_URL', '网页地址无效', { cause: error })
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new KnowledgeError('INVALID_URL', '仅支持 http/https 网页')
    }

    return this.mutate(async () => {
      const knowledgeBase = this.getKnowledgeBaseOrThrow(knowledgeBaseId)
      const source: KnowledgeSource = {
        id: this.idFactory(),
        knowledgeBaseId,
        type: 'web',
        name: parsedUrl.hostname.slice(0, 160),
        url: parsedUrl.href,
        bytes: 0,
        chunkCount: 0,
        status: 'queued',
        importedAt: this.now()
      }
      knowledgeBase.sources.push(source)
      await this.saveState()

      try {
        this.emit(knowledgeBaseId, source.id, 5, 'reading', '正在安全获取网页', listener)
        const response = await this.webFetcher(parsedUrl, this.safeFetchOptions)
        source.bytes = response.bytes
        source.url = response.finalUrl
        this.emit(knowledgeBaseId, source.id, 25, 'parsing', '正在提取网页正文', listener)

        const mediaType = response.contentType.split(';', 1)[0]?.toLowerCase() ?? ''
        const isStructuredDocument =
          mediaType.includes('html') || mediaType.includes('xml') || /<\s*(?:html|article|main|body)[\s>]/i.test(response.body)
        const parsed = isStructuredDocument
          ? await extractStructuredPage(response.body, response.finalUrl)
          : { title: '', text: response.body.trim() }
        if (parsed.title) {
          source.name = parsed.title.slice(0, 160)
        }
        return await this.indexSource(knowledgeBase, source, parsed.text, listener)
      } catch (error) {
        await this.failSource(knowledgeBase, source, error, listener)
        throw error
      }
    })
  }

  private async indexSource(
    knowledgeBase: KnowledgeBase,
    source: KnowledgeSource,
    rawText: string,
    listener?: KnowledgeProgressListener
  ): Promise<KnowledgeSource> {
    const text = rawText.replace(/\r\n?/g, '\n').trim()
    if (!text) {
      throw new KnowledgeError('EMPTY_SOURCE', '资料中没有可索引的文本')
    }

    source.status = 'indexing'
    source.error = undefined
    await this.saveState()
    this.emit(knowledgeBase.id, source.id, 40, 'splitting', '正在切分资料', listener)
    const splitter = await this.getSplitter()
    const chunks = (await splitter.splitText(text)).map((chunk) => chunk.trim()).filter(Boolean)
    if (chunks.length === 0) {
      throw new KnowledgeError('EMPTY_SOURCE', '资料中没有可索引的文本')
    }
    if (knowledgeBase.chunkCount + chunks.length > this.limits.maxChunks) {
      throw new KnowledgeError('CHUNK_LIMIT', `知识库总 Chunk 数不能超过 ${this.limits.maxChunks}`)
    }

    this.emit(knowledgeBase.id, source.id, 55, 'embedding', '正在生成向量', listener)
    let embeddings: number[][]
    try {
      embeddings = await this.embeddingProvider.embedDocuments(chunks)
    } catch (error) {
      throw new KnowledgeError('EMBEDDING_FAILED', '生成 Embedding 失败', { cause: error })
    }
    if (embeddings.length !== chunks.length) {
      throw new KnowledgeError('EMBEDDING_FAILED', 'Embedding 数量与 Chunk 数量不一致')
    }
    const dimensions = embeddings[0]?.length ?? 0
    if (
      dimensions === 0 ||
      embeddings.some(
        (embedding) => embedding.length !== dimensions || embedding.some((value) => !Number.isFinite(value))
      )
    ) {
      throw new KnowledgeError('EMBEDDING_FAILED', 'Embedding 服务返回了无效或维度不一致的向量')
    }

    const records: VectorRecord[] = chunks.map((chunk, chunkIndex) => ({
      id: `${source.id}:${chunkIndex}`,
      knowledgeBaseId: knowledgeBase.id,
      sourceId: source.id,
      sourceName: source.name,
      sourceType: source.type,
      sourcePath: source.path,
      sourceUrl: source.url,
      chunkIndex,
      text: chunk,
      embeddingProviderId: this.embeddingProvider.id,
      embedding: embeddings[chunkIndex] ?? []
    }))

    this.emit(knowledgeBase.id, source.id, 90, 'saving', '正在保存本地索引', listener)
    await this.vectorStore.replaceSource(source.id, records)
    source.chunkCount = chunks.length
    source.status = 'ready'
    source.error = undefined
    this.recalculateKnowledgeBase(knowledgeBase)
    await this.saveState()
    this.emit(knowledgeBase.id, source.id, 100, 'complete', '资料索引完成', listener)
    return clone(source)
  }

  private async failSource(
    knowledgeBase: KnowledgeBase,
    source: KnowledgeSource,
    error: unknown,
    listener?: KnowledgeProgressListener
  ): Promise<void> {
    await this.vectorStore.deleteSource(source.id).catch(() => undefined)
    source.status = 'error'
    source.error = displayError(error)
    source.chunkCount = 0
    this.recalculateKnowledgeBase(knowledgeBase)
    await this.saveState()
    this.emit(knowledgeBase.id, source.id, 100, 'error', source.error, listener)
  }

  async retrieve(input: KnowledgeRetrievalInput): Promise<KnowledgeRetrievalResult>
  async retrieve(knowledgeBaseId: string, query: string, topK?: number): Promise<KnowledgeRetrievalResult>
  async retrieve(
    inputOrKnowledgeBaseId: KnowledgeRetrievalInput | string,
    queryArgument?: string,
    topKArgument?: number
  ): Promise<KnowledgeRetrievalResult> {
    const input: KnowledgeRetrievalInput =
      typeof inputOrKnowledgeBaseId === 'string'
        ? { knowledgeBaseId: inputOrKnowledgeBaseId, query: queryArgument ?? '', topK: topKArgument }
        : inputOrKnowledgeBaseId
    const { knowledgeBaseId, query, signal } = input
    const topK = input.topK ?? this.limits.retrievalTopK
    if (signal?.aborted) {
      throw new DOMException('知识库检索已停止', 'AbortError')
    }
    await this.initialize()
    await this.mutationTail
    this.getKnowledgeBaseOrThrow(knowledgeBaseId)
    const normalizedQuery = z.string().trim().min(1).max(50_000).parse(query)
    const totalRecords = await this.vectorStore.count(knowledgeBaseId)
    if (totalRecords === 0) {
      return { context: '', citations: [] }
    }

    const providerRecords = await this.vectorStore.count(knowledgeBaseId, this.embeddingProvider.id)
    if (providerRecords === 0) {
      throw new KnowledgeError('EMBEDDING_MODEL_CHANGED', 'Embedding 配置已变更，请重新导入资料')
    }

    let queryEmbedding: number[]
    try {
      queryEmbedding = await this.embeddingProvider.embedQuery(normalizedQuery)
    } catch (error) {
      throw new KnowledgeError('EMBEDDING_FAILED', '生成查询 Embedding 失败', { cause: error })
    }
    if (signal?.aborted) {
      throw new DOMException('知识库检索已停止', 'AbortError')
    }
    if (queryEmbedding.length === 0 || queryEmbedding.some((value) => !Number.isFinite(value))) {
      throw new KnowledgeError('EMBEDDING_FAILED', 'Embedding 服务返回了无效查询向量')
    }

    const matches = await this.vectorStore.search(
      knowledgeBaseId,
      queryEmbedding,
      Math.min(Math.max(1, Math.trunc(topK)), 100),
      this.embeddingProvider.id
    )
    const citations: Citation[] = matches.map((match) => ({
      id: match.id,
      sourceName: match.sourceName,
      sourceType: match.sourceType,
      sourceUrl: match.sourceUrl,
      sourcePath: match.sourcePath,
      snippet: match.text,
      score: match.score,
      chunkIndex: match.chunkIndex
    }))
    const context = citations
      .map((citation, index) => `[来源 ${index + 1}：${citation.sourceName}]\n${citation.snippet}`)
      .join('\n\n')
    return { context, citations }
  }
}
