import { randomUUID } from 'node:crypto'
import { readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { assertReadableTextFile, getExistingRoot, resolveInsideRoot } from './security'

const workspaceRoot = process.env.KIVO_WORKSPACE_ROOT || process.cwd()
const notesRoot = process.env.KIVO_NOTES_ROOT || path.join(os.homedir(), '.kivo', 'artifacts')
const textExtensions = new Set(['.md', '.txt'])

async function listTextFiles(root: string, current: string, depth: number, maxDepth: number): Promise<string[]> {
  const entries = await readdir(current, { withFileTypes: true })
  const result: string[] = []
  for (const entry of entries) {
    const absolute = path.join(current, entry.name)
    const relative = path.relative(root, absolute)
    if (entry.isSymbolicLink()) {
      try {
        await resolveInsideRoot(root, relative)
      } catch {
        continue
      }
    }
    if (entry.isDirectory() && depth < maxDepth) {
      result.push(...(await listTextFiles(root, absolute, depth + 1, maxDepth)))
    } else if (entry.isFile() && textExtensions.has(path.extname(entry.name).toLowerCase())) {
      const size = (await stat(absolute)).size
      result.push(`${relative} (${size} bytes)`)
    }
    if (result.length >= 200) break
  }
  return result.slice(0, 200)
}

const server = new McpServer({ name: 'kivo-local-tools', version: '1.0.0' })

server.registerTool(
  'list_workspace_files',
  {
    description: '列出用户授权目录中的 Markdown 和文本文件',
    inputSchema: {
      relativePath: z.string().max(1000).default('.'),
      maxDepth: z.number().int().min(1).max(5).default(2)
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  async ({ relativePath, maxDepth }) => {
    const root = await getExistingRoot(workspaceRoot)
    const start = await resolveInsideRoot(root, relativePath)
    const files = await listTextFiles(root, start, 0, maxDepth)
    return { content: [{ type: 'text', text: JSON.stringify({ files }, null, 2) }] }
  }
)

server.registerTool(
  'read_text_file',
  {
    description: '读取用户授权目录中的一个 Markdown 或文本文件',
    inputSchema: { relativePath: z.string().min(1).max(1000) },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  async ({ relativePath }) => {
    const filePath = await assertReadableTextFile(workspaceRoot, relativePath)
    const content = await readFile(filePath, 'utf8')
    return { content: [{ type: 'text', text: content }] }
  }
)

server.registerTool(
  'save_note',
  {
    description: '将 Markdown 笔记保存到 Kivo 专用成果目录',
    inputSchema: {
      title: z.string().trim().min(1).max(120),
      content: z.string().max(500_000)
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  async ({ title, content }) => {
    const root = await getExistingRoot(notesRoot)
    const safeName = title
      .normalize('NFKC')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
      .replace(/\s+/g, '-')
      .slice(0, 80) || 'note'
    const fileName = `${Date.now()}-${safeName}.md`
    const target = path.join(root, fileName)
    const temp = path.join(root, `.${randomUUID()}.tmp`)
    await writeFile(temp, `# ${title}\n\n${content}\n`, { encoding: 'utf8', flag: 'wx' })
    await rename(temp, target)
    return { content: [{ type: 'text', text: JSON.stringify({ saved: true, fileName }) }] }
  }
)

server.registerTool(
  'get_system_info',
  {
    description: '读取不包含敏感信息的系统与应用版本',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  async () => ({
    content: [
      {
        type: 'text',
        text: JSON.stringify({ platform: os.platform(), architecture: os.arch(), release: os.release(), node: process.version, app: 'Kivo 0.1.0' })
      }
    ]
  })
)

const transport = new StdioServerTransport()
await server.connect(transport)

const shutdown = async (): Promise<void> => {
  await server.close()
  process.exit(0)
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
