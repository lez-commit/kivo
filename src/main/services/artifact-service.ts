import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Artifact } from '../../shared/types'
import {
  artifactCreateSchema,
  artifactDeleteSchema,
  artifactUpdateSchema,
  idSchema
} from '../../shared/schemas'
import { assertValidSkillOutput } from '../../shared/skill-output'
import { AtomicJsonStore } from './atomic-json-store'

const artifactSchema = z.object({
  id: idSchema,
  title: z.string().min(1).max(120),
  content: z.string().max(500_000),
  skillId: z.string().max(80).optional(),
  sourceSessionId: idSchema.optional(),
  createdAt: z.number(),
  updatedAt: z.number()
})
const artifactListSchema = z.array(artifactSchema)

export interface ArtifactServiceOptions {
  filePath?: string
  store?: AtomicJsonStore<Artifact[]>
  now?: () => number
  createId?: () => string
}

export class ArtifactService {
  private readonly store: AtomicJsonStore<Artifact[]>
  private readonly now: () => number
  private readonly createId: () => string

  constructor(options: string | ArtifactServiceOptions) {
    const normalized = typeof options === 'string' ? { filePath: options } : options
    if (!normalized.store && !normalized.filePath) {
      throw new Error('ArtifactService 需要 filePath 或 store')
    }
    this.store =
      normalized.store ??
      new AtomicJsonStore<Artifact[]>(normalized.filePath as string, {
        defaultValue: [],
        parse: (value) => artifactListSchema.parse(value) as Artifact[]
      })
    this.now = normalized.now ?? Date.now
    this.createId = normalized.createId ?? randomUUID
  }

  async list(): Promise<Artifact[]> {
    const artifacts = await this.store.read()
    return artifacts.sort((left, right) => right.updatedAt - left.updatedAt)
  }

  async get(id: string): Promise<Artifact | undefined> {
    const artifactId = idSchema.parse(id)
    return (await this.store.read()).find((artifact) => artifact.id === artifactId)
  }

  async create(input: unknown): Promise<Artifact> {
    const parsed = artifactCreateSchema.parse(input)
    assertValidSkillOutput(parsed.skillId, parsed.content)
    const now = this.now()
    const artifact: Artifact = {
      id: idSchema.parse(this.createId()),
      ...parsed,
      createdAt: now,
      updatedAt: now
    }
    await this.store.update((artifacts) => {
      artifacts.push(artifact)
    })
    return structuredClone(artifact)
  }

  async update(input: unknown): Promise<Artifact> {
    const { id, ...patch } = artifactUpdateSchema.parse(input)
    let updated: Artifact | undefined
    await this.store.update((artifacts) => {
      const artifact = artifacts.find((item) => item.id === id)
      if (!artifact) throw new Error('成果不存在')
      Object.assign(artifact, patch, { updatedAt: this.now() })
      updated = artifactSchema.parse(artifact) as Artifact
    })
    return structuredClone(updated as Artifact)
  }

  async delete(input: { id: string } | string): Promise<boolean> {
    const { id } = artifactDeleteSchema.parse(typeof input === 'string' ? { id: input } : input)
    let deleted = false
    await this.store.update((artifacts) => {
      const index = artifacts.findIndex((artifact) => artifact.id === id)
      if (index >= 0) {
        artifacts.splice(index, 1)
        deleted = true
      }
    })
    return deleted
  }
}
