// @vitest-environment jsdom
/**
 * 右侧栏 files tab 的注册与正文（方案文档测试点 1、2、4 + 预览优先回归）。
 *
 * 钉住：
 * 1. 注册接线：`sidebarRightTabs.register` 以 kind:'files', priority:'extension' 调用一次，
 *    dispose 解注；正文 slot 以本插件 id 为 key 注册。
 * 2. 点文件**预览优先**：`SidebarFilesBody` 点文件行 / 键盘 Enter → 会话主区域开
 *    只读预览标签（text 档、会话文件地址），**不建** file-edit 标签、不建编辑事务
 *    （不调 openComposerEdit）、输入框草稿没人碰；行尾悬浮「编辑」钮 = 显式编辑
 *    通道（openWorkspaceFileForEdit）→ file-edit 标签 + 编辑事务。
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
  it('sidebarRightTabs.register 以 kind:files, priority:extension 调用一次，且带 guide', () => {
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
    // 引导入口：extension 接管 builtin files 后，builtin 的 guide 被遮蔽，
    // + 号菜单里「文件」入口消失。补一条 guide 让入口回来。
    const def = registered[0]!
    expect(Array.isArray(def.guide)).toBe(true)
    const guide = (def.guide as Record<string, unknown>[])[0]!
    expect(guide.id).toBe('workspace')
    expect(guide.order).toBe(10)
    expect(typeof guide.title).toBe('function')
    expect((guide.title as () => string)()).toBe('文件')
    expect(typeof guide.description).toBe('function')
    expect((guide.description as () => string)()).toBe('浏览工作区文件，点文件在会话区打开预览')
    // 正文 slot 以本插件 id 为 key 注册。
    expect(slots.inject).toHaveBeenCalledWith('sidebar.right.pane.tab', expect.any(Function))
  })

  it('sidebarRightTabs.register 以 kind:files, priority:extension 调用一次（不含 guide 断言）', () => {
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

describe('点文件预览优先（测试点 2）', () => {
  it('右侧栏树点文件行 → 会话主区域开只读预览标签；不建 file-edit 标签、不建编辑事务', async () => {
    // 反向钉子：预览落会话主区域，绝不调宿主 sidebarRight 的 openResource/openTab
    // （那会把预览塞回右侧栏；这是旧版「点文件开编辑卡」用例里的断言，保留）。
    const openResource = vi.fn()
    const openTab = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const sid = 'pv-click'
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: `dsh-resource://file/session/${sid}/main.ts` },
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
    const { toolsState } = await import('../src/tools-state.ts')
    const { getComposerEdit } = await import('../src/composer-edit-state.ts')
    const snapshot = toolsState.get(sid)
    // 预览标签：text 档、内容标识 = 会话文件地址（宿主 Document Preview 同一份渲染）、已激活。
    const previewTab = snapshot.tabs.find(t => t.kind === 'text')
    expect(previewTab).toBeDefined()
    expect(previewTab!.contentId).toBe(`dsh-resource://file/session/${sid}/main.ts`)
    expect(previewTab!.title).toBe('main.ts')
    expect(snapshot.active).toBe(previewTab!.id)
    // 不建 file-edit 标签、不建任何编辑事务（openComposerEdit 未被调）。
    expect(snapshot.tabs.some(t => t.kind === 'file-edit')).toBe(false)
    for (const tab of snapshot.tabs) expect(getComposerEdit(tab.id)).toBeUndefined()
    // 不调宿主 sidebarRight 的 openResource / openTab。
    expect(openResource).not.toHaveBeenCalled()
    expect(openTab).not.toHaveBeenCalled()
    await act(async () => root.unmount())
  })

  it('键盘 Enter 与点行同路：会话主区域开预览，不进编辑', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const sid = 'pv-keyboard'
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: `dsh-resource://file/session/${sid}/src/main.ts` },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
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
    // 展开目录、聚焦文件行、按 Enter。
    const dirRow = container.querySelector('[data-files-path="src"] button') as HTMLElement
    await act(async () => { dirRow.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    await flush()
    const row = container.querySelector('[data-files-path="src/main.ts"] button') as HTMLElement
    expect(row).not.toBeNull()
    await act(async () => { row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    await flush()
    const { toolsState } = await import('../src/tools-state.ts')
    const snapshot = toolsState.get(sid)
    const previewTab = snapshot.tabs.find(t => t.kind === 'text')
    expect(previewTab).toBeDefined()
    expect(previewTab!.contentId).toBe(`dsh-resource://file/session/${sid}/src/main.ts`)
    expect(snapshot.active).toBe(previewTab!.id)
    expect(snapshot.tabs.some(t => t.kind === 'file-edit')).toBe(false)
    await act(async () => root.unmount())
  })

  it('行尾悬浮「编辑」钮 → 显式编辑通道：file-edit 标签 + 编辑事务（openWorkspaceFileForEdit）', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const sid = 'pv-explicit-edit'
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: `dsh-resource://file/session/${sid}/main.ts` },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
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
    // 行控件（多选框 + 悬浮编辑钮）由 decorateRow 补挂，编辑钮带 data-chat-file-edit。
    const editButton = container.querySelector('[data-chat-file-edit][data-chat-file-path="main.ts"]') as HTMLElement
    expect(editButton).not.toBeNull()
    await act(async () => { editButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    // 读文件 → 开编辑事务是异步链，给足时间。
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
    const { toolsState } = await import('../src/tools-state.ts')
    const { getComposerEdit } = await import('../src/composer-edit-state.ts')
    const fileEditTab = toolsState.get(sid).tabs.find(t => t.kind === 'file-edit')
    expect(fileEditTab).toBeDefined()
    expect(getComposerEdit(fileEditTab!.id)).toBeDefined()
    await act(async () => root.unmount())
  })
})

describe('右键菜单（追加需求）', () => {
  it('右侧栏树右键文件行 → contextMenus.open 带 WorkspaceFileTarget（复制路径动作）', async () => {
    const open = vi.fn()
    const contextMenus = { open, register: vi.fn(() => () => {}) }
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'dsh-resource://file/session/s1/src/main.ts' },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: remoteWithListing,
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        contextMenus,
        sessionRootOf: () => '/root',
      }))
    })
    await flush()
    // 右键 main.ts 行。
    const row = container.querySelector('[data-files-path="main.ts"] button') as HTMLElement
    await act(async () => {
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 40 }))
    })
    await flush()
    // contextMenus.open 被调，target 是 WorkspaceFileTarget（文件行）。
    expect(open).toHaveBeenCalledOnce()
    const [target, point] = open.mock.calls[0] as [{ kind: string; value: { sessionId: string; path: string; directory: boolean } }, { x: number; y: number }]
    expect(target.kind).toBe('chat-power.workspace-file')
    expect(target.value).toEqual({ sessionId: 's1', path: 'main.ts', directory: false })
    expect(point).toEqual({ x: 20, y: 40 })
  })

  it('右侧栏树右键目录行 → target.directory=true（在本机显示动作可用）', async () => {
    const open = vi.fn()
    const contextMenus = { open, register: vi.fn(() => () => {}) }
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'dsh-resource://file/session/s1/placeholder' },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    // 列目录回一个目录行。
    const remoteWithDir = () => ({
      workspaceFiles: {
        list: async () => ({
          ok: true,
          value: { entries: [{ name: 'src', type: 'directory' }], truncated: false },
        }),
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: remoteWithDir,
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        contextMenus,
        sessionRootOf: () => '/root',
      }))
    })
    await flush()
    // 右键 src 目录行。
    const row = container.querySelector('[data-files-path="src"] button') as HTMLElement
    await act(async () => {
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 8 }))
    })
    await flush()
    expect(open).toHaveBeenCalledOnce()
    const [target] = open.mock.calls[0] as [{ kind: string; value: { directory: boolean } }]
    expect(target.kind).toBe('chat-power.workspace-directory')
    expect(target.value.directory).toBe(true)
  })

  it('contextMenus 缺席时右键不抛错（菜单静默不弹）', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'dsh-resource://file/session/s1/src/main.ts' },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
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
    const row = container.querySelector('[data-files-path="main.ts"] button') as HTMLElement
    // 不传 contextMenus：右键不应抛错。
    await act(async () => {
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    })
    await flush()
    // 没有抛错即通过（菜单不弹）。
    expect(true).toBe(true)
  })

  it('右键菜单动作作用于右键的那个文件路径（菜单项动作正确）', async () => {
    // 菜单动作由 conversation-tools 注册的同一对 kind 解析；这里钉住
    // registerWorkspaceFileMenu 的 actionsFor 对文件/目录分别给出正确动作。
    const { actionsFor, targetOf } = await import('../src/file-tree-menu.ts')
    const calls: string[] = []
    const handlers = {
      copyPath: (path: string) => { calls.push('copy:' + path) },
      reveal: (path: string) => { calls.push('reveal:' + path) },
      absolutePath: (_sessionId: string, path: string) => '/root/' + path,
    }
    // 文件行：复制路径。
    const fileActions = actionsFor({ sessionId: 's1', path: 'a.md', directory: false }, handlers)
    const copyFile = fileActions.find(a => a.id === 'copy-path')!
    copyFile.run()
    // 目录行：复制路径 + 在本机显示。
    const dirActions = actionsFor({ sessionId: 's1', path: 'src', directory: true }, handlers)
    const revealDir = dirActions.find(a => a.id === 'reveal')!
    revealDir.run()
    expect(calls).toEqual(['copy:/root/a.md', 'reveal:/root/src'])
    // targetOf 解出会话与路径。
    expect(targetOf({ kind: 'chat-power.workspace-file', value: { sessionId: 's1', path: 'a.md', directory: false } }))
      .toEqual({ sessionId: 's1', path: 'a.md', directory: false })
  })
})

describe('remote 注入（回归：bodyProps.remote 缺失）', () => {
  it('bodyProps 不含 remote 时，正文仍用注册闭包注入的 remote 列目录', async () => {
    // 宿主 keyed slot 的 ownerProps 是空对象（renderSlot(seat, {}, ...)），
    // bodyProps.remote 不存在。正文必须用注册闭包注入的 remote（与会话区树同一份）。
    const listCalls: Array<[string, string]> = []
    const remoteWithListing = () => ({
      workspaceFiles: {
        list: async (sessionId: string, path: string) => {
          listCalls.push([sessionId, path])
          return { ok: true, value: { entries: [{ name: 'a.ts', type: 'file' }], truncated: false } }
        },
      },
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'dsh-resource://file/session/s1/src' },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: remoteWithListing,
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        sessionRootOf: () => '/root',
        // 不传 contextMenus：右键不弹菜单（降级）。
      }))
    })
    await flush()
    // 目录列出来了（list 被以正确 sessionId 与路径调用）。
    expect(listCalls).toContainEqual(['s1', '.'])
    expect(container.querySelector('[data-files-path="a.ts"]')).not.toBeNull()
  })
})

describe('当前编辑路径（测试点 4）', () => {
  it('openComposerEdit 打开时写入 currentEditingPath，closeComposerEdit 关闭时清除', () => {
    const sid = 'test-session-' + Math.random().toString(36).slice(2)
    const tabId = 'tab-' + Math.random().toString(36).slice(2)
    const opened = openComposerEdit({ sessionId: sid, tabId, title: 'a.md', text: 'x', path: 'a.md',
      send: async () => {}, save: async () => {} })
    expect(opened).toBe(true)
    expect(currentEditingPath.get(sid, tabId)).toBe('a.md')
    expect(currentEditingPath.activePathOf(sid)).toBe('a.md')
    closeComposerEdit(tabId)
    expect(currentEditingPath.get(sid, tabId)).toBeUndefined()
    expect(currentEditingPath.activePathOf(sid)).toBeUndefined()
  })

  it('currentEditingPath 按会话隔离，多标签下 activePathOf 取活动标签', () => {
    const sA = 'sA-' + Math.random().toString(36).slice(2)
    const sB = 'sB-' + Math.random().toString(36).slice(2)
    const tabA1 = 'tabA1-' + Math.random().toString(36).slice(2)
    const tabA2 = 'tabA2-' + Math.random().toString(36).slice(2)
    currentEditingPath.set(sA, tabA1, 'a.md')
    currentEditingPath.set(sB, 'tabB1', 'b.md')
    expect(currentEditingPath.get(sA, tabA1)).toBe('a.md')
    expect(currentEditingPath.get(sB, 'tabB1')).toBe('b.md')
    // 活动标签 = 最后写入的那条（openComposerEdit 的顺序：先 A1 后 A2）。
    currentEditingPath.set(sA, tabA2, 'a2.md')
    expect(currentEditingPath.activePathOf(sA)).toBe('a2.md')
    // 清掉活动标签后退回上一条。
    currentEditingPath.set(sA, tabA2, undefined)
    expect(currentEditingPath.activePathOf(sA)).toBe('a.md')
    expect(currentEditingPath.activePathOf(sB)).toBe('b.md')
    currentEditingPath.set(sA, tabA1, undefined)
    expect(currentEditingPath.activePathOf(sA)).toBeUndefined()
    expect(currentEditingPath.activePathOf(sB)).toBe('b.md')
    currentEditingPath.set(sB, 'tabB1', undefined)
  })
})

describe('guide 入口回退当前会话（回归：sidebar://files 不带 sessionId）', () => {
  it('地址是 sidebar://files（guide 入口）→ 用 currentSession 的会话 id 列目录，不报失败', async () => {
    const list = vi.fn(async () => ({
      ok: true,
      value: {
        entries: [
          { name: 'src', type: 'directory' },
          { name: 'main.ts', type: 'file', size: 10 },
        ],
        truncated: false,
      },
    }))
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'sidebar://files' },   // guide 入口：不带 sessionId
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: () => ({ workspaceFiles: { list } }),
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        sessionRootOf: () => '/root',
        currentSession: { get: () => 'sess-front', subscribe: () => () => {} },
      }))
    })
    await flush()
    // 不报失败提示。
    expect(container.querySelector('[role="alert"]')).toBeNull()
    // list 以当前前台会话 id 与根目录 '.' 调用。
    expect(list).toHaveBeenCalledWith('sess-front', '.')
    // 目录条目画出。
    expect(container.querySelector('[data-files-path="main.ts"]')).not.toBeNull()
  })

  it('地址带 sessionId 时优先用地址里的，不被当前会话覆盖', async () => {
    const list = vi.fn(async () => ({
      ok: true,
      value: { entries: [{ name: 'main.ts', type: 'file', size: 10 }], truncated: false },
    }))
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'dsh-resource://file/session/s2/src/main.ts' },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: () => ({ workspaceFiles: { list } }),
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        sessionRootOf: () => '/root',
        currentSession: { get: () => 'sess-front', subscribe: () => () => {} },
      }))
    })
    await flush()
    // 用地址里的 s2，不是当前会话 sess-front。
    expect(list).toHaveBeenCalledWith('s2', '.')
  })

  it('地址不带 sessionId 且 currentSession 也拿不到 → 报失败提示', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'sidebar://files' },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: remoteWithListing,
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        sessionRootOf: () => '/root',
        // 不提供 currentSession。
      }))
    })
    await flush()
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
  })
})

describe('点文件折叠右侧栏（追加需求）', () => {
  it('右侧栏树点文件行 → sidebarRight.isExpanded() 为 true 时调 toggleExpanded 折叠整列', async () => {
    const toggleExpanded = vi.fn()
    const isExpanded = vi.fn(() => true)
    const sidebarRight = { isExpanded, toggleExpanded }
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'dsh-resource://file/session/s1/src/main.ts' },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: remoteWithListing,
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        sessionRootOf: () => '/root',
        sidebarRight,
      }))
    })
    await flush()
    // 点 main.ts 行。
    const row = container.querySelector('[data-files-path="main.ts"] button') as HTMLElement
    await act(async () => { row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    await flush()
    // isExpanded 被调（判断当前是否展开）。
    expect(isExpanded).toHaveBeenCalled()
    // toggleExpanded 被调（折叠整列）。
    expect(toggleExpanded).toHaveBeenCalled()
  })

  it('sidebarRight.isExpanded() 为 false 时不调 toggleExpanded（避免反向展开）', async () => {
    const toggleExpanded = vi.fn()
    const isExpanded = vi.fn(() => false)
    const sidebarRight = { isExpanded, toggleExpanded }
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: 'dsh-resource://file/session/s1/src/main.ts' },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    await act(async () => {
      root.render(createElement(SidebarFilesBody, {
        useTabInfo: tabInfo,
        remote: remoteWithListing,
        readers: fakeReaders() as never,
        shellOf: () => undefined,
        sessionRootOf: () => '/root',
        sidebarRight,
      }))
    })
    await flush()
    const row = container.querySelector('[data-files-path="main.ts"] button') as HTMLElement
    await act(async () => { row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    await flush()
    // isExpanded 被调，但 toggleExpanded 不调（已经折叠着，不需要再 toggle）。
    expect(isExpanded).toHaveBeenCalled()
    expect(toggleExpanded).not.toHaveBeenCalled()
  })

  it('sidebarRight 缺席时点文件不抛错（预览照常打开，不折叠）', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const { SidebarFilesBody } = await import('../src/sidebar-files-tab.tsx')
    const sid = 'pv-no-sidebar'
    const tabInfo = () => ({
      tab: {
        id: 'tab1', visible: true,
        navigation: { address: `dsh-resource://file/session/${sid}/src/main.ts` },
        signal: { aborted: false },
        actions: { openResource: vi.fn(), openTab: vi.fn(), close: () => {} },
      },
    })
    // 不传 sidebarRight。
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
    // 展开目录后再点文件行（src/main.ts 在 src 目录下）。
    const dirRow = container.querySelector('[data-files-path="src"] button') as HTMLElement
    await act(async () => { dirRow.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    await flush()
    const row = container.querySelector('[data-files-path="src/main.ts"] button') as HTMLElement
    expect(row).not.toBeNull()
    // 不应抛错。
    await act(async () => { row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    await flush()
    // 预览仍然打开（text 标签就位）。
    const { toolsState } = await import('../src/tools-state.ts')
    const snapshot = toolsState.get(sid)
    expect(snapshot.tabs.some(t => t.kind === 'text')).toBe(true)
    await act(async () => root.unmount())
  })
})
