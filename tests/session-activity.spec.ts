/**
 * 输入框提交不切标签 + 会话活跃状态（2026-12-04）。
 *
 * 钉住四件事：
 * 1. 输入框提交新任务：**当前标签保持不变**（文件预览 / 浏览器 / 终端那一格
 *    仍在），提交只清勾选引用并广播发送信号；
 * 2. 文件编辑卡发送：**仍然自动切回会话标签**（这条路径走自己的 onSent）；
 * 3. 会话活跃状态：宿主会话投影 running 为真时为活跃，跑完即结束（不常亮）；
 * 4. 活跃状态的开始与结束来自同一份订阅（不会只开始不结束）。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { onComposerSend } from '../src/composer-send.ts'
import { checkedFiles } from '../src/checked-files.ts'
import { onSent } from '../src/send-signal.ts'
import { CHAT_TAB_ID, toolsState } from '../src/tools-state.ts'
import { openWorkspaceFileForEdit, openWorkspaceFileForPreview, type WorkspaceOpenFace } from '../src/workspace-open.ts'
import { closeComposerEdit, getComposerEdit } from '../src/composer-edit-state.ts'
import { SessionActivity, watchSessionRunning, type SessionsFace } from '../src/session-activity.ts'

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

/** 活动的编辑事务 id；没有为 undefined。 */
const activeEditEntryId = (sessionId: string): string | undefined =>
  toolsState.get(sessionId).tabs.map(tab => tab.id).find(id => getComposerEdit(id) !== undefined)

/** 读仓库源码（接线断言用）。 */
function source(path: string): string {
  return readFileSync(join(dirname(fileURLToPath(import.meta.url)), path), 'utf8')
}

