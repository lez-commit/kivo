import type { SkillDefinition } from './types'

export const BUILTIN_SKILLS: SkillDefinition[] = [
  {
    id: 'find-answer',
    name: '从资料中查找答案',
    description: '基于你的知识库精准查找信息',
    version: '1.0.0',
    promptTemplate: '只根据已检索到的资料回答问题。若资料不足，请明确说明。每项关键结论都附来源编号。',
    outputSections: ['直接回答', '关键依据', '来源']
  },
  {
    id: 'summarize-document',
    name: '总结一份文档',
    description: '快速提炼要点并生成摘要',
    version: '1.0.0',
    promptTemplate: '对指定资料做忠实总结，区分核心结论、关键细节和待确认信息，不扩写原文没有的内容。',
    outputSections: ['一句话摘要', '核心要点', '关键数据', '待确认事项']
  },
  {
    id: 'meeting-minutes',
    name: '整理会议纪要',
    description: '提取关键信息并生成结构化纪要',
    version: '1.0.0',
    promptTemplate: '将输入整理为结构化会议纪要。不要虚构参会人、日期或负责人；缺失信息使用“待确认”。',
    outputSections: ['会议概览', '讨论要点', '决策', '行动项', '待确认']
  },
  {
    id: 'study-notes',
    name: '生成学习笔记',
    description: '针对主题生成系统化笔记',
    version: '1.0.0',
    promptTemplate: '围绕输入主题生成可复习的系统化学习笔记，包含概念、原理、例子和自测问题。',
    outputSections: ['学习目标', '核心概念', '原理与例子', '知识卡片', '自测问题']
  }
]

export function buildSkillSystemPrompt(skill: SkillDefinition): string {
  return [
    `快捷任务：${skill.name}（模板版本 ${skill.version}）`,
    skill.promptTemplate,
    `请严格使用以下结构输出：${skill.outputSections.join('、')}`,
    '每个章节都必须使用对应名称的 Markdown 二级标题（##），不得省略或改名。'
  ].join('\n')
}
