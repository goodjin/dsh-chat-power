/**
 * 预览优先回归（2026-12-01 缺陷修复）：普通打开一律只读预览，显式编辑才进编辑。
 *
 * 钉住六件事：
 * 1. 共享预览通道 `openWorkspaceFileForPreview`：会话主区域开 text 标签并激活；
 *    同地址去重聚焦；不建 file-edit 标签、不建编辑事务、不碰输入框草稿状态。
 * 2. 资源钉住经 `setWorkspacePreviewPin` 接入；钉住抛错不挡预览。
 * 3. 显式编辑通道 `openWorkspaceFileForEdit`：file-edit 标签 + 编辑事务；编辑事务
 *    挂 onClose——退出（cancel）与发送（sent）都把 file-edit 标签关掉。
 * 4. 退出编辑落点：先开的预览标签还开着时，退出编辑回到**预览**（来源位置）；
 *    没有预览时回到会话。
 * 5. `selectionEditLanding`：活动标签是 file-edit 时**不**切回对话（修「显式编辑
 *    先出小框」）；其它工具标签仍切回对话（选区卡要锚在输入框上方）。
 * 6. 接线约束（源码断言，与 answer-file-links.spec 同款）：回答内文档链接、轮尾
 *    改动文件卡、`chat-power:edit-workspace` 事件走预览通道；悬浮「编辑」钮与
 *    预览「编辑」钮保持 openWorkspaceFileForEdit；50bf368 的可见诊断面板与
 *    console.log 已移除。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { openWorkspaceFileForEdit, openWorkspaceFileForPreview, setWorkspacePreviewPin, type WorkspaceOpenFace } from '../src/workspace-open.ts'
import { closeComposerEdit, getComposerEdit } from '../src/composer-edit-state.ts'
import { CHAT_TAB_ID, toolsState } from '../src/tools-state.ts'
import { sessionFileAddressOf } from '../src/file-address.ts'
import { selectionEditLanding } from '../src/editing-view.ts'
import { onComposerSend } from '../src/composer-send.ts'

function source(path: string): string {
  return readFileSync(join(dirname(fileURLToPath(import.meta.url)), path), 'utf8')
}

/** 假 face：readPage 回一段就 eof；其余桩。 */
const fakeFace = (): WorkspaceOpenFace => ({
  remote: () => ({}),
  readers: {
    statSize: async () => 10,
    revealFile: async () => {},
    sendToSession: async () => {},
    createSession: async () => 'new-session',
    readPage: async () => ({ text: 'file content', lines: 2, eof: true }),
  } as never,
})

/** 活动的编辑事务 id（该会话标签里唯一有 entry 的那个）；没有为 undefined。 */
function activeEditEntryId(sessionId: string): string | undefined {
  const snapshot = toolsState.get(sessionId)
  const entry = snapshot.tabs.map(tab => tab.id).find(id => getComposerEdit(id) !== undefined)
  return entry
}

