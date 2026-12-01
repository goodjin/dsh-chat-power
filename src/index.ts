/**
 * DSH 会话区增强 — 浏览器半边。
 *
 * 通用会话区功能，与跑哪种 agent 无关：
 * - 会话头部右端的「短会话 ID + 复制」（本包独有）；
 * - Mermaid 图渲染（扫 DOM 的 ```mermaid 代码块，画成 SVG，可切「图表 / 源码」）；
 *   运行时经宿主半边 `/chat-power/mermaid.js` 按需懒加载，不内联进客户端包；
 * - 答案卡片、会话尾部文件阅读区（`conversation-surfaces.tsx`）。
 *
 * 历史上这些曾在 `@goodjin2/dsh-acp-agent` 的浏览器半边实现，2026-11 迁回本包。
 * ACP 专属的进程段渲染仍留在 acp-agent，经座位 `conversation.chat.node.acp-segment-renderer`
 * 接进本包的 `assistant-step` 包装（见 conversation-surfaces.tsx 的说明）。
 */

import { registerComposerHeader } from './composer-header.tsx'
import { registerLinkSettings } from './link-settings.tsx'
import { registerConversationTools } from './conversation-tools.tsx'
import { registerSidebarFilesTab } from './sidebar-files-tab.tsx'
import { startMermaidDiagrams } from './mermaid.ts'
import { injectTablePadCss } from './table-pad.ts'
import { injectUiThemeCss } from './ui-theme.ts'
import { installAnswerFrame } from './answer-frame.ts'
import { editAnswerCopy, answerText, answerTurnTitle, answerTurnUsage, answerTurnEnded, type AnswerSource } from './answer-edit.ts'
import { createMarkdownTurnReaders } from './markdown-turn-sources.ts'
import { registerSelectionToolbar } from './selection-toolbar.tsx'
import { startMultiSelectPanel } from './selection-actions.ts'
import { registerConversationSurfaces } from './conversation-surfaces.tsx'
import { registerExpandEditor, injectComposerSizeCss } from './expand-editor.tsx'
import { fallbackT } from './locales.ts'
import { registerModelLabel } from './model-label.tsx'

/** Loader 行与诊断里看到的插件名。 */
export const name = 'dsh-chat-power'

/**
 * 依赖：插槽表、locale 注册中心（文案）、remote 服务（文件阅读区读 workspaceFiles /
 * session / workspace），以及右侧栏的 `sidebarRight`（工具标签的宿主服务）。缺任一，对应功能
 * 安静退回，不拖累其它。
 *
 * `sidebarRight` 必须声明：工具适配器在 apply 里就要读它的 openTabs 订阅；
 * 不声明的话会抢在它注册之前启动，拿到 undefined 直接抛错（2026-11-05 现场：
 * 桌面版启动时把整条 entry 弄成 failed）。
 *
 * remote 的每个子命名空间都要单独声明：cordis 的 traceable 代理把
 * `remote.workspace` 解析成 `ctx['remote.workspace']`，未声明就**抛错**而非
 * 返回 undefined（2026-11-17 现场：编辑回答 → 创建新会话，读 workspace 继承
 * 工作区时整条发送失败）。见 tests/remote-inject-gate.spec.ts。
 *
 * `resources` 是官方客户端资源服务（docs/official/reference/subsystems/client-resources.md，
 * 官方示例 `inject = ['resources', 'remote']`）：预览通道用它把 `dsh-resource://file/`
 * 地址钉在预览标签的生命周期上——与宿主右侧栏同款（ui-sidebar-right 的
 * inject 同样含 'resources'，tab 存续期内 `ctx.resources.pin(address, signal)`）。
 * 本包预览正文渲染所依赖的宿主 documentpreview 模块自身也注入它，故凡预览能
 * 工作的环境必然已提供该服务。
 */
export const inject = ['slots', 'locale', 'remote', 'remote.session', 'remote.workspace', 'remote.workspaceFiles', 'sidebarRight', 'uiSession', 'sessions', 'conversation', 'uiConversation', 'uiWorkspace', 'resources'] as const

export interface PluginContext {
  logger(name: string): { info(message: string): void; warn(message: string): void }
  effect(callback: () => unknown, name?: string): unknown
  get(name: string): unknown
  slots: {
    inject(key: string, callback: () => unknown): unknown
    register(options: Record<string, unknown>, component: unknown): unknown
    entries(key: string): readonly { options: Record<string, unknown>; component: unknown }[]
    subscribe(key: string, fn: () => void): () => void
  }
  locale?: {
    register?: (dictionaries: Record<string, unknown>) => void
  }
}

/** 日志：插件的 logger 找不到时退回 console，绝不因为日志把整条 entry 弄挂。 */
function safeLogger(ctx: PluginContext): { info(message: string): void; warn(message: string): void } {
  try {
    const logger = ctx.logger(name)
    if (typeof logger?.info === 'function' && typeof logger?.warn === 'function') return logger
  } catch {
    // 落下去，用 console
  }
  return {
    info: (message: string): void => { console.info(`[${name}] ${message}`) },
    warn: (message: string): void => { console.warn(`[${name}] ${message}`) },
  }
}

