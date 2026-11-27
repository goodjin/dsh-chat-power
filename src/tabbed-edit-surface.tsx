/**
 * 多标签文件编辑：一个会话里同时开着的多个 `file-edit` 标签。
 *
 * 设计文档（docs/superpowers/specs/2026-11-27-multi-tab-file-edit-design.md）：
 *
 * 1. 订阅 toolsState，找出该会话所有 `kind === 'file-edit'` 的标签；
 * 2. 活动标签渲染 `ComposerEditSurface`（复用其挂载/卸载机制，绑宿主输入框）；
 * 3. 非活动标签渲染独立的 `TabbedDraftSurface`（持有 per-tab 文本域，不碰宿主输入框）。
 *
 * **核心约束**：宿主输入框只有一个（contenteditable），编辑草稿直接灌进去。
 * 多个文件不能同时「灌进」宿主输入框，所以活动标签接管它、非活动标签用自己
 * 的独立文本域维持草稿。
 *
 * **切换活动标签时的交换**：用户点击另一个 file-edit 标签 → toolsState 的
 * `active` 变化 → 本组件重渲染：旧活动标签的 `ComposerEditSurface` 卸载
 * （cleanup 调 `detachComposerEdit(oldTabId)`，宿主输入框还原成 backup），
 * 新活动标签的 `ComposerEditSurface` 挂载（effect 调 `attachComposerEdit(newTabId,
 * shell)`，把新标签草稿灌进宿主输入框）。React 协调在同一帧完成，中间状态
 * 用户看不见。
 *
 * 草稿存哪：统一提到 composer-edit-state 的 `entries.get(tabId).text`——
 * 非活动标签 `TabbedDraftSurface` 把文本域的变更写回 store，活动标签 attach
 * 时从 store 取。这样「非活动标签里改了草稿」不会因漏掉某个同步时机而丢失
 * （设计文档「替代方案」里明确不用「切换时交换宿主输入框」的原因）。
 */
