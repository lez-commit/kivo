import type { OpenAIEmbeddings } from '@langchain/openai'
import { z } from 'zod'

export interface EmbeddingProvider {
  readonly id: string
  embedDocuments(texts: string[]): Promise<number[][]>
  embedQuery(text: string): Promise<number[]>
}

export interface OpenAIEmbeddingConfig {
  apiKey: string
  baseUrl?: string
  model: string
  batchSize?: number
  timeoutMs?: number
}

export type EmbeddingProviderConfig = Partial<OpenAIEmbeddingConfig>

const openAIEmbeddingConfigSchema = z.object({
  apiKey: z.string().trim().min(1).max(1_000),
  baseUrl: z
    .string()
    .trim()
    .url()
    .refine((value) => ['http:', 'https:'].includes(new URL(value).protocol), 'Embedding Base URL 仅支持 http/https')
    .optional(),
  model: z.string().trim().min(1).max(120),
  batchSize: z.number().int().min(1).max(2_048).optional(),
  timeoutMs: z.number().int().min(1_000).max(120_000).optional()
})

function validateVector(vector: number[], context: string): number[] {
  if (vector.length === 0 || vector.some((value) => !Number.isFinite(value))) {
    throw new Error(`${context} 返回了无效向量`)
  }
  return vector
}

function validateBatch(vectors: number[][], expectedLength: number): number[][] {
  if (vectors.length !== expectedLength) {
    throw new Error('Embedding 服务返回的向量数量不匹配')
  }

  let dimensions: number | undefined
  return vectors.map((vector, index) => {
    validateVector(vector, `第 ${index + 1} 个 Embedding`)
    dimensions ??= vector.length
    if (vector.length !== dimensions) {
      throw new Error('Embedding 服务返回了维度不一致的向量')
    }
    return vector
  })
}

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly id: string
  private readonly config: OpenAIEmbeddingConfig
  private clientPromise?: Promise<OpenAIEmbeddings>

  constructor(config: OpenAIEmbeddingConfig) {
    const parsed = openAIEmbeddingConfigSchema.parse(config)
    this.id = `openai:${parsed.baseUrl ?? 'https://api.openai.com/v1'}:${parsed.model}`
    this.config = parsed
  }

  private getClient(): Promise<OpenAIEmbeddings> {
    this.clientPromise ??= import('@langchain/openai').then(({ OpenAIEmbeddings }) => new OpenAIEmbeddings({
      apiKey: this.config.apiKey,
      model: this.config.model,
      batchSize: this.config.batchSize ?? 128,
      timeout: this.config.timeoutMs ?? 30_000,
      maxRetries: 2,
      configuration: this.config.baseUrl ? { baseURL: this.config.baseUrl } : undefined
    }))
    return this.clientPromise
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return []
    }
    const client = await this.getClient()
    const vectors = await client.embedDocuments(texts)
    return validateBatch(vectors, texts.length)
  }

  async embedQuery(text: string): Promise<number[]> {
    const client = await this.getClient()
    return validateVector(await client.embedQuery(text), 'Embedding 服务')
  }
}

function hashToken(token: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

function deterministicTokens(text: string): string[] {
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  const words = normalized.match(/[\p{L}\p{N}_]+/gu) ?? []
  const characters = Array.from(normalized).filter((character) => /[\p{L}\p{N}]/u.test(character))
  const bigrams = characters.slice(0, -1).map((character, index) => `${character}${characters[index + 1] ?? ''}`)
  return [...words, ...characters, ...bigrams]
}

/** A local, reproducible fallback so the app and tests work without an API key. */
export class DeterministicEmbeddingProvider implements EmbeddingProvider {
  readonly id: string
  readonly dimensions: number

  constructor(dimensions = 96) {
    if (!Number.isInteger(dimensions) || dimensions < 8 || dimensions > 4_096) {
      throw new RangeError('确定性 Embedding 维度必须在 8 到 4096 之间')
    }
    this.dimensions = dimensions
    this.id = `deterministic-fnv1a-v1:${dimensions}`
  }

  private embed(text: string): number[] {
    const vector = Array.from({ length: this.dimensions }, () => 0)
    for (const token of deterministicTokens(text)) {
      const hash = hashToken(token)
      const bucket = hash % this.dimensions
      const direction = (hash & 0x80000000) === 0 ? 1 : -1
      vector[bucket] = (vector[bucket] ?? 0) + direction
    }

    const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0))
    return magnitude === 0 ? vector : vector.map((value) => value / magnitude)
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.embed(text))
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.embed(text)
  }
}

export function createEmbeddingProvider(config: EmbeddingProviderConfig = {}): EmbeddingProvider {
  if (config.apiKey?.trim()) {
    return new OpenAIEmbeddingProvider({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl?.trim() || undefined,
      model: config.model?.trim() || 'text-embedding-3-small',
      batchSize: config.batchSize,
      timeoutMs: config.timeoutMs
    })
  }

  return new DeterministicEmbeddingProvider()
}
