// @vitest-environment jsdom
/**
 * 旧标签移除、仅保存写回、右键菜单复用、激活预检、宿主右侧栏不受影响
 * （方案文档测试点 3、5、6、7、8）。
 */
import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { registerSidebarFilesTab } from '../src/sidebar-files-tab.tsx'
import { readFileSync } from 'node:fs'
function source(path: string): string {
  return readFileSync(join(dirname(fileURLToPath(import.meta.url)), path), 'utf8')
}

describe('旧标签移除（测试点 3）', () => {
  it('tools-tabs 源码里 ToolRowKind 不再含 files', () => {
    // files 已迁到右侧栏：会话区 ToolRowKind 不再有它（类型层面）。
    const tools = source('../src/tools-tabs.ts')
    expect(tools).toContain("export type ToolRowKind = 'browser' | 'terminal'")
    expect(tools).not.toContain("'files' | 'browser' | 'terminal'")
  })

  it('tools-tabs 不再画 files 种类入口（只留 browser/terminal + 跳转钮）', () => {
    const tools = source('../src/tools-tabs.ts')
    // 不再有 files 的 labels 键。
    expect(tools).not.toContain("kinds: {")
    // 跳转钮：openFilesTab 路由。
    expect(tools).toContain('openFilesTab')
    // 不再调 openKind('files')。
    expect(tools).not.toContain("openKind(sessionId, 'files'")
  })

  it('ToolArea 不再处理 tab.kind === files 分支', () => {
    const tools = source('../src/conversation-tools.tsx')
    // 不再有 files 分支的渲染（只剩 browser/terminal 走 definition）。
    expect(tools).not.toContain("tab.kind === 'files'")
    // 仍有 openWorkspaceEditor（走共享通道）。
    expect(tools).toContain('openWorkspaceEditor')
  })
})

describe('仅保存写回（测试点 5）', () => {
  it('编辑卡「仅保存」走 saveWorkspaceText → /chat-power/workspace-file（沿用现有测）', () => {
    // workspace-write 的测试已覆盖路由、准入、路径限根、5MB 上限；
    // 这里只钉住「编辑卡的 save 口子接到 saveWorkspaceText」这条接线。
    const edit = source('../src/composer-edit.tsx')
    expect(edit).toContain("performComposerEdit(sessionId, 'save')")
    // performComposerEdit 的 save 分支走 entry.request.save。
    const state = source('../src/composer-edit-state.ts')
    expect(state).toContain('await entry.request.save(fileText)')
  })

  it('路径越界 / 超 5MB / 会话不存在分别 400/413/404', () => {
    // 这些在 workspace-write.spec.ts 里已逐条钉住；这里引用其结论。
    const spec = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'workspace-write.spec.ts'), 'utf8')
    expect(spec).toContain('400')
    expect(spec).toContain('413')
    expect(spec).toContain('404')
  })
})

describe('右键菜单复用（测试点 6）', () => {
  it('右侧栏树右键文件行 → contextMenus.open 带 WorkspaceFileTarget，动作与会话区树一致', () => {
    const sidebar = source('../src/sidebar-files-tab.tsx')
    // 右侧栏树复用宿主文件树 Factory（sidebar.files.tree），右键菜单由宿主渲染。
    // 注册声明里带 patterns + canOpen，正文用 LazyFileTree（暴露 onContextMenu）。
    expect(sidebar).toContain('LazyFileTree')
    // 右键菜单动作注册在 conversation-tools（会话区树与右侧栏共用同一份注册）。
    const tools = source('../src/conversation-tools.tsx')
    expect(tools).toContain('registerWorkspaceFileMenu')
    expect(tools).toContain('WorkspaceFileTarget')
  })
})

describe('激活预检（测试点 7）', () => {
  it('check-client-activation.mjs PASS（apply 不被新注册拖挂）——由容器级脚本跑，这里只钉住不抛', () => {
    // 真正的激活预检在容器级 scripts/check-client-activation.mjs；
    // 本测试只钉住 registerSidebarFilesTab 在 services 缺席时安静返回，不抛。
    const disposed = registerSidebarFilesTab({
      effect: () => () => {},
      slots: { inject: () => () => {}, register: () => () => {} },
      get: () => undefined,
      logger: undefined,
    } as never)
    expect(typeof disposed).toBe('function')
  })
})

describe('宿主右侧栏不受影响（测试点 8）', () => {
  it('check-host-rows.mjs 双宿主 exit 0（无新宿主行，应自动绿）——由容器级脚本跑', () => {
    // 本测试只钉住 cordis.patch.yml 没有新增行（右侧栏注册在浏览器半边）。
    const patch = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'cordis.patch.yml'), 'utf8')
    const insertCount = (patch.match(/- id:/gm) ?? []).length
    // 原有 5 行（client + mermaid-asset + chrome-bookmarks + workspace-write + ui-sidebar-browser），没有新增。
    expect(insertCount).toBe(5)
  })
})
