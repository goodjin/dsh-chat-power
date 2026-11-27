// @vitest-environment jsdom
/**
 * 文档卡渲染态直接编辑：源码可改可写回、段落就地编辑、离开前卡片内确认。
 */
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => {
  const icon = (name: string) => (props: { size?: number }) =>
    createElement('svg', { 'data-icon': name, width: props.size, height: props.size })
  return {
    CodeBlock: (props: { code: string }) => createElement('pre', { 'data-codeblock': '' }, props.code),
    FileTypeIcon: () => createElement('span', { 'data-file-icon': '' }),
    HoverCard: (props: { anchor?: unknown }) => createElement('div', null, props.anchor as never),
    MarkdownText: (props: { text: string }) => createElement('div', { 'data-markdown': '' }, props.text),
    Toast: () => null,
    classifyFileType: () => 'text',
    languageForPath: () => 'markdown',
    IconChevronDownOutlineRegular: icon('chev-down'),
    IconChevronUpOutlineRegular: icon('chev-up'),
    IconCloseOutlineRegular: icon('close'),
    IconEditOutlineRegular: icon('edit'),
    IconNewChatOutlineRegular: icon('new-chat'),
    IconSendOutlineRegular: icon('send'),
    IconWarningOutlineRegular: icon('warn'),
  }
})

const saveCalls: { sessionId: string; path: string; text: string }[] = []
let failSave = false
vi.mock('../src/workspace-save.ts', () => ({
  saveWorkspaceText: async (sessionId: string, path: string, text: string) => {
    if (failSave) throw new Error('save failed')
    saveCalls.push({ sessionId, path, text })
  },
}))

import { MarkdownTurnTail } from '../src/markdown-turn.tsx'
import { setFileState, setFilesOpen } from '../src/markdown-turn-active.ts'
import { MARKDOWN_READ_LINE_CAP } from '../src/markdown-turn-sources.ts'
import { resetInlineEditClaims } from '../src/inline-edit.ts'
import type { MarkdownTurnReaders } from '../src/markdown-turn-sources.ts'

const sent: string[] = []

function fakeReaders(text: string, page?: { lines: number, eof: boolean }): MarkdownTurnReaders {
  return {
    readPage: async () => ({ text, lines: page?.lines ?? 1, eof: page?.eof ?? true }),
    statSize: async () => text.length,
    loadSummary: async () => ({ files: [] }),
    loadChangesDiff: async () => undefined,
    revealFile: async () => {},
    canOpenFiles: async () => false,
    fileApplications: async () => null,
    openFile: async () => {},
    sendToSession: async (_sessionId: string, value: string) => { sent.push(value) },
    createSession: async () => 's2',
  } as unknown as MarkdownTurnReaders
}

afterEach(() => {
  document.body.innerHTML = ''
  failSave = false
  resetInlineEditClaims()
})

async function mountExpanded(text: string, page?: { lines: number, eof: boolean }): Promise<HTMLElement> {
  saveCalls.length = 0
  sent.length = 0
  document.body.innerHTML = '<div id="root"></div>'
  const root = createRoot(document.getElementById('root')!)
  await act(async () => {
    root.render(createElement(MarkdownTurnTail, {
      readers: fakeReaders(text, page),
      sessionId: 's1',
      turn: { data: { get: (key: string) => (key === 'deliverables' ? { produced: [{ path: 'doc.md' }] } : undefined) } },
    }))
  })
  await act(async () => { setFilesOpen('s1', true) })
  await act(async () => { setFileState('doc.md', { open: true, editing: false }) })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  return document.getElementById('root')!
}

function button(host: ParentNode, mode: string): HTMLButtonElement {
  const found = host.querySelector<HTMLButtonElement>(`[data-mode-switch="${mode}"]`)
  if (found === null) throw new Error(`missing mode ${mode}`)
  return found
}

