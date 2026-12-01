/**
 * 「点文件」两条落点通道的共享实现：**预览优先** + 显式编辑。
 *
 * 会话区工具标签里那棵树（`LazyFileTree`）与右侧栏 files tab 的树是**两棵树**：
 * 它们各自渲染、各自持有展开状态。如果「点文件」的落点逻辑在两处各写一份，
 * 两侧行为就会悄悄分叉（一处改了另一处没改），这正是「两份树不并存、行为一致」
 * 要避免的。所以两条通道都只此一份，所有入口都调它们：
 *
 * - **预览通道 `openWorkspaceFileForPreview`（默认）**：文件树行点击/键盘 Enter、
 *   回答内文档链接、轮尾改动文件卡、`chat-power:edit-workspace` 事件等
 *   **非显式编辑入口**都走它——在会话主区域开一个只读文档预览标签（`text` 档，
 *   与宿主 Document Preview 同一份渲染），不建 file-edit 标签、不碰输入框。
 *   资源钉住由装配方经 {@link setWorkspacePreviewPin} 接入（缺席时正文挂载后
 *   自会订阅资源，只是标签不可见期间不保活）。
 * - **编辑通道 `openWorkspaceFileForEdit`（显式）**：只有明确点击「编辑」
 *   （文件树悬浮编辑钮、预览中的编辑按钮等）才走它。多标签编辑（2026-11-27 起）：
 *   点编辑**先开一个 file-edit 标签**（同路径已开则聚焦返回现有标签 id），再开
 *   该标签的编辑事务（`openComposerEdit({ tabId })`，不再被「请先完成当前编辑」
 *   挡住）。标签条由 toolsState 管，编辑事务由 composer-edit-state 按 tabId 管，
 *   两者经 `tab.id` 关联。编辑事务挂 `onClose`：退出/发送后关掉 file-edit 标签，
 *   落点按打开顺序还回预览/来源标签（见 toolsState.close 的 landingTab）。
 *
 * 预览通道不碰 `ctx.sidebarRight.openResource`（那会把右侧栏 tab 换成文档预览）：
 * 预览落点固定是**会话主区域**的工具标签，右侧栏保持树不动（收起由入口自便）。
 */
import { readEntireWorkspaceText } from './workspace-text.ts'
import { openComposerEdit } from './composer-edit-state.ts'
import { saveWorkspaceText } from './workspace-save.ts'
import { fallbackT } from './locales.ts'
import type { MarkdownTurnReaders } from './markdown-turn-sources.ts'
import { toolsNotice } from './checked-files.ts'
import { toolsState } from './tools-state.ts'
import { sessionFileAddressOf } from './file-address.ts'

/** 共享面：列目录与会话读取要用的 remote、发送/新建会话与读整篇要用的 readers。 */
export interface WorkspaceOpenFace {
  /** 远程服务（取 workspaceFiles / session 等）。 */
  readonly remote: () => unknown
  /** Markdown 轮次读取器（读整篇、发送、新建会话、在本机显示）。 */
  readonly readers: MarkdownTurnReaders
}

/** 会话的工作目录（根路径显示用）；缺席时没有根路径。 */
export type SessionRootOf = (sessionId: string) => string | undefined

/** file-edit 标签的内容标识：路径按 URI 编码，解码见 file-tree-current.ts。 */
const EDIT_CONTENT_PREFIX = 'edit://'
const editContentOf = (path: string): string => `${EDIT_CONTENT_PREFIX}${encodeURIComponent(path)}`

/** 预览通道的资源钉住：把 `dsh-resource://file/` 资源流钉在预览标签的生命周期上。 */
export type WorkspacePreviewPin = (address: string, signal: AbortSignal) => unknown
/** 模块级钉住（装配方接入一次；本包其余模块经 toolsState 等单例共享状态，同款做法）。 */
let previewPin: WorkspacePreviewPin | undefined
/**
 * 接入（或清除）预览通道的资源钉住。由持有 `resources` 服务的装配方
 * （conversation-tools）在装配时调用；缺席或抛错都不影响预览本身。
 */
