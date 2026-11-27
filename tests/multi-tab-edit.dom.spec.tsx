// @vitest-environment jsdom
/**
 * 多标签文件编辑（2026-11-27 起）的真实 DOM 回归。
 *
 * 钉住验收要点：
 * 1. 打开一个文件 → 新开一个 file-edit 标签，编辑卡在中栏打开（活动标签接管宿主输入框）；
 * 2. 再开另一个文件 → 新开一个独立标签，不被「请先完成当前编辑」挡住，第一个标签的草稿原样保留；
 * 3. 切换标签 → 各显示各的草稿（活动标签用宿主输入框，非活动标签用独立文本域）；
 * 4. 每个标签独立「仅保存 / 发送到会话 / 发送到新会话」；
 * 5. 标签条有 file-edit 标签，可关闭、草稿记忆；
 * 6. 树高亮随活动标签变化。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement, Fragment } from 'react'
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  IconFolderOpenOutlineRegular: () => null, IconCheckOutlineRegular: () => null,
  IconCloseOutlineRegular: () => null, IconCopyOutlineRegular: () => null,
  IconNewChatOutlineRegular: () => null, IconSendOutlineRegular: () => null,
}))
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { ComposerEditSurface } from '../src/composer-edit.tsx'
import { TabbedEditSurface } from '../src/tabbed-edit-surface.tsx'
import { closeComposerEdit, getComposerEdit, openComposerEdit } from '../src/composer-edit-state.ts'
import { toolsState } from '../src/tools-state.ts'
import { currentEditingPath } from '../src/current-editing-path.ts'

/** 造一个假宿主输入框外壳：setDraft 写到真实输入框（与 selection-edit-layout 同款）。 */
function hostShell(realInput: HTMLElement) {
  let draft = { text: '原草稿', references: [] as unknown[] }
  realInput.textContent = draft.text
  return {
    get draftSnapshot() { return draft },
    get snapshot() { return { draft: draft.text, phase: 'plain' } },
    setDraft(value: any) { draft = typeof value === 'string' ? { text: value, references: [] } : value; realInput.textContent = draft.text },
  }
}

/** 搭会话 DOM 骨架（正文 + 输入座位 + 输入框），返回 input。 */
function mountComposer(sessionId: string): HTMLDivElement {
  document.body.innerHTML = `<main data-conversation-content data-conversation-session="${sessionId}"><div data-conversation-scroll><article>回答</article><footer data-composer-seat><div data-composer-card><div id="overlay"></div><div data-input-scroll><div data-composer-input contenteditable="true"></div></div></div></footer></div></main>`
  const card = document.querySelector<HTMLElement>('[data-composer-card]')!
  const input = document.querySelector<HTMLElement>('[data-composer-input]')!
  let available = 800
  Object.defineProperty(document.querySelector('[data-conversation-scroll]')!, 'clientHeight', { get: () => available })
  vi.spyOn(document.querySelector('[data-conversation-content]')!, 'getBoundingClientRect').mockReturnValue({ height: 999 } as DOMRect)
  vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({ height: 400 } as DOMRect)
  vi.spyOn(document.querySelector('[data-composer-seat]')!, 'getBoundingClientRect').mockReturnValue({ height: 440 } as DOMRect)
  return input
}

/** 渲染「活动标签的 ComposerEditSurface + 其余标签的 TabbedDraftSurface」组合。 */
async function renderTabbed(sessionId: string, host: ReturnType<typeof hostShell>, root: ReturnType<typeof createRoot>) {
  const s = toolsState.get(sessionId)
  const activeTab = s.tabs.find(t => t.id === s.active && t.kind === 'file-edit')
  const parts = s.tabs.filter(t => t.kind === 'file-edit').map(tab =>
    tab.id === s.active
      ? createElement(ComposerEditSurface, { key: tab.id, tabId: tab.id, sessionId, shellOf: () => host })
      : createElement(ComposerEditSurface, { key: tab.id, tabId: tab.id, sessionId, shellOf: () => host, path: undefined })
  )
  // 用 TabbedEditSurface 统一渲染（它内部区分活动/非活动）。
  await act(async () => root.render(createElement(TabbedEditSurface, { sessionId, shellOf: () => host })))
  void activeTab; void parts
}

afterEach(() => {
  document.body.innerHTML = ''
  toolsState.dispose()
})

