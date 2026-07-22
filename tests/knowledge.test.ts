import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { EmbeddingProvider } from '../src/main/knowledge/embedding'
import {
  KNOWLEDGE_LIMITS,
  KnowledgeService
} from '../src/main/knowledge/knowledge-service'
import { cosineSimilarity, JsonVectorStore } from '../src/main/knowledge/vector-store'
import { extractStructuredPage } from '../src/main/knowledge/web-parser'

const temporaryDirectories: string[] = []

class TopicEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'test:topics:v1'

  private embed(text: string): number[] {
    const normalized = text.toLowerCase()
    return [
      normalized.includes('apple') || normalized.includes('苹果') ? 1 : 0,
      normalized.includes('ocean') || normalized.includes('海洋') ? 1 : 0,
      0.01
    ]
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.embed(text))
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.embed(text)
  }
}

async function makeTemporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('vector retrieval', () => {
  it('computes cosine similarity and returns the highest scores first', async () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1)
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0)
    expect(cosineSimilarity([0, 0], [1, 0])).toBe(0)
    expect(() => cosineSimilarity([1], [1, 2])).toThrow(RangeError)

    const directory = await makeTemporaryDirectory('kivo-vectors-')
    const store = new JsonVectorStore(join(directory, 'vectors.json'))
    await store.replaceSource('source-1', [
      {
        id: 'chunk-a',
        knowledgeBaseId: 'kb-1',
        sourceId: 'source-1',
        sourceName: 'one.md',
        sourceType: 'file',
        chunkIndex: 0,
        text: 'best',
        embeddingProviderId: 'test',
        embedding: [1, 0]
      },
      {
        id: 'chunk-b',
        knowledgeBaseId: 'kb-1',
        sourceId: 'source-1',
        sourceName: 'one.md',
        sourceType: 'file',
        chunkIndex: 1,
        text: 'second',
        embeddingProviderId: 'test',
        embedding: [0.5, 0.5]
      }
    ])

    const matches = await store.search('kb-1', [1, 0], 1, 'test')
    expect(matches.map((match) => match.id)).toEqual(['chunk-a'])
  })
})