export function setWorkspacePreviewPin(pin: WorkspacePreviewPin | undefined): void {
  previewPin = pin
}

/**
 * 预览优先：在**会话主区域**打开（或聚焦）一个只读文档预览标签。
 *
 * 所有非显式编辑入口（文件树行点击/键盘 Enter、回答内文档链接、轮尾改动文件卡、
 * `chat-power:edit-workspace` 事件）都调这一份。不读文件、不建编辑事务、
 * 不碰输入框草稿——内容加载与翻页归宿主 Document Preview；同地址重复打开
 * 由 toolsState.open 去重并聚焦既有标签。
 *
 * @param sessionId - 会话 id（决定用哪个会话的工作区解析路径）。
 * @param path - 工作区相对路径。
 */
export function openWorkspaceFileForPreview(sessionId: string, path: string): void {
  if (sessionId === '' || path === '') return
  const address = sessionFileAddressOf(sessionId, path)
  const name = path.split('/').at(-1) ?? path
  const tab = toolsState.open(sessionId, 'text', name, address)
  const pin = previewPin
  if (pin !== undefined) {
    try { pin(address, tab.controller.signal) } catch { /* 钉不住不挡预览：正文挂载后自会订阅资源 */ }
  }
}

/**
 * 显式编辑入口的唯一共享编辑通道：读整篇（5 MB / 20000 行上限）→ 打开
 * file-edit 标签 + 本机文件编辑卡。
 *
 * 编辑、复制、仅保存、发送到会话、发送到新会话、打开文件所在文件夹——编辑卡
 * 自带这些动作（`ComposerEditSurface` + `ComposeCard`），这里只负责把文件内容
 * 读进来、把写回/发送/显示三个口子递给它，并挂 `onClose`：编辑事务结束
 * （退出/发送成功）时关掉 file-edit 标签，落点按打开顺序还回预览/来源标签。
 *
 * @param face - 共享面（remote + readers）。
 * @param sessionId - 会话 id。
 * @param path - 工作区相对路径。
 */
export function openWorkspaceFileForEdit(face: WorkspaceOpenFace, sessionId: string, path: string): void {
  const controller = new AbortController()
  void readEntireWorkspaceText(sessionId, path,
    offset => face.readers.readPage(sessionId, path, offset, controller.signal),
    controller.signal,
  ).then(text => {
    const name = path.split('/').at(-1) ?? path
    // 先开标签（同路径已开则聚焦，返回现有 tabId），再开编辑事务（按 tabId 去重，
    // 不再被「请先完成当前编辑」挡住——多标签编辑允许一个会话多个文件同时开着）。
    const tab = toolsState.open(sessionId, 'file-edit', name, editContentOf(path), { path })
    if (!openComposerEdit({ tabId: tab.id, sessionId, title: name, text, path,
      send: async (body, target) => {
        const destination = target === 'new' ? await face.readers.createSession({ inheritCwdFrom: sessionId }) : sessionId
        await face.readers.sendToSession(destination, `${fallbackT('markdownTurn.localFileHeader', { name })}\n\n${body}`)
      },
      save: body => saveWorkspaceText(sessionId, path, body),
      reveal: () => face.readers.revealFile(sessionId, path),
      // 编辑事务结束的落点（reason 由 composer-edit-state 传来）：
      // - `cancel`（用户退出）：关标签即可，落点按打开顺序还回预览/来源标签；
      // - `sent`（发送成功）：消息已进对话——**发往新会话时本会话的发送侦测
      //   不会触发**（新用户消息落在别的会话流里），所以这里先切回会话标签再关
      //   标签，保证「发送落会话」不依赖 send-watch；关掉的是非活动标签，
      //   active 保持会话不动。
      onClose: (reason) => {
        if (reason === 'sent') toolsState.activateChat(sessionId)
        toolsState.close(sessionId, tab.id)
      },
    })) { toolsNotice.set(sessionId, '该标签正在初始化，请稍后'); return }
    toolsNotice.clear(sessionId)
  }).catch(error => {
    toolsNotice.set(sessionId, `读取失败：${String(error)}`)
  })
}