describe('共享预览通道 openWorkspaceFileForPreview', () => {
  it('会话主区域开 text 预览标签并激活；不建 file-edit 标签、不建编辑事务', () => {
    const sid = 'ff-preview-1'
    toolsState.seed(sid, true)
    openWorkspaceFileForPreview(sid, 'docs/a.md')
    const snapshot = toolsState.get(sid)
    const preview = snapshot.tabs.find(t => t.kind === 'text' && t.contentId === sessionFileAddressOf(sid, 'docs/a.md'))
    expect(preview).toBeDefined()
    expect(preview!.title).toBe('a.md')
    expect(snapshot.active).toBe(preview!.id)
    expect(snapshot.tabs.some(t => t.kind === 'file-edit')).toBe(false)
    for (const tab of snapshot.tabs) expect(getComposerEdit(tab.id)).toBeUndefined()
    // 输入框草稿状态没人碰：toolsState 无任何标签被打上 draft 标记。
    expect(snapshot.tabs.every(t => t.draft !== true)).toBe(true)
    toolsState.dispose()
  })

  it('同路径再开一次：去重聚焦既有标签，不重复开', () => {
    const sid = 'ff-preview-2'
    toolsState.seed(sid, true)
    openWorkspaceFileForPreview(sid, 'a.md')
    const first = toolsState.get(sid).tabs.find(t => t.kind === 'text')!
    openWorkspaceFileForPreview(sid, 'a.md')
    const snapshot = toolsState.get(sid)
    expect(snapshot.tabs.filter(t => t.kind === 'text')).toHaveLength(1)
    expect(snapshot.tabs.find(t => t.kind === 'text')!.id).toBe(first.id)
    expect(snapshot.active).toBe(first.id)
    toolsState.dispose()
  })

  it('资源钉住被调（地址 + 标签取消信号）；钉住抛错不挡预览', () => {
    const sid = 'ff-preview-3'
    toolsState.seed(sid, true)
    const pinned: string[] = []
    setWorkspacePreviewPin((address, signal) => {
      pinned.push(address)
      if (address.endsWith('bad.md')) throw new Error('pin failed')
      expect(signal.aborted).toBe(false)
    })
    openWorkspaceFileForPreview(sid, 'good.md')
    expect(pinned).toEqual([sessionFileAddressOf(sid, 'good.md')])
    openWorkspaceFileForPreview(sid, 'bad.md')
    // 抛错后预览标签照样开出来、照样激活。
    const snapshot = toolsState.get(sid)
    const preview = snapshot.tabs.find(t => t.kind === 'text' && t.contentId === sessionFileAddressOf(sid, 'bad.md'))
    expect(preview).toBeDefined()
    expect(snapshot.active).toBe(preview!.id)
    setWorkspacePreviewPin(undefined)
    toolsState.dispose()
  })

  it('会话或路径为空时不动标签状态', () => {
    const sid = 'ff-preview-4'
    toolsState.seed(sid, true)
    const before = toolsState.get(sid)
    openWorkspaceFileForPreview('', 'a.md')
    openWorkspaceFileForPreview(sid, '')
    expect(toolsState.get(sid)).toBe(before)
    toolsState.dispose()
  })
})

describe('显式编辑通道与退出落点', () => {
  it('显式编辑：file-edit 标签 + 编辑事务；退出（cancel）后标签关掉、落点回到预览', async () => {
    const sid = 'ff-edit-1'
    toolsState.seed(sid, true)
    // 先点开预览（来源位置），再显式点「编辑」。
    openWorkspaceFileForPreview(sid, 'a.md')
    const previewTab = toolsState.get(sid).tabs.find(t => t.kind === 'text')!
    openWorkspaceFileForEdit(fakeFace(), sid, 'a.md')
    await new Promise(resolve => setTimeout(resolve, 10))
    const editing = activeEditEntryId(sid)
    expect(editing).toBeDefined()
    const fileEditTab = toolsState.get(sid).tabs.find(t => t.kind === 'file-edit')
    expect(fileEditTab).toBeDefined()
    expect(toolsState.get(sid).active).toBe(fileEditTab!.id)
    // 退出编辑（卡内「取消」）：编辑事务关掉、file-edit 标签关掉、回到预览标签。
    closeComposerEdit(editing!, 'cancel')
    const after = toolsState.get(sid)
    expect(after.tabs.some(t => t.kind === 'file-edit')).toBe(false)
    expect(getComposerEdit(editing!)).toBeUndefined()
    expect(after.active).toBe(previewTab.id)
    toolsState.dispose()
  })

  it('没有预览时退出编辑：file-edit 标签关掉、落点回会话', async () => {
    const sid = 'ff-edit-2'
    toolsState.seed(sid, true)
    openWorkspaceFileForEdit(fakeFace(), sid, 'b.md')
    await new Promise(resolve => setTimeout(resolve, 10))
    const editing = activeEditEntryId(sid)
    expect(editing).toBeDefined()
    closeComposerEdit(editing!, 'cancel')
    const after = toolsState.get(sid)
    expect(after.tabs.some(t => t.kind === 'file-edit')).toBe(false)
    expect(after.active).toBe(CHAT_TAB_ID)
    toolsState.dispose()
  })

  it('发送成功（sent）：先切回会话标签再关 file-edit，预览标签保留（发新会话也落会话）', async () => {
    const sid = 'ff-edit-3'
    toolsState.seed(sid, true)
    // 先有预览（来源位置），再显式编辑，再发送成功。
    openWorkspaceFileForPreview(sid, 'c.md')
    const previewTab = toolsState.get(sid).tabs.find(t => t.kind === 'text')!
    openWorkspaceFileForEdit(fakeFace(), sid, 'c.md')
    await new Promise(resolve => setTimeout(resolve, 10))
    const editing = activeEditEntryId(sid)
    expect(editing).toBeDefined()
    closeComposerEdit(editing!, 'sent')
    const after = toolsState.get(sid)
    // 落点 = 会话标签（发往新会话时本会话 send-watch 不会触发，这里必须自落）。
    expect(after.active).toBe(CHAT_TAB_ID)
    // file-edit 标签关掉、预览标签保留。
    expect(after.tabs.some(t => t.kind === 'file-edit')).toBe(false)
    expect(after.tabs.some(t => t.id === previewTab.id && t.kind === 'text')).toBe(true)
    expect(getComposerEdit(editing!)).toBeUndefined()
    toolsState.dispose()
  })
})

