import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ArtifactService } from '../src/main/services/artifact-service'
import { ChatService } from '../src/main/services/chat-service'
import { MockProvider } from '../src/main/services/provider'
import { SessionService } from '../src/main/services/session-service'
import { BUILTIN_SKILLS } from '../src/shared/skills'
import type { ChatStreamEvent, Citation, SkillDefinition } from '../src/shared/types'

const temporaryDirectories: string[] = []

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'kivo-skills-'))
  temporaryDirectories.push(directory)
  return directory
}

function validSkillMarkdown(skill: SkillDefinition): string {
  return skill.outputSections
    .map((section) => `## ${section}\n\n${section}的结构化测试内容。`)
    .join('\n\n')
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  )
})

describe('built-in Skill generation and artifact flow', () => {
  it.each(BUILTIN_SKILLS)('validates and saves $name output', async (skill) => {
    const directory = await createTemporaryDirectory()
    const knowledgeBaseId = crypto.randomUUID()
    const needsKnowledge = skill.id === 'find-answer'
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const session = await sessions.create({
      mode: needsKnowledge ? 'knowledge' : 'chat',
      knowledgeBaseId: needsKnowledge ? knowledgeBaseId : undefined
    })
    const citation: Citation = {
      id: crypto.randomUUID(),
      sourceName: 'skill-source.md',
      sourceType: 'file',
      snippet: '用于验证快捷任务的资料片段。',
      score: 0.92,
      chunkIndex: 0
    }
    const chat = new ChatService({
      sessions,
      provider: new MockProvider({ response: validSkillMarkdown(skill), delayMs: 0 }),
      knowledge: {
        retrieve: async () => ({ context: '结构化资料上下文', citations: [citation] })
      }
    })

    const answer = await chat.send({
      requestId: crypto.randomUUID(),
      sessionId: session.id,
      content: `执行${skill.name}`,
      mode: needsKnowledge ? 'knowledge' : 'chat',
      knowledgeBaseId: needsKnowledge ? knowledgeBaseId : undefined,
      skillId: skill.id
    })

    expect(answer).toMatchObject({ status: 'complete', skillId: skill.id })
    for (const section of skill.outputSections) expect(answer.content).toContain(`## ${section}`)
    if (needsKnowledge) expect(answer.citations).toEqual([citation])

    const artifacts = new ArtifactService(join(directory, 'artifacts.json'))
    const artifact = await artifacts.create({
      title: skill.name,
      content: answer.content,
      skillId: skill.id,
      sourceSessionId: session.id
    })

    expect(artifact).toMatchObject({ title: skill.name, skillId: skill.id, content: answer.content })
    expect(await artifacts.list()).toEqual([artifact])
  })

  it('returns a scoped generation error when a Skill section is missing', async () => {
    const directory = await createTemporaryDirectory()
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const session = await sessions.create({ mode: 'chat' })
    const skill = BUILTIN_SKILLS.find((item) => item.id === 'study-notes')!
    const invalidContent = skill.outputSections
      .filter((section) => section !== '自测问题')
      .map((section) => `## ${section}\n\n测试内容。`)
      .join('\n\n')
    const events: ChatStreamEvent[] = []
    const chat = new ChatService({
      sessions,
      provider: new MockProvider({ response: invalidContent, delayMs: 0 })
    })

    await expect(chat.send({
      requestId: crypto.randomUUID(),
      sessionId: session.id,
      content: '生成笔记',
      mode: 'chat',
      skillId: skill.id
    }, (event) => events.push(event))).rejects.toThrow('缺少章节：自测问题')

    expect(events.at(-1)).toMatchObject({ type: 'error', error: expect.stringContaining('自测问题') })
    expect(chat.getActiveRequests()).toEqual([])
    expect((await sessions.require(session.id)).messages.at(-1)).toMatchObject({
      role: 'assistant',
      content: invalidContent,
      status: 'error'
    })
  })

  it('rejects invalid Skill content before creating an artifact', async () => {
    const directory = await createTemporaryDirectory()
    const artifacts = new ArtifactService(join(directory, 'artifacts.json'))

    await expect(artifacts.create({
      title: '不完整会议纪要',
      content: '## 讨论要点\n\n只有一个章节。',
      skillId: 'meeting-minutes'
    })).rejects.toThrow('会议概览、决策、行动项、待确认')
    expect(await artifacts.list()).toEqual([])
  })

  it.each([
    { mode: 'knowledge' as const, skillId: undefined },
    { mode: 'chat' as const, skillId: 'find-answer' as const }
  ])('rejects knowledge-bound requests without a selected knowledge base', async ({ mode, skillId }) => {
    const directory = await createTemporaryDirectory()
    const sessions = new SessionService(join(directory, 'sessions.json'))
    const session = await sessions.create({ mode })
    const events: ChatStreamEvent[] = []
    const chat = new ChatService({ sessions, provider: new MockProvider({ delayMs: 0 }) })

    await expect(chat.send({
      requestId: crypto.randomUUID(),
      sessionId: session.id,
      content: '查找资料',
      mode,
      skillId
    }, (event) => events.push(event))).rejects.toThrow('资料问答需要先选择知识库')

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', error: '资料问答需要先选择知识库' })
    ])
    expect(chat.getActiveRequests()).toEqual([])
    expect((await sessions.require(session.id)).messages).toEqual([])
  })
})