describe('knowledge service', () => {
  it('imports local text, persists it atomically, and returns structured citations', async () => {
    const directory = await makeTemporaryDirectory('kivo-knowledge-')
    const documents = join(directory, 'documents')
    const data = join(directory, 'data')
    await import('node:fs/promises').then(({ mkdir }) => mkdir(documents))
    const appleFile = join(documents, 'apple.md')
    const oceanFile = join(documents, 'ocean.txt')
    await Promise.all([
      writeFile(appleFile, '# Apple\nApples are crisp fruit.'),
      writeFile(oceanFile, 'The ocean is large and salty.')
    ])

    const progress: string[] = []
    const service = new KnowledgeService({
      dataDir: data,
      authorizedRoot: documents,
      embeddingProvider: new TopicEmbeddingProvider(),
      onProgress: (event) => progress.push(event.stage)
    })
    const knowledgeBase = await service.createKnowledgeBase('Research')
    await service.importFile(knowledgeBase.id, appleFile)
    await service.importFile(knowledgeBase.id, oceanFile)

    const result = await service.retrieve(knowledgeBase.id, 'apple', 1)
    expect(result.citations).toHaveLength(1)
    expect(result.citations[0]).toMatchObject({
      sourceName: 'apple.md',
      sourceType: 'file',
      chunkIndex: 0
    })
    expect(result.citations[0]?.snippet).toContain('Apple')
    expect(result.context).toContain('[来源 1：apple.md]')
    expect(progress).toEqual(
      expect.arrayContaining(['reading', 'parsing', 'splitting', 'embedding', 'saving', 'complete'])
    )

    const persisted = JSON.parse(await readFile(service.vectorsPath, 'utf8')) as { records: unknown[] }
    expect(persisted.records).toHaveLength(2)

    const restarted = new KnowledgeService({
      dataDir: data,
      authorizedRoot: documents,
      embeddingProvider: new TopicEmbeddingProvider()
    })
    const restoredBases = await restarted.listKnowledgeBases()
    expect(restoredBases[0]).toMatchObject({ name: 'Research', chunkCount: 2 })
    await expect(restarted.retrieve(knowledgeBase.id, 'ocean', 1)).resolves.toMatchObject({
      citations: [{ sourceName: 'ocean.txt' }]
    })
  })

  it('uses structured HTML content and final URL for web citations', async () => {
    const directory = await makeTemporaryDirectory('kivo-web-')
    const service = new KnowledgeService({
      dataDir: join(directory, 'data'),
      embeddingProvider: new TopicEmbeddingProvider(),
      webFetcher: async () => ({
        finalUrl: 'https://example.com/final',
        bytes: 180,
        contentType: 'text/html; charset=utf-8',
        body: `
          <html><head><title>Apple Guide</title><style>.hidden{}</style></head>
          <body><nav>Ignore navigation</nav><main><h1>Apple Guide</h1><p>Apple facts from the article.</p></main>
          <script>ignoreScript()</script></body></html>`
      })
    })
    const knowledgeBase = await service.createKnowledgeBase('Web')
    const source = await service.importUrl(knowledgeBase.id, 'https://example.com/start')
    expect(source).toMatchObject({ name: 'Apple Guide', url: 'https://example.com/final', status: 'ready' })

    const result = await service.retrieve(knowledgeBase.id, 'apple', 1)
    expect(result.citations[0]).toMatchObject({
      sourceType: 'web',
      sourceUrl: 'https://example.com/final'
    })
    expect(result.citations[0]?.snippet).not.toContain('Ignore navigation')
    expect(result.citations[0]?.snippet).not.toContain('ignoreScript')
  })

  it('enforces file size, file count, and total chunk limits', async () => {
    expect(KNOWLEDGE_LIMITS).toMatchObject({ maxFileBytes: 2 * 1024 * 1024, maxFiles: 20, maxChunks: 5_000 })
    const directory = await makeTemporaryDirectory('kivo-limits-')
    const documents = join(directory, 'documents')
    await import('node:fs/promises').then(({ mkdir }) => mkdir(documents))
    const first = join(documents, 'first.txt')
    const second = join(documents, 'second.md')
    const third = join(documents, 'third.txt')
    const oversized = join(documents, 'large.txt')
    await Promise.all([
      writeFile(first, 'apple'),
      writeFile(second, 'ocean'),
      writeFile(third, 'third'),
      writeFile(oversized, Buffer.alloc(KNOWLEDGE_LIMITS.maxFileBytes + 1, 97))
    ])

    const service = new KnowledgeService({
      dataDir: join(directory, 'data'),
      authorizedRoot: documents,
      embeddingProvider: new TopicEmbeddingProvider(),
      limits: { maxFiles: 2 }
    })
    const knowledgeBase = await service.createKnowledgeBase('Limits')
    await expect(service.importFile(knowledgeBase.id, oversized)).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE'
    })
    await service.importFile(knowledgeBase.id, first)
    await service.importFile(knowledgeBase.id, second)
    await expect(service.importFile(knowledgeBase.id, third)).rejects.toMatchObject({
      code: 'SOURCE_LIMIT'
    })

    const chunkLimited = new KnowledgeService({
      dataDir: join(directory, 'chunk-data'),
      authorizedRoot: documents,
      embeddingProvider: new TopicEmbeddingProvider(),
      limits: { chunkSize: 20, chunkOverlap: 5, maxChunks: 2 }
    })
    const chunkBase = await chunkLimited.createKnowledgeBase('Chunks')
    await writeFile(third, Array.from({ length: 20 }, (_, index) => `paragraph-${index}`).join('\n\n'))
    await expect(chunkLimited.importFile(chunkBase.id, third)).rejects.toMatchObject({
      code: 'CHUNK_LIMIT'
    })
  })

  it('keeps successful files and reports individual failures during a batch import', async () => {
    const directory = await makeTemporaryDirectory('kivo-batch-import-')
    const documents = join(directory, 'documents')
    await import('node:fs/promises').then(({ mkdir }) => mkdir(documents))
    const oversized = join(documents, 'too-large.txt')
    const valid = join(documents, 'valid.md')
    await Promise.all([
      writeFile(oversized, 'this file is too large'),
      writeFile(valid, 'apple')
    ])

    const service = new KnowledgeService({
      dataDir: join(directory, 'data'),
      authorizedRoot: documents,
      embeddingProvider: new TopicEmbeddingProvider(),
      limits: { maxFileBytes: 8 }
    })
    const knowledgeBase = await service.createKnowledgeBase('Batch')
    const result = await service.importFiles(knowledgeBase.id, [oversized, valid])

    expect(result.failures).toEqual([
      expect.objectContaining({ sourceName: 'too-large.txt', message: expect.stringContaining('8') })
    ])
    expect(result.knowledgeBase.sources).toEqual([
      expect.objectContaining({ name: 'valid.md', status: 'ready' })
    ])
    await expect(service.getKnowledgeBase(knowledgeBase.id)).resolves.toMatchObject({
      sources: [expect.objectContaining({ name: 'valid.md', status: 'ready' })]
    })
  })
})

describe('structured web parser', () => {
  it('extracts semantic blocks instead of splitting raw HTML strings', async () => {
    const parsed = await extractStructuredPage(`
      <html><head><title>Useful page</title></head><body>
        <nav>Menu text</nav><article><h1>Heading</h1><p>First <strong>paragraph</strong>.</p><ul><li>Item</li></ul></article>
      </body></html>`)
    expect(parsed.title).toBe('Useful page')
    expect(parsed.text).toContain('First paragraph.')
    expect(parsed.text).toContain('Item')
    expect(parsed.text).not.toContain('Menu text')
    expect(parsed.text).not.toContain('<strong>')
  })
})