describe('预览打开期间发送（2026-12-04 起：输入框提交不切标签）', () => {
  it('预览打开 → 输入框提交新任务：活动标签不变（仍停在预览），text 预览标签保留', () => {
    const sid = 'ff-send-landing'
    toolsState.seed(sid, true)
    // 普通入口点开预览（会话主区域 text 标签激活）。
    openWorkspaceFileForPreview(sid, 'docs/readme.md')
    const previewTab = toolsState.get(sid).tabs.find(t => t.kind === 'text')!
    expect(toolsState.get(sid).active).toBe(previewTab.id)
    // 输入框提交新任务：只清勾选引用 + 广播发送信号，**不切标签**。
    onComposerSend(sid)
    const after = toolsState.get(sid)
    expect(after.active).toBe(previewTab.id)
    expect(after.active).not.toBe(CHAT_TAB_ID)
    // 预览标签仍开着（用户发完消息点回去，预览还在）。
    expect(after.tabs.some(t => t.id === previewTab.id && t.kind === 'text')).toBe(true)
    toolsState.dispose()
  })
})

describe('selectionEditLanding（selection-edit-open 落点判定）', () => {  it('活动标签是 file-edit：不切回对话（显式编辑直接保持完整编辑卡）', () => {
    const sid = 'ff-landing-1'
    toolsState.seed(sid, true)
    const tab = toolsState.open(sid, 'file-edit', 'a.ts', 'edit://a.ts', { path: 'a.ts' })
    selectionEditLanding(toolsState, sid)
    expect(toolsState.get(sid).active).toBe(tab.id)
    toolsState.dispose()
  })

  it('活动标签是工具标签（如预览/树）：切回对话（选区卡要锚在输入框上方）', () => {
    const sid = 'ff-landing-2'
    toolsState.seed(sid, true)
    const preview = toolsState.open(sid, 'text', 'a.md', sessionFileAddressOf(sid, 'a.md'))
    expect(toolsState.get(sid).active).toBe(preview.id)
    selectionEditLanding(toolsState, sid)
    expect(toolsState.get(sid).active).toBe(CHAT_TAB_ID)
    toolsState.dispose()
  })

  it('活动标签是对话：不动（原行为保持）', () => {
    const sid = 'ff-landing-3'
    toolsState.seed(sid, true)
    selectionEditLanding(toolsState, sid)
    expect(toolsState.get(sid).active).toBe(CHAT_TAB_ID)
    toolsState.dispose()
  })
})