describe('多标签文件编辑', () => {
  it('打开一个文件 → 新开 file-edit 标签，活动标签接管宿主输入框', async () => {
    const session = 'multi-dom-1'
    toolsState.seed(session, true)
    const input = mountComposer(session)
    const host = hostShell(document.querySelector('[data-composer-input]')!)
    const tab = toolsState.open(session, 'file-edit', 'a.ts', 'edit://a.ts', { path: 'a.ts' })
    openComposerEdit({ tabId: tab.id, sessionId: session, title: 'a.ts', text: 'A 的草稿', send: vi.fn(), save: vi.fn() })
    const root = createRoot(document.getElementById('overlay')!)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    // 活动标签接管宿主输入框：草稿灌进去了。
    expect(input.textContent).toBe('A 的草稿')
    // 标签条里有 file-edit 标签。
    expect(toolsState.get(session).tabs.some(t => t.kind === 'file-edit')).toBe(true)
    await act(async () => root.unmount())
    closeComposerEdit(tab.id)
  })

  it('再开另一个文件 → 新开独立标签，不被「请先完成当前编辑」挡住，第一个标签草稿原样保留', async () => {
    const session = 'multi-dom-2'
    toolsState.seed(session, true)
    mountComposer(session)
    const tabA = toolsState.open(session, 'file-edit', 'a.ts', 'edit://a.ts', { path: 'a.ts' })
    expect(openComposerEdit({ tabId: tabA.id, sessionId: session, title: 'a.ts', text: 'A', send: vi.fn() })).toBe(true)
    // 关键：第二个标签能开（旧模型按 sessionId 去重会返回 false）。
    const tabB = toolsState.open(session, 'file-edit', 'b.ts', 'edit://b.ts', { path: 'b.ts' })
    expect(openComposerEdit({ tabId: tabB.id, sessionId: session, title: 'b.ts', text: 'B', send: vi.fn() })).toBe(true)
    // 第一个标签的草稿原样保留。
    expect(getComposerEdit(tabA.id)?.text).toBe('A')
    expect(getComposerEdit(tabB.id)?.text).toBe('B')
    closeComposerEdit(tabA.id); closeComposerEdit(tabB.id)
  })

  it('切换标签 → 各显示各的草稿（活动标签用宿主输入框，非活动标签用独立文本域）', async () => {
    const session = 'multi-dom-3'
    toolsState.seed(session, true)
    const input = mountComposer(session)
    const host = hostShell(document.querySelector('[data-composer-input]')!)
    const tabA = toolsState.open(session, 'file-edit', 'a.ts', 'edit://a.ts', { path: 'a.ts' })
    const tabB = toolsState.open(session, 'file-edit', 'b.ts', 'edit://b.ts', { path: 'b.ts' })
    openComposerEdit({ tabId: tabA.id, sessionId: session, title: 'a.ts', text: 'A 草稿', send: vi.fn() })
    openComposerEdit({ tabId: tabB.id, sessionId: session, title: 'b.ts', text: 'B 草稿', send: vi.fn() })
    const root = createRoot(document.getElementById('overlay')!)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    // 初始活动标签是最后开的 tabB：宿主输入框显示 B 草稿，tabA 用独立文本域。
    expect(input.textContent).toBe('B 草稿')
    const draftArea = document.querySelector('textarea[data-tabbed-draft]') as HTMLTextAreaElement
    expect(draftArea).not.toBeNull()
    expect(draftArea.value).toBe('A 草稿')
    // 切到 tabA：宿主输入框换成 A 草稿，tabB 用独立文本域。
    toolsState.select(session, tabA.id)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    expect(input.textContent).toBe('A 草稿')
    const draftAreaAfter = document.querySelector('textarea[data-tabbed-draft]') as HTMLTextAreaElement
    expect(draftAreaAfter.value).toBe('B 草稿')
    await act(async () => root.unmount())
    closeComposerEdit(tabA.id); closeComposerEdit(tabB.id)
  })

  it('每个标签独立「仅保存 / 发送到会话 / 发送到新会话」', async () => {
    const session = 'multi-dom-4'
    toolsState.seed(session, true)
    mountComposer(session)
    const host = hostShell(document.querySelector('[data-composer-input]')!)
    const saveA = vi.fn(async () => {})
    const sendB = vi.fn(async () => {})
    const tabA = toolsState.open(session, 'file-edit', 'a.ts', 'edit://a.ts', { path: 'a.ts' })
    const tabB = toolsState.open(session, 'file-edit', 'b.ts', 'edit://b.ts', { path: 'b.ts' })
    openComposerEdit({ tabId: tabA.id, sessionId: session, title: 'a.ts', text: 'A', send: vi.fn(), save: saveA })
    openComposerEdit({ tabId: tabB.id, sessionId: session, title: 'b.ts', text: 'B', send: sendB })
    // tabB 最后开 → 活动；切到 tabA 活动，测它的「仅保存」只走 saveA。
    toolsState.select(session, tabA.id)
    const root = createRoot(document.getElementById('overlay')!)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    const saveBtn = document.querySelector<HTMLButtonElement>('[data-compose-save]')!
    await act(async () => saveBtn.click())
    expect(saveA).toHaveBeenCalledTimes(1)
    // 切到 tabB 活动：performComposerEdit(tabB, 'new') 只走 sendB。
    toolsState.select(session, tabB.id)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    const { performComposerEdit } = await import('../src/composer-edit-state.ts')
    await performComposerEdit(tabB.id, 'new')
    expect(sendB).toHaveBeenCalledTimes(1)
    await act(async () => root.unmount())
    closeComposerEdit(tabA.id); closeComposerEdit(tabB.id)
  })

  it('标签条有 file-edit 标签，可关闭、草稿记忆', async () => {
    const session = 'multi-dom-5'
    toolsState.seed(session, true)
    mountComposer(session)
    const host = hostShell(document.querySelector('[data-composer-input]')!)
    const tabA = toolsState.open(session, 'file-edit', 'a.ts', 'edit://a.ts', { path: 'a.ts' })
    openComposerEdit({ tabId: tabA.id, sessionId: session, title: 'a.ts', text: 'A', send: vi.fn() })
    const root = createRoot(document.getElementById('overlay')!)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    // 标签条里有 file-edit 标签。
    const fileEditTabs = toolsState.get(session).tabs.filter(t => t.kind === 'file-edit')
    expect(fileEditTabs).toHaveLength(1)
    // 关闭标签：草稿记进 closedDrafts（同 contentId 重开恢复草稿标记）。
    toolsState.markDraft(session, tabA.id, true)
    toolsState.close(session, tabA.id)
    expect(toolsState.closedDraft(session)?.contentId).toBe('edit://a.ts')
    await act(async () => root.unmount())
    closeComposerEdit(tabA.id)
  })

  it('树高亮随活动标签变化', async () => {
    const session = 'multi-dom-6'
    toolsState.seed(session, true)
    mountComposer(session)
    const host = hostShell(document.querySelector('[data-composer-input]')!)
    const tabA = toolsState.open(session, 'file-edit', 'a.ts', 'edit://a.ts', { path: 'a.ts' })
    const tabB = toolsState.open(session, 'file-edit', 'b.ts', 'edit://b.ts', { path: 'b.ts' })
    openComposerEdit({ tabId: tabA.id, sessionId: session, title: 'a.ts', text: 'A', path: 'a.ts', send: vi.fn() })
    openComposerEdit({ tabId: tabB.id, sessionId: session, title: 'b.ts', text: 'B', path: 'b.ts', send: vi.fn() })
    const root = createRoot(document.getElementById('overlay')!)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    // 活动标签是最后开的 tabB → 高亮 b.ts。
    expect(currentEditingPath.activePathOf(session)).toBe('b.ts')
    // 切到 tabA → 高亮 a.ts。
    toolsState.select(session, tabA.id)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    expect(currentEditingPath.activePathOf(session)).toBe('a.ts')
    await act(async () => root.unmount())
    closeComposerEdit(tabA.id); closeComposerEdit(tabB.id)
  })

  // 渲染位置回归（2026-11-27 修复）：TabbedEditSurface 必须渲染在 composer card 内部
  // （overlay 座位），这样 ComposerEditSurface 的 anchor.closest('[data-composer-card]')
  // 才能拿到卡片，resizeEditor 才能算高度。之前在 ToolArea 里渲染，anchor 落在
  // [data-chat-tools-session] 里，closest 找不到 composer-card，编辑卡塌成小框。
  it('TabbedEditSurface 渲染在 composer card 内（anchor.closest 能找到 composer-card）', async () => {
    const session = 'multi-dom-7'
    toolsState.seed(session, true)
    mountComposer(session)
    const host = hostShell(document.querySelector('[data-composer-input]')!)
    const tab = toolsState.open(session, 'file-edit', 'a.ts', 'edit://a.ts', { path: 'a.ts' })
    openComposerEdit({ tabId: tab.id, sessionId: session, title: 'a.ts', text: 'A', send: vi.fn() })
    const root = createRoot(document.getElementById('overlay')!)
    await act(async () => root.render(createElement(TabbedEditSurface, { sessionId: session, shellOf: () => host })))
    // ComposerEditSurface 的 anchor 渲染在 #overlay（composer card 内部）。
    const anchor = document.querySelector('[data-composer-card] [data-compose-edit]')?.previousElementSibling as HTMLElement | null
    // anchor 是 ComposerEditSurface 里的 <span ref={anchor} hidden />，它在 composer card 内。
    const card = document.querySelector('[data-composer-card]')
    expect(card).not.toBeNull()
    // 验证 anchor 在 composer card 内（closest 能找到）。
    const editMark = document.querySelector('[data-compose-edit]')
    expect(editMark).not.toBeNull()
    expect(card!.contains(editMark)).toBe(true)
    await act(async () => root.unmount())
    closeComposerEdit(tab.id)
  })
})