export function apply(ctx: PluginContext): void {
  const log = safeLogger(ctx)
  try { registerComposerHeader(ctx) } catch (error) {
    log.warn(`composer header: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    registerLinkSettings(ctx.slots)
  } catch (error: unknown) {
    log.warn(`link settings: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 会话区统一 UI 主题（按钮 / 面板 / 状态样式的一处注入）。最先注入，
    // 后续各表面注册后立即能取到同一套类名；失败只损失统一观感，不拖累功能。
    injectUiThemeCss()
  } catch (error: unknown) {
    log.warn(`ui theme: inject failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 右侧栏 files tab：接管内置 files kind（extension 优先级），正文画一棵
    // 复用会话区同款的懒加载文件树；点文件预览优先（会话主区域只读预览），
    // 行尾悬浮「编辑」钮才进编辑通道。
    registerSidebarFilesTab(ctx)
    log.info('sidebar files tab: registered')
  } catch (error: unknown) {
    log.warn(`sidebar files tab: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 只装饰原生回答；工作步骤折叠、节点和滚动都由宿主管理。
    const answerReaders = createMarkdownTurnReaders(() => ctx.get('remote'))
    const disposeAnswerFrame = installAnswerFrame(undefined, (sessionId, nodeKey) => {
      editAnswerCopy(ctx.get('uiConversation') as AnswerSource, answerReaders, sessionId, nodeKey)
    }, (sessionId, turn) => answerTurnTitle(ctx.get('uiConversation') as AnswerSource, sessionId, turn),
    async (sessionId, nodeKey) => {
      const text = answerText(ctx.get('uiConversation') as AnswerSource, sessionId, nodeKey)
      if (!navigator.clipboard?.writeText) throw new Error('当前环境无法访问剪贴板')
      await navigator.clipboard.writeText(text)
    }, (sessionId, turn) => answerTurnUsage(ctx.get('uiConversation') as AnswerSource, sessionId, turn),
    (sessionId, turn) => answerTurnEnded(ctx.get('uiConversation') as AnswerSource, sessionId, turn))
    ctx.effect(() => disposeAnswerFrame, 'dsh-chat-power: answer frame')
  } catch (error: unknown) {
    log.warn(`answer frame: start failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 会话区工具（标签条、文件树控件、本机文件卡）。整块失败只损失工具区，
    // 不能让整条 entry 变 failed——启动审计一旦判失败，整页都打不开。
    registerConversationTools(ctx)
  } catch (error: unknown) {
    log.warn(`conversation tools: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 宽表格末列右边距：官方样式清零了末列右 padding，宽表滚到最右时
    // 末格文字贴边；注入一条覆盖（只作用 md-table-wide 的滚动容器）。
    injectTablePadCss()
  } catch (error: unknown) {
    log.warn(`table pad: inject failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 会话选区工具栏：占住宿主文本交互座位 conversation.chat.text-interaction
    // 的 `quote` 位（顶替官方引用钮），弹出「引用 / 添加到会话 / 发送会话 / 编辑 /
    // 多选」。引用钮与官方同位同效；后四钮复用本包 store。发送走 remote。
    const slotHost = ctx.slots as Parameters<typeof registerSelectionToolbar>[0]
    const readers = createMarkdownTurnReaders(() => ctx.get('remote'))
    const disposeToolbar = registerSelectionToolbar(
      slotHost,
      fallbackT,
      (sessionId, text) => { void readers.sendToSession(sessionId, text) },
    )
    ctx.effect(() => disposeToolbar, 'dsh-chat-power: selection toolbar')
    log.info('selection toolbar: registered')
  } catch (error: unknown) {
    log.warn(`selection toolbar: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 输入框「大编辑区」：把宿主自带 composer 撑成半屏高（新会话默认大、居中偏下；
    // 普通会话输入框上方的向上箭头展开），大编辑区里回车换行、只有发送按钮才发送。
    // 不另起第二个编辑区——直接改造宿主 composer，草稿与发送都走宿主自己那条路。
    injectComposerSizeCss()
    const slotHost = ctx.slots as Parameters<typeof registerExpandEditor>[0]
    const disposeExpand = registerExpandEditor(slotHost, { t: fallbackT })
    ctx.effect(() => disposeExpand, 'dsh-chat-power: expand editor')
    log.info('expand editor: registered')
  } catch (error: unknown) {
    log.warn(`expand editor: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 多选收集面板：跨多次选择续存的浮动「已收集 N 段」面板，由 store 驱动。
    const disposePanel = startMultiSelectPanel({ t: fallbackT })
    ctx.effect(() => disposePanel, 'dsh-chat-power: multi-select panel')
    log.info('multi-select panel: started')
  } catch (error: unknown) {
    log.warn(`multi-select panel: start failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // Mermaid 扫 DOM 找代码块，不需要插槽；文案走 fallbackT（中文），
    // 与迁前在 acp-agent 里的行为一致。
    startMermaidDiagrams({ t: fallbackT, log: (message: string) => log.info(message) })
    log.info('mermaid: registered')
  } catch (error: unknown) {
    log.warn(`mermaid: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 答案卡片 + 会话尾部文件阅读区；顺带注册本包 locale 字典。
    registerConversationSurfaces(ctx)
    log.info('conversation surfaces: registered')
  } catch (error: unknown) {
    log.warn(`conversation surfaces: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 输入框上的模型名：provider 前缀 + 模型名。占官方声明的标签子座位
    // `conversation.input.model.label`，不替换座位本身（菜单仍是官方的）。
    // 从 acp-agent 搬来：那个插件退役后，没人占这个座位，界面只剩裸模型名。
    const disposeLabel = registerModelLabel(ctx.slots as Parameters<typeof registerModelLabel>[0])
    ctx.effect(() => disposeLabel, 'dsh-chat-power: model label')
    log.info('model label: registered')
  } catch (error: unknown) {
    log.warn(`model label: registration failed — ${error instanceof Error ? error.message : String(error)}`)
  }
}