describe('接线约束（源码断言）', () => {
  const tools = (): string => source('../src/conversation-tools.tsx')
  const sidebar = (): string => source('../src/sidebar-files-tab.tsx')
  const workspaceOpen = (): string => source('../src/workspace-open.ts')

  it('三个普通入口（回答文档链接 / 轮尾改动卡 / edit-workspace 事件）都走预览通道', () => {
    const t = tools()
    expect(t).toContain('installAnswerLinkInterception((sessionId, path) => { openWorkspaceFileForPreview(sessionId, path) })')
    expect(t).toContain('open: (sessionId, path) => { openWorkspaceFileForPreview(sessionId, path) }')
    expect(t).toContain('openWorkspaceFileForPreview(detail.sessionId, detail.path)')
  })

  it('显式编辑入口保持 openWorkspaceFileForEdit（悬浮编辑钮 + 预览编辑钮）', () => {
    const t = tools()
    // 会话区树悬浮编辑钮（augment onEdit）与预览中的「编辑」钮（DocumentActions）。
    expect(t).toContain('onEdit: (sessionId, path) => openWorkspaceEditor(sessionId, path)')
    expect(t).toContain('onEdit={(id, path) => { openWorkspaceEditor(id, path) }}')
    expect(t).toContain('openWorkspaceFileForEdit')
    // 右侧栏树：行点击走预览、悬浮「编辑」钮走编辑。
    expect(sidebar()).toContain('onOpenFile: openPreview')
    expect(sidebar()).toContain('onEdit: openEdit')
  })

  it('selection-edit-open 监听器交给 selectionEditLanding（file-edit 不再被切回会话）', () => {
    const t = tools()
    expect(t).toContain("window.addEventListener('chat-power:selection-edit-open', onOpen)")
    expect(t).toContain('selectionEditLanding(toolsState, sessionId)')
    // 旧的「非 chat 一律切回」无条件行为不再存在于监听器里。
    expect(t).not.toContain('toolsState.activateChat(sessionId)\n    }\n    window.addEventListener')
  })

  it('50bf368 的可见诊断面板与 console.log 已移除（产物正文无诊断残留）', () => {
    const s = sidebar()
    expect(s).not.toContain('data-diagnose')
    expect(s).not.toContain('diagInfo')
    expect(s).not.toContain('console.log')
    expect(s).not.toContain('TODO 诊断')
  })

  it('onClose 关标签的接线只挂在显式编辑通道（openWorkspaceFileForEdit）', () => {
    const w = workspaceOpen()
    // sent：先切回会话再关标签（发往新会话时 send-watch 不触发，落点必须自落）。
    expect(w).toContain("if (reason === 'sent') toolsState.activateChat(sessionId)")
    expect(w).toContain('toolsState.close(sessionId, tab.id)')
    // 预览通道不建编辑事务。
    expect(w).toContain("toolsState.open(sessionId, 'text', name, address)")
  })

  it('inject 已声明 resources（预览资源钉住真实生效，不是永久降级的死路径）', () => {
    // 依据：官方 client-resources.md 示例 inject = ['resources', 'remote']；
    // 宿主 ui-sidebar-right / ui-sidebar-documentpreview 同款声明并 pin。
    const indexSrc = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
    const m = indexSrc.match(/export const inject\s*=\s*\[([^\]]*)\]/)
    expect(m, 'src/index.ts 必须导出 inject 数组').not.toBeNull()
    const declared = [...m![1]!.matchAll(/['"]([^'"]+)['"]/g)].map(x => x[1]!)
    expect(declared).toContain('resources')
  })

  it('预览永不落右侧栏：workspace-open 代码不引用 sidebarRight / openResource（反向守卫）', () => {
    // 只看代码（剥掉块注释与行注释）：文档注释里可以解释「为什么不碰 sidebarRight」。
    const strip = (src: string): string => src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    const w = strip(workspaceOpen())
    expect(w).not.toContain('sidebarRight')
    expect(w).not.toContain('openResource')
  })
})
