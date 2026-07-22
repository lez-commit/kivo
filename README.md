# Kivo

Kivo 是 DeskMind 项目的桌面产品形态，一个本地优先的个人 AI 工作台。最新视觉稿使用 **Kivo** 品牌名，代码目录仍保留 `deskmind`。

核心工作流：导入文件或网页，基于资料进行带来源回答，使用快捷任务生成结构化内容，通过本地 MCP 调用受控工具，再把结果保存到成果库。

## 当前能力

- 欢迎页、工作台空状态、正式对话状态，以及可折叠侧边栏和主题切换
- 流式多轮聊天、停止生成、重新生成、Markdown/代码块和会话持久化
- Chat 与 Embedding 独立配置；API Key 只在主进程通过 Electron `safeStorage` 加密
- `.md`、`.txt` 和公开 `http/https` 网页知识库，Top 4 检索与结构化来源
- 查找答案、文档总结、会议纪要、学习笔记四个固定快捷任务
- 成果查看、编辑、复制、删除和 Markdown 导出
- 内置 stdio MCP Server：列出文件、读取文本、保存笔记和系统信息
- 写入工具执行前确认，工具最多运行 6 轮；没有 API Key 时使用本地演示 Provider
- Web Beta 支持访客自带 DeepSeek 或阿里云百炼 Key 进行真实流式聊天

## 环境要求

- Node.js `>= 20.18`
- pnpm `11.10.0`
- macOS 或 Windows。当前打包检查在 Apple Silicon macOS 上执行。

```bash
pnpm install --frozen-lockfile
```

## 运行

完整 Electron 应用：

```bash
pnpm dev
```

Web Beta：

```bash
pnpm dev:web
```

打开“设置”，填写聊天 Base URL、模型名称和 API Key 后即可连接真实模型。Web 端目前仅允许以下 OpenAI-compatible 接口：

- DeepSeek：`https://api.deepseek.com` 或 `https://api.deepseek.com/v1`
- 阿里云百炼：`https://dashscope.aliyuncs.com/compatible-mode/v1`

Web API Key 只保留在当前页面内存，刷新或关闭页面后清除，不会写入 `localStorage`、Git 或 Kivo 服务端。会话和成果仍保存在访客浏览器的 `localStorage`。浏览器无法提供 Electron `safeStorage` 同等级保护，页面运行期间浏览器扩展和开发者工具仍可能访问密钥。

Web Beta 当前提供真实流式聊天、停止生成、会话管理、三个无需知识库的快捷任务和本地成果；文件/网页知识库、Embedding、本地 MCP、系统信息和授权目录仍是 Electron App 能力。

Web 生产构建与本地预览：

```bash
pnpm build:web
pnpm preview:web
```

静态产物写入 `dist-web/`。推送 `main` 后，[GitHub Pages workflow](.github/workflows/deploy-pages.yml) 会自动构建并发布 Web Beta。

## 资源使用策略

- macOS 关闭最后一个 Kivo 窗口时会退出应用并释放主进程、GPU、网络和 MCP 资源。
- 内置 MCP Server 不在首页启动；首次进入工具页、运行工具模式或实际调用工具时才连接。
- LangChain、真实 Chat/Embedding Provider、网页解析和文本切分均按需加载；无 Key 演示模式与首页不会预加载这些模块。
- Conversation、知识库、设置、快捷任务、成果库和工具页使用路由级代码拆分，首屏只加载工作台必要代码。

## 验证与构建

```bash
pnpm typecheck
pnpm test
pnpm build
```

一次执行完整静态检查、测试和构建：

```bash
pnpm verify
```

构建输出位于 `out/`：

- `out/main/index.js`：Electron 主进程
- `out/main/mcp-server.js`：内置 MCP Server
- `out/preload/index.cjs`：沙箱兼容的安全 preload bridge
- `out/renderer/`：React Renderer

独立 Web 产物位于 `dist-web/`，不依赖 Electron 主进程。

## 打包

当前 macOS 架构的 `.app` 目录包：

```bash
pnpm pack:mac
```

