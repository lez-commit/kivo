import { BUILTIN_SKILLS } from './skills'
import type { SkillDefinition } from './types'

export interface SkillOutputValidation {
  ok: boolean
  missingSections: string[]
}

function normalizeHeading(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[*_`~]/g, '')
    .replace(/^(?:第\s*)?(?:\d+|[一二三四五六七八九十]+)(?:\s*[章节])?\s*[、.)）.：:\-]\s*/, '')
    .replace(/[\s：:]+$/g, '')
    .trim()
}

function extractMarkdownHeadings(content: string): string[] {
  const headings: string[] = []
  let fenceMarker: '`' | '~' | undefined

  for (const line of content.split(/\r?\n/)) {
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})/)
    if (fence) {
      const marker = fence[1]![0] as '`' | '~'
      fenceMarker = fenceMarker === marker ? undefined : fenceMarker ?? marker
      continue
    }
    if (fenceMarker) continue

    const heading = line.match(/^\s{0,3}#{1,6}[\t ]+(.+?)[\t ]*#*[\t ]*$/)
    if (heading) headings.push(normalizeHeading(heading[1]!))
  }

  return headings
}

function getBuiltinSkill(skillId: string | undefined): SkillDefinition | undefined {
  return BUILTIN_SKILLS.find((skill) => skill.id === skillId)
}

export function validateSkillOutput(skillId: string | undefined, content: string): SkillOutputValidation {
  const skill = getBuiltinSkill(skillId)
  if (!skill) return { ok: true, missingSections: [] }

  const headings = new Set(extractMarkdownHeadings(content))
  const missingSections = skill.outputSections.filter((section) => !headings.has(normalizeHeading(section)))
  return { ok: missingSections.length === 0, missingSections }
}

export function assertValidSkillOutput(skillId: string | undefined, content: string): void {
  const skill = getBuiltinSkill(skillId)
  if (!skill) return

  const result = validateSkillOutput(skill.id, content)
  if (!result.ok) {
    throw new Error(`快捷任务“${skill.name}”输出结构不完整，缺少章节：${result.missingSections.join('、')}。请重新生成。`)
  }
}
