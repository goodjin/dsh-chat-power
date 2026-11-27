/**
 * 「点文件 → 在会话区编辑卡打开」这条落点通道的共享实现。
 *
 * 会话区工具标签里那棵树（`LazyFileTree`）与右侧栏 files tab 的树是**两棵树**：
 * 它们各自渲染、各自持有展开状态。如果「点文件打开编辑卡」的逻辑在两处各写一份，
 * 两侧行为就会悄悄分叉（一处改了另一处没改），这正是「两份树不并存、行为一致」
 * 要避免的。所以这条通道只此一份，两个入口都调它。
 *
 * 通道本身不碰 `ctx.sidebarRight.openResource`（那会把右侧栏 tab 换成文档预览），
 * 也不 `replaceTab`——右侧栏那个 tab 始终是「树」，点文件只是去会话区开编辑卡。
 *
 * 多标签编辑（2026-11-27 起）：点文件**先开一个 file-edit 标签**（同路径已开则
 * 聚焦返回现有标签 id），再开该标签的编辑事务（`openComposerEdit({ tabId })`，
 * 不再被「请先完成当前编辑」挡住）。标签条由 toolsState 管，编辑事务由
 * composer-edit-state 按 tabId 管，两者经 `tab.id` 关联。
 */
import { readEntireWorkspaceText } from './workspace-text.ts'
import { openComposerEdit } from './composer-edit-state.ts'
import { saveWorkspaceText } from './workspace-save.ts'
import { fallbackT } from './locales.ts'
import type { MarkdownTurnReaders } from './markdown-turn-sources.ts'
import { toolsNotice } from './checked-files.ts'
import { toolsState } from './tools-state.ts'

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

/**
 * 读整篇（5 MB / 20000 行上限）→ 打开本机文件编辑卡。
 *
 * 编辑、复制、仅保存、发送到会话、发送到新会话、打开文件所在文件夹——编辑卡
 * 自带这些动作（`ComposerEditSurface` + `ComposeCard`），这里只负责把文件内容
 * 读进来、把写回/发送/显示三个口子递给它。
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
    })) { toolsNotice.set(sessionId, '该标签正在初始化，请稍后'); return }
    toolsNotice.clear(sessionId)
  }).catch(error => {
    toolsNotice.set(sessionId, `读取失败：${String(error)}`)
  })
}