/** 可控的宿主会话投影假件：running 由测试拨动。 */
function fakeSessions(sessionId: string): { sessions: SessionsFace; setRunning(running: boolean): void } {
  let running = false
  const listeners = new Set<() => void>()
  const face = {
    getSnapshot: () => ({ running }),
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  return {
    sessions: { binding: id => (id === sessionId ? { session: face } : undefined) },
    setRunning(next: boolean): void {
      running = next
      for (const listener of listeners) listener()
    },
  }
}

describe('输入框提交新任务：保持当前标签', () => {
  it('停在文件预览标签时提交：活动标签不变，勾选引用清掉，发送信号照发', () => {
    const sid = 'sa-composer-1'
    toolsState.seed(sid, true)
    openWorkspaceFileForPreview(sid, 'docs/a.md')
    const preview = toolsState.get(sid).tabs.find(tab => tab.kind === 'text')!
    expect(toolsState.get(sid).active).toBe(preview.id)
    checkedFiles.toggle(sid, 'docs/a.md', true)
    let sent = 0
    const off = onSent(sid, () => { sent += 1 })

    onComposerSend(sid)

    // 标签没动：仍停在预览那一格。
    expect(toolsState.get(sid).active).toBe(preview.id)
    expect(toolsState.get(sid).active).not.toBe(CHAT_TAB_ID)
    // 勾选的文件引用发完即清。
    expect(checkedFiles.has(sid, 'docs/a.md')).toBe(false)
    // 大编辑区收起信号照发。
    expect(sent).toBe(1)
    off()
    toolsState.dispose()
    checkedFiles.dispose()
  })

  it('会话标签激活时提交：也不做任何切换（活动标签仍是会话）', () => {
    const sid = 'sa-composer-2'
    toolsState.seed(sid, true)
    expect(toolsState.get(sid).active).toBe(CHAT_TAB_ID)
    onComposerSend(sid)
    expect(toolsState.get(sid).active).toBe(CHAT_TAB_ID)
    toolsState.dispose()
  })
})

describe('文件编辑卡发送：仍自动切回会话标签', () => {
  it('编辑卡发送成功（sent）→ 活动标签回到会话', async () => {
    const sid = 'sa-edit-1'
    toolsState.seed(sid, true)
    openWorkspaceFileForEdit(fakeFace(), sid, 'a.md')
    await new Promise(resolve => setTimeout(resolve, 10))
    const editing = activeEditEntryId(sid)
    expect(editing).toBeDefined()
    // 编辑期间活动标签是 file-edit。
    expect(toolsState.get(sid).active).not.toBe(CHAT_TAB_ID)

    closeComposerEdit(editing!, 'sent')

    expect(toolsState.get(sid).active).toBe(CHAT_TAB_ID)
    toolsState.dispose()
  })
})

describe('会话活跃状态', () => {
  it('宿主 running 为真即活跃；跑完（running 为假）即结束——不会常亮', () => {
    const activity = new SessionActivity()
    const { sessions, setRunning } = fakeSessions('sa-run-1')
    const stop = watchSessionRunning(sessions, 'sa-run-1', activity, { pollMs: 10 })
    expect(activity.isActive('sa-run-1')).toBe(false)

    setRunning(true)
    expect(activity.isActive('sa-run-1')).toBe(true)

    setRunning(false)
    expect(activity.isActive('sa-run-1')).toBe(false)

    stop()
    activity.dispose()
  })

  it('开始与结束来自同一份订阅：只收到一次开始、一次结束', () => {
    const activity = new SessionActivity()
    const { sessions, setRunning } = fakeSessions('sa-run-2')
    const seen: boolean[] = []
    const off = activity.subscribe(() => { seen.push(activity.isActive('sa-run-2')) })
    const stop = watchSessionRunning(sessions, 'sa-run-2', activity, { pollMs: 10 })

    setRunning(true)
    setRunning(false)

    expect(seen).toEqual([true, false])
    off()
    stop()
    activity.dispose()
  })

  it('退订后清掉该会话的活跃标记（换会话不留旧标记）', () => {
    const activity = new SessionActivity()
    const { sessions, setRunning } = fakeSessions('sa-run-3')
    const stop = watchSessionRunning(sessions, 'sa-run-3', activity, { pollMs: 10 })
    setRunning(true)
    expect(activity.isActive('sa-run-3')).toBe(true)
    stop()
    expect(activity.isActive('sa-run-3')).toBe(false)
    activity.dispose()
  })

  it('会话还没绑定（读不到 running）时按不活跃处理，不抛错', () => {
    const activity = new SessionActivity()
    const stop = watchSessionRunning({ binding: () => undefined }, 'sa-run-4', activity, { pollMs: 10 })
    expect(activity.isActive('sa-run-4')).toBe(false)
    stop()
    activity.dispose()
  })

  it('初次挂载拿不到绑定：等绑定出现后能恢复（不会一直不活跃）', async () => {
    const activity = new SessionActivity()
    let binding: { session: { getSnapshot(): { running?: boolean }; subscribe(listener: () => void): () => void } } | undefined
    const sessions = { binding: () => binding }
    const stop = watchSessionRunning(sessions, 'sa-run-5', activity, { pollMs: 10 })
    expect(activity.isActive('sa-run-5')).toBe(false)
    // 会话稍后才挂上：绑定出现且 running 为真。
    const listeners = new Set<() => void>()
    binding = {
      session: {
        getSnapshot: () => ({ running: true }),
        subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
      },
    }
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(activity.isActive('sa-run-5')).toBe(true)
    stop()
    activity.dispose()
  })

  it('绑定被换掉（会话重建）：跟着新绑定走，running 不会停在 true', async () => {
    const activity = new SessionActivity()
    const first = { session: { getSnapshot: () => ({ running: true }), subscribe: () => () => {} } }
    const second = { session: { getSnapshot: () => ({ running: false }), subscribe: () => () => {} } }
    let current = first
    const stop = watchSessionRunning({ binding: () => current }, 'sa-run-6', activity, { pollMs: 10 })
    expect(activity.isActive('sa-run-6')).toBe(true)
    current = second
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(activity.isActive('sa-run-6')).toBe(false)
    stop()
    activity.dispose()
  })
})

describe('接线约束（源码断言）', () => {
  it('发送侦测的 onSend 接到 onComposerSend，且不再切会话标签', () => {
    const tools = source('../src/conversation-tools.tsx')
    // 侦测回调里调的是 onComposerSend（不切标签的那条）。
    expect(tools).toContain('onComposerSend(id)')
    // 侦测回调里**没有** activateChat：输入框提交不再自动切回会话。
    const watch = tools.slice(tools.indexOf('startSendWatch({'), tools.indexOf('return () => { teardown(); stopWatch() }'))
    expect(watch).not.toContain('activateChat')
  })

  it('文件编辑卡的发送仍走 activateChat（workspace-open 的 sent 收尾）', () => {
    const workspaceOpen = source('../src/workspace-open.ts')
    expect(workspaceOpen).toContain("if (reason === 'sent') toolsState.activateChat(sessionId)")
  })
})
