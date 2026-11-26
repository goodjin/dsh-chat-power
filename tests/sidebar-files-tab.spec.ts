// @vitest-environment jsdom
/**
 * 右侧栏 files tab 的注册与正文（方案文档测试点 1、2、4）。
 *
 * 钉住：
 * 1. 注册接线：`sidebarRightTabs.register` 以 kind:'files', priority:'extension' 调用一次，
 *    dispose 解注；正文 slot 以本插件 id 为 key 注册。
 * 2. 点文件开编辑卡：`SidebarFilesBody` 点文件行 → `openComposerEdit` 被调，
 *    不调用 `ctx.sidebarRight.openResource` / `openTab`。
 * 4. 当前文件同步：右侧树与会话区树共用 `currentEditingPath`。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSidebarFilesTab, SIDEBAR_FILES_TAB_ID, parseFileAddress } from '../src/sidebar-files-tab.tsx'
import { currentEditingPath } from '../src/current-editing-path.ts'
import { closeComposerEdit, openComposerEdit } from '../src/composer-edit-state.ts'

const flush = async (): Promise<void> => {
  await act(async () => { await Promise.resolve() })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
}

let container: HTMLDivElement | undefined
afterEach(() => {
  container?.remove()
  container = undefined
})

/** 假 remote：列目录回两行（src 目录 + main.ts 文件）。 */
const remoteWithListing = () => ({
  workspaceFiles: {
    list: async () => ({
      ok: true,
      value: {
        entries: [
          { name: 'src', type: 'directory' },
          { name: 'main.ts', type: 'file', size: 120 },
        ],
        truncated: false,
      },
    }),
  },
})

/** 假 readers：statSize / revealFile / sendToSession / createSession 桩。 */
const fakeReaders = () => ({
  statSize: async () => 120,
  revealFile: async () => {},
  sendToSession: async () => {},
  createSession: async () => 'new-session',
  readPage: async () => ({ text: 'file content', lines: 2, eof: true }),
})

describe('注册接线（测试点 1）', () => {
  it('sidebarRightTabs.register 以 kind:files, priority:extension 调用一次', () => {
    const registered: Record<string, unknown>[] = []
    const tabs = {
      register(def: Record<string, unknown>) {
        registered.push(def)
        return () => {}
      },
    }
    const slots = { inject: vi.fn(() => () => {}), register: vi.fn(() => () => {}) }
    const ctx = {
      effect: (fn: () => unknown) => fn(),
      slots,
      get: (name: string) => name === 'sidebarRightTabs' ? tabs : undefined,
      logger: undefined,
    }
    registerSidebarFilesTab(ctx as never)
    expect(registered).toHaveLength(1)
    expect(registered[0]).toMatchObject({ id: SIDEBAR_FILES_TAB_ID, kind: 'files', priority: 'extension' })
    // 正文 slot 以本插件 id 为 key 注册。
    expect(slots.inject).toHaveBeenCalledWith('sidebar.right.pane.tab', expect.any(Function))
  })

  it('正文 slot 以本插件 id 为 key 注册（keyed slot）', () => {
    let registerOptions: Record<string, unknown> | undefined
    const slots = { inject: vi.fn(() => () => {}), register: vi.fn((opts: Record<string, unknown>) => { registerOptions = opts; return () => {} }) }
    const ctx = {
      effect: () => () => {},
      slots,
      get: () => undefined,
      logger: undefined,
    }
    registerSidebarFilesTab(ctx as never)
    const injectCall = (slots.inject as ReturnType<typeof vi.fn>).mock.calls[0]!
    expect(injectCall[0]).toBe('sidebar.right.pane.tab')
    // 执行 inject 回调，拿到 register 的 options。
    const injectCallback = injectCall[1] as () => unknown
    injectCallback()
    expect(registerOptions).toMatchObject({ name: 'sidebar.right.pane.tab', key: SIDEBAR_FILES_TAB_ID })
  })

  it('cordis.patch.yml / package.json dsh 段不变（右侧栏注册在浏览器半边，不需新宿主行）', () => {
    const pkg = require('../package.json')
    expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml')
  })
})

describe('地址拆解（parseFileAddress）', () => {
  it('拆出会话号与相对路径', () => {
    expect(parseFileAddress('dsh-resource://file/session/s1/src/main.ts')).toEqual({ sessionId: 's1', path: 'src/main.ts' })
  })
  it('百分号编码的会话号与路径解码', () => {
    expect(parseFileAddress('dsh-resource://file/session/s%201/a%20b.md')).toEqual({ sessionId: 's 1', path: 'a b.md' })
  })
  it('不是会话文件地址时 undefined', () => {
    expect(parseFileAddress('dsh-resource://file/other/x')).toBeUndefined()
    expect(parseFileAddress('https://example.com')).toBeUndefined()
  })
})

describe('点文件开编辑卡（测试点 2）', () => {
  it('右侧栏树点文件行 → openComposerEdit 被调（编辑卡打开），不调 openResource/openTab', async () => {
    const openResource = vi.fn()
    const openTab = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'dsh-resource://file/session/s1/src/main.ts' },
        signal: { aborted: false },
        actions: { openResource, openTab, close: () => {} },
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: remoteWithListing,
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        sessionRootOf: () => '/root',
      }))
    })
    await flush()
    // 点 main.ts 行。
    const row = container.querySelector('[data-files-path="main.ts"] button') as HTMLElement
    await act(async () => { row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    await flush()
    // openComposerEdit 被调（编辑卡打开）——读文件是异步的，等一下。
    const { getComposerEdit } = await import('../src/composer-edit-state.ts')
    // 读文件 → openComposerEdit 是异步链，给足时间。
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
    expect(getComposerEdit('s1')).toBeDefined()
    // 不走 openResource / openTab。
    expect(openResource).not.toHaveBeenCalled()
    expect(openTab).not.toHaveBeenCalled()
  })
})

describe('当前编辑路径（测试点 4）', () => {
  it('openComposerEdit 打开时写入 currentEditingPath，closeComposerEdit 关闭时清除', () => {
    const sid = 'test-session-' + Math.random().toString(36).slice(2)
    const opened = openComposerEdit({ sessionId: sid, title: 'a.md', text: 'x', path: 'a.md',
      send: async () => {}, save: async () => {} })
    expect(opened).toBe(true)
    expect(currentEditingPath.get(sid)).toBe('a.md')
    closeComposerEdit(sid)
    expect(currentEditingPath.get(sid)).toBeUndefined()
  })

  it('currentEditingPath 按会话隔离', () => {
    currentEditingPath.set('sA', 'a.md')
    currentEditingPath.set('sB', 'b.md')
    expect(currentEditingPath.get('sA')).toBe('a.md')
    expect(currentEditingPath.get('sB')).toBe('b.md')
    currentEditingPath.set('sA', undefined)
    expect(currentEditingPath.get('sA')).toBeUndefined()
    expect(currentEditingPath.get('sB')).toBe('b.md')
    currentEditingPath.set('sB', undefined)
  })
})
