/**
 * 文件编辑事务：按「标签（tabId）」而非「会话」持有。
 *
 * 多标签编辑（2026-11-27 起）之前，一个会话同时只能编辑一个文件——编辑卡在
 * 「每会话单事务」上运行：`openComposerEdit` 用 sessionId 去重，`entries` /
 * `bindings` 都以 sessionId 为键。改成多标签后，每个 file-edit 标签是独立
 * 事务：标签 id（`toolsState` 开标签时生成）就是事务 id，宿主输入框同一时刻
 * 只被**活动标签**接管（`attachComposerEdit(tabId, shell)`），非活动标签用
 * 独立文本域维持草稿（见 tabbed-edit-surface.tsx）。
 *
 * 兼容性：`openComposerEdit` 仍接受旧的 `{ sessionId }` 形状——内部自动生成
 * 一个 tabId（`legacy-<sessionId>`），等所有调用方改完再删。
 */
import { editingViewOf, restoreEditingView } from './editing-view.ts'
import { toolsState } from './tools-state.ts'
import { currentEditingPath } from './current-editing-path.ts'
/** 旧 sessionId 调用方的兼容 tabId 前缀：每会话至多一条兼容事务。 */
export const LEGACY_TAB_PREFIX = 'legacy-'
/** 旧 sessionId 形状调用方的兼容事务 id（每会话至多一条）。 */
export const legacyTabIdOf = (sessionId: string): string => `${LEGACY_TAB_PREFIX}${sessionId}`
export interface EditShell {
  readonly draftSnapshot?: unknown
  readonly snapshot: { draft: string; phase: string; notice?: { level: string } }
  readonly state?: { subscribe(listener: () => void): () => void }
  setDraft(value: any): void
}
export interface ComposerEditRequest {
  sessionId?: string
  tabId?: string
  title: string
  text: string
  send(text: string, target: 'current' | 'new'): Promise<void>
  save?(text: string): Promise<void>
  reveal?(): Promise<void> | void
  /**
   * 编辑事务结束（退出/发送成功）时的回调。
   * @param reason - 关闭原因：`cancel` 用户主动退出；`sent` 发送成功/宿主收下草稿。
   */
  onClose?(reason: 'cancel' | 'sent'): void
  /** 工作区相对路径：打开时写入「当前编辑文件」共享状态，关闭时清除。 */
  path?: string
}
/** 内部统一形状：tabId 与 sessionId 都必带。 */
interface NormalizedEditRequest {
  sessionId: string
  tabId: string
  title: string
  text: string
  send(text: string, target: 'current' | 'new'): Promise<void>
  save?(text: string): Promise<void>
  reveal?(): Promise<void> | void
  onClose?(reason: 'cancel' | 'sent'): void
  path?: string
}
export interface ComposerEdit {
  request: NormalizedEditRequest
  text: string
  pending: boolean
  nativePending?: boolean
  notice: string
  /** 打开编辑前激活的工具标签（工作区文件 / 浏览器 / 终端…）：关闭时还回去。 */
  editingView?: string
  /** 所属会话：多标签下「切回对话」等按会话算。 */
  sessionId: string
}
const entries = new Map<string, ComposerEdit>()
const bindings = new Map<string, { shell: EditShell; backup: unknown; stop?: () => void }>()
/** 每会话当前活动的编辑标签 id；没有活动标签（或活动标签不是编辑事务）为 undefined。 */
const activeTabs = new Map<string, string>()
const listeners = new Set<() => void>()
const publish = () => { for (const listener of listeners) listener() }
export const subscribeComposerEdit = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const getComposerEdit = (id: string) => entries.get(id)
/** 某会话当前活动的编辑事务 id（没有为 undefined）。 */
export const activeComposerEditOf = (sessionId: string): string | undefined => {
  const tabId = activeTabs.get(sessionId)
  return tabId !== undefined && entries.has(tabId) ? tabId : undefined
}
function patch(id: string, update: Partial<ComposerEdit>) {
  const entry = entries.get(id)
  if (entry) { entries.set(id, { ...entry, ...update }); publish() }
}
/** 兼容旧调用方：只有 sessionId 时自动生成 tabId（每会话至多一条兼容事务）。 */
function normalizeRequest(request: ComposerEditRequest): NormalizedEditRequest {
  if (request.tabId !== undefined) {
    const sessionId = request.sessionId ?? ''
    return { ...request, sessionId, tabId: request.tabId }
  }
  const sessionId = request.sessionId ?? ''
  return { ...request, sessionId, tabId: legacyTabIdOf(sessionId) }
}
/** 活动标签 = 当前活动的编辑事务（没有则 undefined）。 */
function activeTabId(sessionId: string): string | undefined {
  const tabId = activeTabs.get(sessionId)
  if (tabId !== undefined && entries.has(tabId)) return tabId
  return undefined
}
/** 打开编辑会切回对话那一格（编辑卡挂在输入框上方）；先记住切走前的那一格，
 * 关闭时还回去——否则在工作区文件里打开编辑、关掉后停在对话。 */
