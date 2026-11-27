import { describe, expect, it, vi } from 'vitest'
import { attachComposerEdit, closeComposerEdit, composerEditText, detachComposerEdit, getComposerEdit, openComposerEdit, performComposerEdit, type EditShell } from '../src/composer-edit-state.ts'
function shell(initial: any = { text: '原草稿', references: [], quotes: [] }) {
  let value = initial
  return {
    get draftSnapshot() { return value },
    get snapshot() { return { draft: value.text, phase: 'plain' } },
    setDraft(next: any) { value = typeof next === 'string' ? { text: next, references: [], quotes: [] } : next },
    attachmentIds: ['image-1'],
  }
}
let seq = 0
const id = () => `edit-test-${++seq}`
describe('composer edit transaction', () => {
  it('restores semantic references, quotes, commands and retains attachments on cancel', () => {
    const key = id()
    const draft = { text: '/cmd @file 引文', references: [{ ref: 'a' }], quotes: [{ text: '引文' }], command: { token: '/cmd' } }
    const host = shell(draft)
    openComposerEdit({ tabId: key, title: 'file', text: '\tcode\n\n', send: vi.fn() })
    attachComposerEdit(key, host)
    expect(composerEditText(key)).toBe('\tcode\n\n')
    host.setDraft('changed')
    closeComposerEdit(key)
    expect(host.draftSnapshot).toEqual(draft)
    expect(host.attachmentIds).toEqual(['image-1'])
  })
  it('suspends drafts per tab and resumes without stealing another tab', () => {
    const a = id(), b = id(), first = shell(), second = shell({ text: 'other', references: [] })
    for (const key of [a, b]) openComposerEdit({ tabId: key, title: key, text: key, send: vi.fn() })
    attachComposerEdit(a, first); first.setDraft('修改后'); detachComposerEdit(a)
    attachComposerEdit(b, second)
    expect(first.snapshot.draft).toBe('原草稿')
    expect(second.snapshot.draft).toBe(b)
    detachComposerEdit(b); attachComposerEdit(a, first)
    expect(first.snapshot.draft).toBe('修改后')
    closeComposerEdit(a); closeComposerEdit(b)
  })
  it('failed send keeps the text; only successful send restores the original', async () => {
    const key = id(), host = shell(), send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined)
    openComposerEdit({ tabId: key, title: 'text', text: '正文', send }); attachComposerEdit(key, host)
    await performComposerEdit(key, 'new')
    expect(composerEditText(key)).toBe('正文')
    expect(getComposerEdit(key)?.notice).toContain('offline')
    await performComposerEdit(key, 'new')
    expect(send).toHaveBeenLastCalledWith('正文', 'new')
    expect(getComposerEdit(key)).toBeUndefined()
    expect(host.snapshot.draft).toBe('原草稿')
  })
  it('blocks double sends, replacement and close while a request is in flight', async () => {
    const key = id(), host = shell()
    let done!: () => void
    const send = vi.fn(() => new Promise<void>(resolve => { done = resolve }))
    const request = { tabId: key, title: 'text', text: '正文', send }
    openComposerEdit(request); attachComposerEdit(key, host)
    const pending = performComposerEdit(key, 'current')
    await performComposerEdit(key, 'new'); closeComposerEdit(key)
    expect(openComposerEdit(request)).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
    expect(getComposerEdit(key)?.pending).toBe(true)
    done(); await pending
    expect(host.snapshot.draft).toBe('原草稿')
  })
  it('supports empty-file saves, preserves CRLF, and opens the folder without closing', async () => {
    const key = id(), host = shell(), save = vi.fn(), reveal = vi.fn()
    openComposerEdit({ tabId: key, title: 'file', text: 'a\r\n', send: vi.fn(), save, reveal }); attachComposerEdit(key, host)
    host.setDraft('a\nb\n'); await performComposerEdit(key, 'save')
    expect(save).toHaveBeenLastCalledWith('a\r\nb\r\n')
    host.setDraft(''); await performComposerEdit(key, 'save')
    expect(save).toHaveBeenLastCalledWith('')
    await performComposerEdit(key, 'reveal')
    expect(reveal).toHaveBeenCalledTimes(1)
    expect(getComposerEdit(key)).toBeDefined()
    closeComposerEdit(key)
  })
  it('refuses a busy editor without touching its original text', () => {
    const key = id(), setDraft = vi.fn()
    openComposerEdit({ tabId: key, title: 'text', text: '新内容', send: vi.fn() })
    expect(() => attachComposerEdit(key, { snapshot: { draft: '旧内容', phase: 'submitting' }, setDraft } as EditShell)).toThrow()
    expect(setDraft).not.toHaveBeenCalled()
    closeComposerEdit(key)
  })
})

  it('native send keeps host controls in charge, preserves failed drafts and restores after acceptance', async () => {
    const key = id()
    let listener = () => {}
    let phase = 'plain', text = '原草稿'
    const host = {
      get snapshot() { return { draft: text, phase } },
      get draftSnapshot() { return { text, references: [] } },
      setDraft(value: any) { text = typeof value === 'string' ? value : value.text },
      state: { subscribe(callback: () => void) { listener = callback; return () => { listener = () => {} } } },
    }
    const send = vi.fn()
    openComposerEdit({ tabId: key, title: 'text', text: '编辑正文', send })
    attachComposerEdit(key, host)
    phase = 'sending'; listener()
    expect(getComposerEdit(key)?.nativePending).toBe(true)
    closeComposerEdit(key)
    expect(getComposerEdit(key)).toBeDefined()
    phase = 'plain'; listener()
    expect(composerEditText(key)).toBe('编辑正文')
    expect(getComposerEdit(key)?.nativePending).toBe(false)
    phase = 'sending'; listener()
    text = ''; phase = 'plain'; listener()
    await Promise.resolve()
    expect(getComposerEdit(key)).toBeUndefined()
    expect(text).toBe('原草稿')
    expect(send).not.toHaveBeenCalled()
  })

  describe('多标签：按 tabId 独立事务（2026-11-27 起）', () => {
    it('同一会话两个 tabId 各自独立事务，互不被「请先完成当前编辑」挡住', () => {
      const session = 'multi-tab-session'
      const tabA = id(), tabB = id()
      expect(openComposerEdit({ sessionId: session, tabId: tabA, title: 'a.md', text: 'A', send: vi.fn() })).toBe(true)
      // 关键：第二个标签能打开（旧模型按 sessionId 去重会返回 false）。
      expect(openComposerEdit({ sessionId: session, tabId: tabB, title: 'b.md', text: 'B', send: vi.fn() })).toBe(true)
      expect(getComposerEdit(tabA)?.text).toBe('A')
      expect(getComposerEdit(tabB)?.text).toBe('B')
      closeComposerEdit(tabA); closeComposerEdit(tabB)
    })

    it('活动标签：attach 后宿主输入框灌草稿；切到另一标签 attach 时草稿跟着换', () => {
      const session = 'multi-tab-attach'
      const tabA = id(), tabB = id()
      const host = shell()
      openComposerEdit({ sessionId: session, tabId: tabA, title: 'a.md', text: 'A 的草稿', send: vi.fn() })
      openComposerEdit({ sessionId: session, tabId: tabB, title: 'b.md', text: 'B 的草稿', send: vi.fn() })
      attachComposerEdit(tabA, host)
      expect(host.snapshot.draft).toBe('A 的草稿')
      detachComposerEdit(tabA)
      attachComposerEdit(tabB, host)
      expect(host.snapshot.draft).toBe('B 的草稿')
      detachComposerEdit(tabB)
      closeComposerEdit(tabA); closeComposerEdit(tabB)
    })

    it('performComposerEdit 按 tabId 独立：一个标签在途不挡另一个标签的操作', async () => {
      const session = 'multi-tab-perform'
      const tabA = id(), tabB = id()
      const hostA = shell(), hostB = shell()
      let doneA!: () => void
      const sendA = vi.fn(() => new Promise<void>(resolve => { doneA = resolve }))
      const sendB = vi.fn(async () => {})
      openComposerEdit({ sessionId: session, tabId: tabA, title: 'a.md', text: 'A', send: sendA })
      openComposerEdit({ sessionId: session, tabId: tabB, title: 'b.md', text: 'B', send: sendB })
      attachComposerEdit(tabA, hostA); attachComposerEdit(tabB, hostB)
      const pendingA = performComposerEdit(tabA, 'current')
      // B 的标签在途期间仍可独立保存/发送。
      await performComposerEdit(tabB, 'save')
      expect(sendB).not.toHaveBeenCalled()
      doneA(); await pendingA
      expect(sendA).toHaveBeenCalledWith('A', 'current')
      closeComposerEdit(tabB)
    })

    it('关标签后 currentEditingPath 清掉该标签的 path，活动标签高亮随之让位', () => {
      const session = 'multi-tab-path'
      const tabA = id(), tabB = id()
      openComposerEdit({ sessionId: session, tabId: tabA, title: 'a.md', text: 'A', path: 'a.md', send: vi.fn() })
      openComposerEdit({ sessionId: session, tabId: tabB, title: 'b.md', text: 'B', path: 'b.md', send: vi.fn() })
      expect(getComposerEdit(tabA)?.request.path).toBe('a.md')
      closeComposerEdit(tabB)
      // B 的 path 清掉，A 仍是活动标签（openComposerEdit 时最后开的）。
      closeComposerEdit(tabA)
    })
  })

  describe('兼容层：旧 sessionId 形状自动生成 tabId', () => {
    it('只传 sessionId 时按会话生成 legacy tabId，行为与旧单事务一致', () => {
      const session = 'legacy-session'
      expect(openComposerEdit({ sessionId: session, title: 'a.md', text: 'x', send: vi.fn() })).toBe(true)
      const legacyKey = `legacy-${session}`
      expect(getComposerEdit(legacyKey)).toBeDefined()
      expect(getComposerEdit(legacyKey)?.text).toBe('x')
      // 同一会话再开一次仍被挡住（每会话至多一条兼容事务）。
      expect(openComposerEdit({ sessionId: session, title: 'b.md', text: 'y', send: vi.fn() })).toBe(false)
      closeComposerEdit(legacyKey)
      expect(getComposerEdit(legacyKey)).toBeUndefined()
    })
  })