import { useRef, useState, useSyncExternalStore } from 'react'
import { toolsState } from './tools-state.ts'
import { closeComposerEdit, composerEditAttached, composerEditText, getComposerEdit, performComposerEdit, setComposerEditNotice, setComposerEditText, subscribeComposerEdit, type EditShell } from './composer-edit-state.ts'
import { ComposerEditSurface } from './composer-edit.tsx'
import { fallbackT } from './locales.ts'
import { statusNoticeClass, uiButtonClass } from './ui-theme.ts'
import { IconCheckOutlineRegular, IconFolderOpenOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { copyTextToClipboard } from './send-actions.ts'
import './tabbed-edit-surface.module.css'

/** file-edit 标签的内容标识前缀（与 workspace-open.ts / file-tree-current.ts 一致）。 */
const EDIT_CONTENT_PREFIX = 'edit://'

/** 从 `edit://<编码路径>` 取工作区相对路径；不是文件标签标识时 undefined。 */
function pathOfEditTab(contentId: string): string | undefined {
  if (!contentId.startsWith(EDIT_CONTENT_PREFIX)) return undefined
  const path = contentId.slice(EDIT_CONTENT_PREFIX.length)
  return path === '' ? undefined : decodeURIComponent(path)
}

/**
 * 非活动编辑标签的独立文本域。
 *
 * 草稿存在 composer-edit-state 的 `entries.get(tabId).text`：文本域变更直接
 * 写回 store（`setComposerEditText`），活动标签 attach 时从 store 取——「非活动
 * 标签里改了草稿」不会丢。点击文本域 = 把这个标签激活（用户想继续编辑它）；
 * 「退出编辑」直接关标签（草稿已写回 store，重开同路径会恢复）。
 */
export function TabbedDraftSurface(props: { tabId: string; title: string; sessionId: string }) {
  const entry = useSyncExternalStore(subscribeComposerEdit, () => getComposerEdit(props.tabId), () => getComposerEdit(props.tabId))
  const [copied, setCopied] = useState(false)
  const [copyPending, setCopyPending] = useState(false)
  const copyState = useRef<{ generation: number; busy: boolean; timer?: ReturnType<typeof setTimeout> }>({ generation: 0, busy: false })
  const draft = entry?.text ?? ''
  const t = fallbackT
  const copyDraft = async (): Promise<void> => {
    const state = copyState.current
    if (state.busy) return
    const generation = state.generation
    state.busy = true
    clearTimeout(state.timer)
    setCopied(false)
    setCopyPending(true)
    try {
      const ok = await copyTextToClipboard(composerEditText(props.tabId))
      if (state.generation !== generation) return
      setComposerEditNotice(props.tabId, ok ? '' : '复制失败')
      setCopied(ok)
      if (ok) state.timer = setTimeout(() => setCopied(false), 1500)
    } catch {
      if (state.generation === generation) setComposerEditNotice(props.tabId, '复制失败')
    } finally {
      if (state.generation === generation) { state.busy = false; setCopyPending(false) }
    }
  }
  if (!entry) return null
  return <div className={statusNoticeClass} data-tabbed-draft="" data-tabbed-draft-tab-id={props.tabId} role="group" aria-label={props.title}>
    <header className="tabbed-draft__head">
      <span className="tabbed-draft__title" title={props.title}>{props.title}</span>
      <button type="button" className={uiButtonClass} data-compose-copy="" aria-label={copied ? '已复制' : t('compose.copy')} title={copied ? '已复制' : t('compose.copy')} disabled={copyPending}
        onClick={() => { copyDraft().catch(error => console.warn('[chat-power] tabbed draft copy:', error)) }}>
        {copied ? <IconCheckOutlineRegular size={15} /> : null}
      </button>
      <button type="button" className={uiButtonClass} data-tabbed-draft-close="" aria-label={t('markdownTurn.cancel')} title={t('markdownTurn.cancel')}
        onClick={() => closeComposerEdit(props.tabId, 'cancel')} />
    </header>
    <textarea className="tabbed-draft__area" data-tabbed-draft="" aria-label={props.title} value={draft}
      onChange={event => { setComposerEditText(props.tabId, event.target.value) }}
      onClick={() => toolsState.select(props.sessionId, props.tabId)} />
    {entry.notice && <p role="status" className={statusNoticeClass}>{entry.notice}</p>}
  </div>
}

/**
 * 该会话的所有 file-edit 标签：活动标签绑宿主输入框，非活动标签用独立文本域。
 *
 * @param sessionId - 会话 id。
 * @param shellOf - 取宿主输入框外壳（给活动标签 attach 用）。
 */
export function TabbedEditSurface({ sessionId, shellOf }: { sessionId: string; shellOf(id: string): EditShell | undefined }) {
  const s = useSyncExternalStore(toolsState.subscribe, () => toolsState.get(sessionId), () => toolsState.get(sessionId))
  const fileEditTabs = s.tabs.filter(tab => tab.kind === 'file-edit')
  const activeTabId = s.active
  return <>
    {fileEditTabs.map(tab => {
      const path = pathOfEditTab(tab.contentId)
      if (tab.id === activeTabId) {
        // 活动标签：复用 ComposerEditSurface 的挂载/卸载机制绑宿主输入框。
        // tab.params.path 是打开时 toolsState.open 存的工作区相对路径，
        // 与 contentId 里编码的相同，这里优先取 params（少一次解码）。
        const requestPath = typeof tab.params?.path === 'string' ? tab.params.path : path
        return <ComposerEditSurface key={tab.id} tabId={tab.id} sessionId={sessionId} shellOf={shellOf} path={requestPath} />
      }
      return <TabbedDraftSurface key={tab.id} tabId={tab.id} title={tab.title} sessionId={sessionId} />
    })}
  </>
}