export function openComposerEdit(request: ComposerEditRequest): boolean {
  const normalized = normalizeRequest(request)
  if (entries.has(normalized.tabId)) return false
  const editingView = editingViewOf(toolsState, normalized.sessionId)
  entries.set(normalized.tabId, { request: normalized, text: normalized.text, pending: false, notice: '', editingView, sessionId: normalized.sessionId })
  activeTabs.set(normalized.sessionId, normalized.tabId)
  currentEditingPath.set(normalized.sessionId, normalized.tabId, normalized.path)
  publish()
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('chat-power:selection-edit-open', { detail: { sessionId: normalized.sessionId } }))
  return true
}
/** Suspend on navigation and restore the original semantic draft, retaining the edit. */
export function detachComposerEdit(id: string): void {
  const binding = bindings.get(id)
  if (!binding || entries.get(id)?.nativePending) return
  const text = binding.shell.snapshot.draft
  binding.stop?.()
  binding.shell.setDraft(binding.backup)
  bindings.delete(id)
  patch(id, { text })
}
export function attachComposerEdit(id: string, shell: EditShell): void {
  if (bindings.has(id)) return
  const entry = entries.get(id)
  if (!entry) return
  if (shell.snapshot.phase !== 'plain' && shell.snapshot.phase !== 'claimed') throw new Error('输入框正在处理请求，请稍后重试')
  // Do not pretend a text projection can restore semantic chips on older hosts.
  if (shell.draftSnapshot === undefined && shell.snapshot.draft !== '') throw new Error('当前宿主不支持完整草稿恢复，请先处理输入框中的草稿')
  const backup = structuredClone(shell.draftSnapshot ?? '')
  try { shell.setDraft(entry.text) } catch (error) {
    shell.setDraft(backup)
    throw error
  }
  const binding: { shell: EditShell; backup: unknown; stop?: () => void } = { shell, backup }
  bindings.set(id, binding)
  // 绑定成功即成为活动标签：宿主输入框被它接管。
  activeTabs.set(entry.sessionId, id)
  let sending = false
  binding.stop = shell.state?.subscribe(() => {
    const snapshot = shell.snapshot
    const busy = !['plain', 'claimed'].includes(snapshot.phase)
    if (busy) {
      if (!sending) { sending = true; patch(id, { nativePending: true }) }
      return
    }
    if (!sending) return
    sending = false
    patch(id, { nativePending: false })
    // The host keeps the draft on failure and consumes it after an accepted send.
    // Defer restoration until the host finishes its submission transaction.
    if (snapshot.draft === '' && snapshot.notice?.level !== 'error') queueMicrotask(() => {
      // 宿主收下了草稿（已发送）：落点留在对话，不还原工具区那一格。
      if (bindings.get(id) === binding && shell.snapshot.draft === '') closeComposerEdit(id, 'sent')
    })
  })
  patch(id, {})
}
/**
 * 关掉编辑。
 *
 * @param id - 标签 id（旧调用方传 sessionId 时按兼容规则解析到兼容事务）。
 * @param reason 关闭原因：`cancel` 是用户主动退出编辑（把工具区落点还回去），
 *   `sent` 是发送成功/宿主收下了草稿（消息进了对话，落点留在对话）。
 */
export function closeComposerEdit(id: string, reason: 'cancel' | 'sent' = 'cancel'): void {
  const entry = entries.get(id)
  if (!entry || entry.pending || entry.nativePending) return
  const sessionId = entry.sessionId
  try { detachComposerEdit(id) } catch (error) {
    patch(id, { notice: `恢复原草稿失败，请重试：${String(error)}` })
    return
  }
  entries.delete(id)
  currentEditingPath.set(sessionId, id, undefined)
  // 活动标签被关掉时，活动编辑事务指针让给同会话剩下的另一条（没有则清掉）。
  if (activeTabId(sessionId) === id) activeTabs.delete(sessionId)
  publish()
  try { entry.request.onClose?.(reason) } catch (error) { console.warn('[chat-power] editor close:', error) }
  // 主动退出编辑：回到打开前的那一格（工作区文件等），别停在对话。
  if (reason === 'cancel') restoreEditingView(toolsState, sessionId, entry.editingView)
}
export function composerEditText(id: string): string {
  return bindings.get(id)?.shell.snapshot.draft ?? entries.get(id)?.text ?? ''
}
/** 写回草稿（非活动标签的独立文本域用）：只改 text、不动 pending。 */
export function setComposerEditText(id: string, text: string): void {
  const entry = entries.get(id)
  if (entry && entry.text !== text) patch(id, { text })
}
export function setComposerEditNotice(id: string, notice: string) { patch(id, { notice }) }
export async function performComposerEdit(id: string, action: 'current' | 'new' | 'save' | 'reveal'): Promise<void> {
  const entry = entries.get(id)
  if (!entry || entry.pending || entry.nativePending || !bindings.has(id)) return
  try {
    const text = bindings.get(id)!.shell.snapshot.draft
    if ((action === 'current' || action === 'new') && text.trim() === '') return
    patch(id, { pending: true, notice: '' })
    if (action === 'save') {
      if (!entry.request.save) throw new Error('此内容无法写回文件')
      // Lexical uses LF internally. Preserve the original file's CRLF convention.
      const fileText = /\r\n/.test(entry.request.text) && !/(?<!\r)\n/.test(entry.request.text) ? text.replace(/\r?\n/g, '\r\n') : text
      await entry.request.save(fileText)
    } else if (action === 'reveal') await entry.request.reveal?.()
    else await entry.request.send(text, action)
    patch(id, { pending: false, notice: action === 'save' ? '已保存' : '' })
    // 发送成功：消息进了对话，落点留在对话，不还原工具区那一格。
    if (action === 'current' || action === 'new') closeComposerEdit(id, 'sent')
  } catch (error) {
    patch(id, { pending: false, notice: `操作失败：${error instanceof Error ? error.message : String(error)}` })
  }
}

export const composerEditAttached = (id: string): boolean => bindings.has(id)
