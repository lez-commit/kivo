import { z } from 'zod'
import { readValidatedJson, writeJsonAtomic } from './atomic-json'

export interface VectorRecord {
  id: string
  knowledgeBaseId: string
  sourceId: string
  sourceName: string
  sourceType: 'file' | 'web'
  sourcePath?: string
  sourceUrl?: string
  chunkIndex: number
  text: string
  embeddingProviderId: string
  embedding: number[]
}

export interface VectorMatch extends VectorRecord {
  score: number
}

const vectorRecordSchema = z.object({
  id: z.string().min(1),
  knowledgeBaseId: z.string().min(1),
  sourceId: z.string().min(1),
  sourceName: z.string().min(1),
  sourceType: z.enum(['file', 'web']),
  sourcePath: z.string().optional(),
  sourceUrl: z.string().optional(),
  chunkIndex: z.number().int().min(0),
  text: z.string(),
  embeddingProviderId: z.string().min(1),
  embedding: z.array(z.number().finite()).min(1)
})

const vectorFileSchema = z.object({
  version: z.literal(1),
  records: z.array(vectorRecordSchema)
})

type VectorFile = z.infer<typeof vectorFileSchema>

export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  if (left.length !== right.length) {
    throw new RangeError('余弦相似度要求两个向量维度一致')
  }
  if (left.length === 0) {
    return 0
  }

  let dot = 0
  let leftMagnitude = 0
  let rightMagnitude = 0
  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index] ?? 0
    const rightValue = right[index] ?? 0
    dot += leftValue * rightValue
    leftMagnitude += leftValue * leftValue
    rightMagnitude += rightValue * rightValue
  }

  if (leftMagnitude === 0 || rightMagnitude === 0) {
    return 0
  }
  return dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude))
}

export class JsonVectorStore {
  private mutationTail: Promise<void> = Promise.resolve()

  constructor(readonly filePath: string) {}

  private async read(): Promise<VectorFile> {
    return readValidatedJson(this.filePath, vectorFileSchema, { version: 1, records: [] })
  }

  private async mutate<T>(operation: (file: VectorFile) => Promise<T> | T): Promise<T> {
    const previous = this.mutationTail
    let release: (() => void) | undefined
    this.mutationTail = new Promise<void>((resolvePromise) => {
      release = resolvePromise
    })
    await previous

    try {
      const file = await this.read()
      const result = await operation(file)
      await writeJsonAtomic(this.filePath, vectorFileSchema.parse(file))
      return result
    } finally {
      release?.()
    }
  }

  async replaceSource(sourceId: string, records: VectorRecord[]): Promise<void> {
    const parsedRecords = records.map((record) => vectorRecordSchema.parse(record))
    if (parsedRecords.some((record) => record.sourceId !== sourceId)) {
      throw new Error('向量记录与来源 ID 不匹配')
    }

    await this.mutate((file) => {
      file.records = [...file.records.filter((record) => record.sourceId !== sourceId), ...parsedRecords]
    })
  }

  async deleteSource(sourceId: string): Promise<void> {
    await this.mutate((file) => {
      file.records = file.records.filter((record) => record.sourceId !== sourceId)
    })
  }

  async deleteKnowledgeBase(knowledgeBaseId: string): Promise<void> {
    await this.mutate((file) => {
      file.records = file.records.filter((record) => record.knowledgeBaseId !== knowledgeBaseId)
    })
  }

  async count(knowledgeBaseId: string, embeddingProviderId?: string): Promise<number> {
    await this.mutationTail
    const file = await this.read()
    return file.records.filter(
      (record) =>
        record.knowledgeBaseId === knowledgeBaseId &&
        (embeddingProviderId === undefined || record.embeddingProviderId === embeddingProviderId)
    ).length
  }

  async search(
    knowledgeBaseId: string,
    query: readonly number[],
    topK = 4,
    embeddingProviderId?: string
  ): Promise<VectorMatch[]> {
    if (!Number.isInteger(topK) || topK < 1) {
      throw new RangeError('topK 必须是正整数')
    }

    await this.mutationTail
    const file = await this.read()
    return file.records
      .filter(
        (record) =>
          record.knowledgeBaseId === knowledgeBaseId &&
          (embeddingProviderId === undefined || record.embeddingProviderId === embeddingProviderId)
      )
      .map((record) => ({ ...record, embedding: [...record.embedding], score: cosineSimilarity(query, record.embedding) }))
      .sort((left, right) => right.score - left.score || left.chunkIndex - right.chunkIndex)
      .slice(0, topK)
  }
}