该命令会先执行 `pnpm build`，关闭证书自动发现，再生成 `release/mac-arm64/Kivo.app`（Apple Silicon）或当前机器对应架构的目录包；它不会生成 DMG，也不会上传产物。当前 Apple Silicon macOS 环境已完成目录打包和隔离用户目录下的启动冒烟检查。包内已确认包含主进程、`index.cjs` preload、Renderer、生产依赖，并将 `out/main/mcp-server.js` 解包到 `app.asar.unpacked` 供内置 stdio Server 启动。

Windows x64 NSIS 安装包配置：

```bash
pnpm pack:win
```

产物写入 `release/`。Windows 目标固定为 x64 NSIS，配置为按用户安装、可选择安装目录、创建桌面与开始菜单快捷方式，并保留卸载后的本地用户数据。electron-builder 已在本机加载并校验这份配置，但 Windows 安装包尚未构建，也未在 Windows 实机验证。

项目没有配置开发者证书、macOS 公证或 Windows 代码签名。本次 macOS 目录包确认未签名、未公证，并使用 Electron 默认应用图标；直接分发前需要补充正式 `.icns`/`.ico` 图标、签名与发布流程。未签名的 macOS 应用可能被 Gatekeeper 提示。

## 当前发布验证

2026-07-21 至 2026-07-22 在 Apple Silicon macOS 上完成：

- `pnpm verify` 通过：TypeScript 类型检查成功，Vitest 30 个测试文件、170 项测试全部成功；Electron 与独立 Web 生产构建均成功。
- 长对话滚动 QA 通过：使用 `ResizeObserver` 修复消息布局增高后的底部跟随，最终测得底部距离为 `0`；用户主动向上滚动时不会被强制拉回。证据见 [`screenshots/qa-conversation-scroll-layout-final.png`](screenshots/qa-conversation-scroll-layout-final.png)。
- `pnpm pack:mac` 通过，生成 `release/mac-arm64/Kivo.app`；当前目录包约 299 MB，`app.asar` 约 51.1 MB。
- 打包应用使用隔离用户目录验证启动；首页空闲时不会创建 MCP 子进程，进入工具能力后才按需连接，关闭最后窗口后应用退出。
- Renderer 首屏 JavaScript 从约 1.11 MB 降至约 677 KB；Markdown 与六个功能页面拆为本地按需 Chunk。
- 本机一次冷启动采样中，首页四个 Electron 进程的物理 footprint 合计约 268 MB；进入工具页后按需 MCP 子进程约 32 MB。关闭最后窗口后复查无 Kivo 遗留进程。该数值会随 macOS、窗口尺寸和 GPU 缓冲波动。
- Windows x64 NSIS 配置已完成静态校验，但未在 Windows 上构建、安装或卸载验证。

`out/` 和 `release/` 都在 `.gitignore` 中，构建与打包产物不会进入 Git。

## 配置模型

Electron App 中打开“设置”，分别填写聊天模型和 Embedding 模型的 Base URL、模型名称与 API Key。两者可以使用同一个服务，但应用不会假设聊天服务一定支持 Embedding。

- 未配置聊天 Key：对话和工具流程使用本地演示 Provider，应用仍可完整浏览。
- 未配置 Embedding Key：知识库使用本地确定性向量，便于离线体验。
- 配置真实服务后：分别点击两处“测试连接”，确认 Chat 和 Embedding 均可用。

API Key 明文不会返回 Renderer，也不会写入日志。清空 Key 输入并保存会删除对应密钥。

## 本地数据与权限

会话、知识库、向量、成果和设置保存在 Electron 的 `userData` 目录。读取工具只能访问用户在设置中授权的目录；`save_note` 只能写入应用专用的成果目录。资料和工具结果不会自动上传，调用外部模型与导入公开网页时除外。

网页导入仅允许公开 `http/https` 地址，并拒绝本机、内网和危险重定向。单文件限制为 2 MB，每个知识库最多 20 个文件，总 Chunk 不超过 5000。PDF 和远程 MCP 不在当前 MVP 范围。

## 项目结构

```text
src/
  main/          主进程、IPC、持久化、知识库、Agent 与 MCP 客户端
  mcp-server/    打包内置的本地 stdio MCP Server
  preload/       contextBridge 白名单 API
  renderer/      React、CSS Modules、Zustand 界面
  shared/        跨进程类型、Zod Schema 和快捷任务定义
tests/           核心服务、安全边界、知识库与 Agent 测试
```

详细演示步骤见 [docs/DEMO.md](docs/DEMO.md)。