async function typeInto(area: HTMLTextAreaElement, value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set
    setter?.call(area, value)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('文档卡渲染态直接编辑', () => {
  it('切到源码出现可编辑文本框，应用会写回并回到预览，且不发送', async () => {
    const host = await mountExpanded('原文')
    expect(host.querySelector('[data-source-editor]')).toBeNull()
    expect(host.querySelector('[data-edit-toggle]')).not.toBeNull()
    await act(async () => { button(host, 'source').click() })
    const area = host.querySelector<HTMLTextAreaElement>('[data-source-editor]')
    expect(area).not.toBeNull()
    expect(area?.readOnly).toBe(false)
    expect(area?.value).toBe('原文')
    await typeInto(area!, '改过的整篇')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-inline-apply]')?.click() })
    expect(saveCalls).toEqual([{ sessionId: 's1', path: 'doc.md', text: '改过的整篇' }])
    expect(sent).toEqual([])
    expect(host.querySelector('[data-source-editor]')).toBeNull()
    expect(button(host, 'preview').getAttribute('aria-selected')).toBe('true')
    expect(host.querySelector('[data-markdown]')?.textContent).toBe('改过的整篇')
  })

  it('源码里点取消不写回，并回到预览', async () => {
    const host = await mountExpanded('原文')
    await act(async () => { button(host, 'source').click() })
    const area = host.querySelector<HTMLTextAreaElement>('[data-source-editor]')!
    await typeInto(area, '不该被保存')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-inline-cancel]')?.click() })
    expect(saveCalls).toEqual([])
    expect(host.querySelector('[data-source-editor]')).toBeNull()
    expect(button(host, 'preview').getAttribute('aria-selected')).toBe('true')
    expect(host.querySelector('[data-markdown]')?.textContent).toBe('原文')
  })

  it('写回失败时留在源码、保留草稿并提示', async () => {
    failSave = true
    const host = await mountExpanded('原文')
    await act(async () => { button(host, 'source').click() })
    const area = host.querySelector<HTMLTextAreaElement>('[data-source-editor]')!
    await typeInto(area, '还在草稿里')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-inline-apply]')?.click() })
    expect(saveCalls).toEqual([])
    expect(host.querySelector<HTMLTextAreaElement>('[data-source-editor]')?.value).toBe('还在草稿里')
    expect(host.querySelector('[data-inline-error]')?.textContent).toContain('保存失败')
  })

  it('所见即所得里选中一段能就地编辑并写回整篇', async () => {
    const host = await mountExpanded('第一段\n\n第二段')
    await act(async () => { button(host, 'wysiwyg').click() })
    const block = host.querySelector<HTMLElement>('[data-md-block="0"]')
    expect(block?.textContent).toBe('第一段')
    const range = document.createRange()
    range.selectNodeContents(block!)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    await act(async () => { document.dispatchEvent(new Event('selectionchange')) })
    expect(host.querySelector('[data-edit-block]')?.textContent).toBe('编辑这段')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-edit-block]')?.click() })
    const area = host.querySelector<HTMLTextAreaElement>('[data-block-editor]')
    expect(area?.value).toBe('第一段')
    await typeInto(area!, '改过')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-inline-tools="block"] [data-inline-apply]')?.click() })
    expect(saveCalls).toEqual([{ sessionId: 's1', path: 'doc.md', text: '改过\n\n第二段' }])
    expect(sent).toEqual([])
    expect(host.querySelector('[data-block-editor]')).toBeNull()
    expect(button(host, 'preview').getAttribute('aria-selected')).toBe('true')
  })

  it('有未保存修改时切走会先出卡片内确认条', async () => {
    const host = await mountExpanded('原文')
    await act(async () => { button(host, 'source').click() })
    const area = host.querySelector<HTMLTextAreaElement>('[data-source-editor]')!
    await typeInto(area, '还没应用')
    await act(async () => { button(host, 'preview').click() })
    const bar = host.querySelector('[data-leave-confirm]')
    expect(bar).not.toBeNull()
    expect(bar?.textContent).toContain('放弃并离开')
    expect(bar?.textContent).toContain('继续编辑')
    expect(saveCalls).toEqual([])
    expect(host.querySelector('[data-source-editor]')).not.toBeNull()
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-leave-stay]')?.click() })
    expect(host.querySelector('[data-leave-confirm]')).toBeNull()
    expect(host.querySelector<HTMLTextAreaElement>('[data-source-editor]')?.value).toBe('还没应用')
    await act(async () => { button(host, 'wysiwyg').click() })
    expect(host.querySelector('[data-leave-confirm]')).not.toBeNull()
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-leave-discard]')?.click() })
    expect(saveCalls).toEqual([])
    expect(host.querySelector('[data-source-editor]')).toBeNull()
    expect(button(host, 'wysiwyg').getAttribute('aria-selected')).toBe('true')
  })

  it('截断正文点应用不会调用写回', async () => {
    const host = await mountExpanded('只读到前面', { lines: MARKDOWN_READ_LINE_CAP, eof: false })
    expect(host.querySelector('[data-truncated]')).not.toBeNull()
    await act(async () => { button(host, 'source').click() })
    expect(host.querySelector('[data-source-editor]')).toBeNull()
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-inline-apply]')?.click() })
    expect(saveCalls).toEqual([])
    expect(host.querySelector('[data-inline-error]')?.textContent).toContain('大编辑区')
  })

  it('有未应用编辑时整组收起不发生', async () => {
    const host = await mountExpanded('原文')
    await act(async () => { button(host, 'source').click() })
    await typeInto(host.querySelector<HTMLTextAreaElement>('[data-source-editor]')!, '还没应用')
    await act(async () => { setFilesOpen('s1', false) })
    expect(host.querySelector('[data-markdown-turn]')).not.toBeNull()
    expect(host.querySelector<HTMLTextAreaElement>('[data-source-editor]')?.value).toBe('还没应用')
    expect(host.querySelector('[data-group-leave]')?.textContent).toContain('先不收起')
    expect(saveCalls).toEqual([])
  })

  it('两段正文相同时改点中的那一段', async () => {
    const host = await mountExpanded('同样\n\n同样')
    await act(async () => { button(host, 'wysiwyg').click() })
    const block = host.querySelector<HTMLElement>('[data-md-block="1"]')
    const range = document.createRange()
    range.selectNodeContents(block!)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    await act(async () => { document.dispatchEvent(new Event('selectionchange')) })
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-edit-block]')?.click() })
    const area = host.querySelector<HTMLTextAreaElement>('[data-block-editor]')
    expect(area?.value).toBe('同样')
    await typeInto(area!, '改过')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-inline-tools="block"] [data-inline-apply]')?.click() })
    expect(saveCalls).toEqual([{ sessionId: 's1', path: 'doc.md', text: '同样\n\n改过' }])
  })

  it('放弃当前段后可以编辑下一段', async () => {
    const host = await mountExpanded('第一段\n\n第二段')
    await act(async () => { button(host, 'wysiwyg').click() })
    await act(async () => { host.querySelector<HTMLElement>('[data-md-block="0"]')?.click() })
    await typeInto(host.querySelector<HTMLTextAreaElement>('[data-block-editor]')!, '先改')
    await act(async () => { host.querySelector<HTMLElement>('[data-md-block="1"]')?.click() })
    expect(host.querySelector('[data-leave-confirm]')).not.toBeNull()
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-leave-discard]')?.click() })
    expect(host.querySelector('[data-inline-error]')).toBeNull()
    expect(host.querySelector<HTMLTextAreaElement>('[data-block-editor]')?.value).toBe('第二段')
  })

  it('有未保存修改时路径栏编辑先确认', async () => {
    const host = await mountExpanded('原文')
    const opened: string[] = []
    window.addEventListener('chat-power:edit-workspace', () => { opened.push('open') })
    await act(async () => { button(host, 'source').click() })
    await typeInto(host.querySelector<HTMLTextAreaElement>('[data-source-editor]')!, '草稿')
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-edit-toggle]')?.click() })
    expect(opened).toEqual([])
    expect(host.querySelector('[data-leave-confirm]')).not.toBeNull()
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-leave-discard]')?.click() })
    expect(opened).toEqual(['open'])
  })
})
