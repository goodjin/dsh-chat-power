/**
 * 编辑期间的工具区落点。
 *
 * 编辑卡（回答副本 / 选区 / 工作区文件）挂在**输入框上方**，所以打开编辑时
 * 工具区必须切回对话那一格（否则输入框被收起、卡片掉到输入框下面——
 * 见 conversation-tools.tsx 里 'chat-power:selection-edit-open' 的处理）。
 *
 * 但「切回对话」是打开时的一次性动作，关闭时没人还原：用户在工作区文件里
 * 点开一个文件编辑，关掉之后停在对话，工作区文件界面没了（2026-11-17 现场）。
 *
 * 这里记下「打开编辑前那一格」，关闭时还回去：
 * - 记的是**工具标签**（工作区文件 / 浏览器 / 终端…），对话本身不用记——
 *   打开时切到对话、关闭时回到对话，等于没动过；
 * - 记下的那一格若在编辑期间被关掉了，就不动当前激活（不回退到别的标签）。
 */
import type { ToolsState } from './tools-state.ts'

/**
 * 打开编辑前激活的那一格（工具标签 id）；没有工具标签时为 undefined。
 *
 * @param state - 标签状态。
 * @param sessionId - 会话 id。
 * @returns 工具标签 id；当前不是工具标签（或没有标签）时 undefined。
 */
export function editingViewOf(state: ToolsState, sessionId: string): string | undefined {
  const snapshot = state.get(sessionId)
  const active = snapshot.tabs.find(tab => tab.id === snapshot.active)
  return active !== undefined && active.kind !== 'chat' ? active.id : undefined
}

/**
 * 关闭编辑后把落点还回去：那一格还开着就选中它，否则保持当前激活不动。
 *
 * @param state - 标签状态。
 * @param sessionId - 会话 id。
 * @param viewId - {@link editingViewOf} 记下的标签 id；没有则什么都不做。
 */
export function restoreEditingView(state: ToolsState, sessionId: string, viewId: string | undefined): void {
  if (viewId === undefined) return
  const snapshot = state.get(sessionId)
  if (!snapshot.tabs.some(tab => tab.id === viewId)) return
  state.select(sessionId, viewId)
}

/**
 * `chat-power:selection-edit-open` 广播的落点判定。
 *
 * 这条广播有两个来源，落点必须分开：
 * - **选区编辑卡 / 回答副本 / 多选编辑**（selection-actions 的广播）：卡挂在
 *   输入框上方的浮层座位里，要求输入框在普通聊天位——所以活动标签是其它工具
 *   标签时切回对话。活动标签是对话时不用动。
 * - **工作区文件编辑**（openComposerEdit 打开 file-edit 事务时也广播同一条）：
 *   活动标签刚被 `toolsState.open` 置为那个 **file-edit** 标签，编辑卡经
 *   `TabbedEditSurface` 挂在 composer 的 overlay 座位上——composer 在工具标签
 *   激活时并不收起，编辑卡锚点成立。此时**绝不能**切回对话：切回会把 file-edit
 *   变成非活动标签，完整编辑卡塌成小草稿框（用户得再点一次才能进编辑）。
 *   判据就用「活动标签是不是 file-edit」：选区编辑只能从对话里发起（工具标签
 *   激活时聊天正文是收起的，选不中文字），所以「file-edit 活动 + 该广播」
 *   只可能是文件编辑自己。
 *
 * @param state - 标签状态。
 * @param sessionId - 会话 id。
 */
export function selectionEditLanding(state: ToolsState, sessionId: string): void {
  const snapshot = state.get(sessionId)
  const active = snapshot.tabs.find(tab => tab.id === snapshot.active)
  if (active === undefined || active.kind === 'chat' || active.kind === 'file-edit') return
  state.activateChat(sessionId)
}
