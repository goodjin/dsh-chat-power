/**
 * 右侧栏 files tab：接管宿主内置 `files` kind（extension 优先级），正文画一棵
 * 复用会话区同款的懒加载文件树（`LazyFileTree`）。
 *
 * 为什么接管内置 kind 而非新造：宿主「新增 tab → 文件」入口、引导页等既有语义
 * 会自动指向我们（【契约】sidebar-right「extension 接管 builtin」）；新造 kind 则
 * 那些入口仍走内置树，又回到「两份树并存」。注销 extension 后内置 `files` 恢复。
 *
 * 点文件**不**走 `ctx.sidebarRight.openResource`（那会落会话区文档预览）：
 * 走 `openWorkspaceFileForEdit`——读整篇后在中栏输入框上方打开编辑卡，编辑/复制/
 * 仅保存/发送/发送到新会话/打开文件夹全部是编辑卡自带的动作（【复用】）。
 *
 * 两棵树的「当前编辑文件」共用同一份真相源（`current-editing-path`），改一边
 * 另一边跟着变。
 */
import { createElement, useState } from 'react'
import { useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { LazyFileTree } from './file-tree-lazy.tsx'
import { openWorkspaceFileForEdit, type WorkspaceOpenFace } from './workspace-open.ts'
import { currentEditingPath } from './current-editing-path.ts'
import { checkedFiles, toolsNotice } from './checked-files.ts'
import { fallbackT } from './locales.ts'
import { createReferenceApplier, type InputShellFace } from './composer-references.ts'
import { createMarkdownTurnReaders, type MarkdownTurnReaders } from './markdown-turn-sources.ts'
import {
  DIRECTORY_MENU_KIND, FILE_MENU_KIND, type ContextMenusLike, type WorkspaceFileTarget,
} from './file-tree-menu.ts'

/** 本插件在右侧栏 tab 系统里的身份（包名是天然取值；与内置 `files` 的 id 不同）。 */
export const SIDEBAR_FILES_TAB_ID = '@goodjin2/dsh-chat-power-files'

/** 右侧栏 tab 正文拿到的框架钩子（宿主注入 `tabInfo` 的返回形状）。 */
interface TabInfoShape {
  readonly tab: {
    readonly id: string
    readonly visible: boolean
    readonly navigation: { readonly address: string }
    readonly signal: { readonly aborted: boolean }
    readonly actions: {
      openResource(address: string, options?: unknown): unknown
      openTab(kind: string, options?: unknown): unknown
      close(): unknown
    }
  }
}

/** 正文组件 props：宿主按定义 id 分发正文时，把框架钩子并进组件 props。 */
export interface SidebarFilesBodyProps {
  /** 框架注入的 tab 读取器（keyed slot 以 tabInfo 钩子注入）。 */
  readonly useTabInfo: () => TabInfoShape
  /** 列目录与读整篇要用的 remote（由注册闭包注入，不依赖宿主 bodyProps）。 */
  readonly remote?: () => unknown
  /** 发送 / 新建会话 / 在本机显示要用的 readers（由注册闭包注入）。 */
  readonly readers?: MarkdownTurnReaders
  /** 勾选 → 输入框引用要用的宿主输入外壳；缺席退回 execCommand。 */
  readonly shellOf?: (sessionId: string) => InputShellFace | undefined
  /** 右键菜单要用的宿主右键菜单服务；缺席则右键不弹菜单。 */
  readonly contextMenus?: ContextMenusLike
  /** 会话工作目录（根路径显示用）。 */
  readonly sessionRootOf: (sessionId: string) => string | undefined
  /**
   * 当前前台会话（由注册闭包注入，订阅 uiSession 实时取）。
   *
   * guide 入口（+ 号菜单「文件」）打开的 tab 地址是 `sidebar://files`（页面地址），
   * 不带 sessionId；这条路的语义是「给当前前台会话打开文件树」，所以正文回退到
   * 当前前台会话。地址里带 sessionId 的是「点文件链接打开」那条路，优先用地址里的。
   */
  readonly currentSession?: { get: () => string | undefined; subscribe: (listener: () => void) => () => void }
  /**
   * 宿主右侧栏服务（点文件后折叠整列用）。只取 isExpanded / toggleExpanded 两个方法；
   * 缺席时（测试或宿主未注入）点文件照常开编辑卡，不折叠。
   */
  readonly sidebarRight?: { isExpanded: () => boolean; toggleExpanded: () => unknown }
}

/**
 * 从 `dsh-resource://file/session/<会话>/<路径>` 里拆出会话号与相对路径。
 * @param address - 右侧栏文件地址。
 * @returns 会话号与路径；不是会话文件地址时 undefined。
 */
export function parseFileAddress(address: string): { sessionId: string; path: string } | undefined {
  const prefix = 'dsh-resource://file/session/'
  if (!address.startsWith(prefix)) return undefined
  const rest = address.slice(prefix.length)
  const slash = rest.indexOf('/')
  if (slash <= 0 || slash === rest.length - 1) return undefined
  try {
    return { sessionId: decodeURIComponent(rest.slice(0, slash)), path: decodeURIComponent(rest.slice(slash + 1)) }
  } catch { return undefined }
}

/**
 * 订阅当前前台会话 id，切会话自动重渲染。
 *
 * 与 conversation-tools 的 `useSyncExternalStore(ctx.get('uiSession').adapter.current.subscribe, currentId, currentId)`
 * 同款——`currentSession` 由注册闭包捕获 `ctx.get('uiSession')` 后提供 get/subscribe。
 *
 * @param currentSession - 取当前前台会话的面（闭包注入）；缺席返回 undefined。
 * @returns 当前前台会话 id；拿不到为 undefined。
 */
function useCurrentSessionId(currentSession: { get: () => string | undefined; subscribe: (listener: () => void) => () => void } | undefined): string | undefined {
  if (currentSession === undefined) return undefined
  return useSyncExternalStore(currentSession.subscribe, currentSession.get, currentSession.get)
}

/**
 * 右侧栏 files tab 正文：一棵懒加载文件树。
 *
 * 点文件行 = 打开会话区编辑卡（不是开预览）；多选框勾上把 `@路径` 写进输入框；
 * 行尾悬浮「编辑」钮 = 同一份打开编辑卡通道；右键菜单复用会话区树同一套
 * （`contextMenus` 服务 + `openFileMenu`，复制路径 / 在本机显示）。
 *
 * `remote` / `readers` 由注册闭包注入（与会话区树同一份 `ctx.get('remote')`），
 * 不依赖宿主 keyed slot 的 `ownerProps`——宿主 `renderSlot(seat, {}, ...)` 的
 * 第二个参数是空对象，`remote` 不在其中（2026-11-26 现场：右侧栏树报「无法读取
 * 工作区文件列表」）。
 *
 * sessionId 两个来源：地址里带（点文件链接 `dsh-resource://file/session/<sid>/...`）
 * 优先用地址里的；guide 入口（`sidebar://files` 不带 sessionId）回退到当前前台
 * 会话，订阅 `uiSession.adapter.current` 实时取（切会话自动重渲染，与
 * conversation-tools 同款）。
 */
export function SidebarFilesBody(props: SidebarFilesBodyProps): ReactNode {
  const { tab } = props.useTabInfo()
  const address = tab.navigation.address
  const parsed = parseFileAddress(address)
  // 地址里带 sessionId 就用地址里的（点文件链接那条路）；guide 入口的
  // `sidebar://files` 解析不出 → 回退到当前前台会话（订阅 uiSession 实时取）。
  const currentSessionId = useCurrentSessionId(props.currentSession)
  const sessionId = parsed?.sessionId ?? currentSessionId ?? ''
  const path = parsed?.path ?? ''
  // 当前编辑文件：与会话区树共用同一份真相源（composer-edit-state 按会话 + 标签
  // 持有）；多标签编辑下取活动标签那条路径，切标签高亮跟着变。
  const currentPath = useSyncExternalStore(currentEditingPath.subscribe,
    () => sessionId === '' ? undefined : currentEditingPath.activePathOf(sessionId),
    () => sessionId === '' ? undefined : currentEditingPath.activePathOf(sessionId))
  const remote = props.remote
  const readers = props.readers
  const face: WorkspaceOpenFace | undefined = remote !== undefined && readers !== undefined
    ? { remote, readers }
    : undefined
  // TODO 诊断：定位完删除
  const [diagInfo, setDiagInfo] = useState<string[]>(() => {
    const sb = props.sidebarRight
    return [
      `sidebarRight: ${sb === undefined ? 'undefined' : typeof sb}`,
      `keys: ${sb === undefined ? 'N/A' : JSON.stringify(Object.keys(sb))}`,
      `isExpanded类型: ${sb === undefined ? 'N/A' : typeof (sb as any).isExpanded}`,
      `toggleExpanded类型: ${sb === undefined ? 'N/A' : typeof (sb as any).toggleExpanded}`,
    ]
  })
  const openEdit = (target: string): void => {
    // TODO 诊断：定位完删除
    const sb = props.sidebarRight
    const isExpFn = sb !== undefined && typeof (sb as any).isExpanded === 'function'
    const isExpResult = isExpFn ? (sb as any).isExpanded() : 'N/A'
    const diag = [
      `[openEdit] sessionId=${sessionId}, target=${target}`,
      `sidebarRight: ${sb === undefined ? 'undefined' : typeof sb}`,
      `keys: ${sb === undefined ? 'N/A' : JSON.stringify(Object.keys(sb))}`,
      `isExpanded: ${isExpFn ? 'function' : typeof (sb as any)?.isExpanded}`,
      `isExpanded() = ${isExpResult}`,
      `将执行toggle: ${isExpFn && isExpResult === true}`,
    ]
    setDiagInfo(diag)
    console.log('[chat-power diagnose] openEdit:', ...diag)
    // --- 诊断结束 ---
    if (sessionId === '' || face === undefined) return
    openWorkspaceFileForEdit(face, sessionId, target)
    // 点文件后折叠右侧栏整列，中栏会话区变宽（用户需时再手动展开）。
    // 先判 isExpanded 再 toggle，避免 toggle 反向展开。sidebarRight 缺席时静默跳过。
    const sidebar = props.sidebarRight
    if (sidebar !== undefined && typeof sidebar.isExpanded === 'function' && typeof sidebar.toggleExpanded === 'function') {
      try { if (sidebar.isExpanded()) sidebar.toggleExpanded() } catch { /* 折叠失败不阻塞编辑卡 */ }
    }
  }
  // 右键菜单：与会话区树同一套（复制路径 / 在本机显示）。菜单由宿主渲染，
  // 我们只注册自己的动作（conversation-tools 里已注册到同一 contextMenus 服务、
  // 同一对 kind，这里不重复注册）。
  const openFileMenu = (target: WorkspaceFileTarget, point: { x: number; y: number }): void => {
    const menus = props.contextMenus
    if (menus === undefined || typeof menus.open !== 'function') return
    menus.open(
      { kind: target.directory ? DIRECTORY_MENU_KIND : FILE_MENU_KIND, value: target },
      point,
    )
  }
  // 勾选 → 输入框引用：优先宿主输入外壳，退回 execCommand（与会话区树同款）。
  const applyReference = createReferenceApplier({
    shellOf: id => {
      const shell = props.shellOf?.(id)
      return typeof shell === 'object' && shell !== null ? shell : undefined
    },
    insertViaCommand: text => {
      const composer = document.querySelector<HTMLElement>('[data-composer-input]')
      if (composer === null || typeof document.execCommand !== 'function') return false
      composer.focus()
      return document.execCommand('insertText', false, text)
    },
  })
  if (sessionId === '' || remote === undefined || readers === undefined) {
    return createElement('p', { role: 'alert' }, fallbackT('sidebarFiles.failed'))
  }
  // TODO 诊断：定位完删除
  const tree = createElement(LazyFileTree, {
    sessionId,
    remote,
    t: fallbackT,
    currentPath,
    rootPath: props.sessionRootOf(sessionId),
    onContextMenu: openFileMenu,
    onOpenFile: openEdit,
    // 多选框 + 悬浮编辑做进组件内部：右侧栏树不在 `data-chat-tools-session`
    // 容器内，DOM 覆盖层（file-tree-augment）会落空。
    controls: {
      checked: (id: string, target: string) => checkedFiles.has(id, target),
      onToggle: (id: string, target: string, on: boolean) => {
        if (!applyReference(id, target, on)) {
          toolsNotice.set(id, on ? '暂时无法写入输入框引用' : '输入框暂不可访问，未能移除该引用')
          return
        }
        checkedFiles.toggle(id, target, on)
        toolsNotice.clear(id)
      },
      onEdit: openEdit,
      statSize: (id: string, target: string) => readers.statSize(id, target),
      onBlockedOpen: (id: string, target: string, sizeBytes: number) => {
        toolsNotice.set(id, `文件 ${target.split('/').at(-1)}（${(sizeBytes / 1048576).toFixed(1)} MB）超过预览上限，已阻止打开；请在编辑器中查看或勾选后引用。`)
      },
    },
  })
  return createElement('div', null,
    // TODO 诊断：定位完删除——在右侧栏树顶部显示诊断信息
    createElement('pre', {
      style: {
        padding: '8px', margin: '4px', fontSize: '11px', lineHeight: '1.4',
        background: '#1a1a2e', color: '#e0e0e0', borderRadius: '4px',
        whiteSpace: 'pre-wrap', wordBreak: 'break-all', border: '1px solid #444',
      },
      'data-diagnose': 'sidebar-collapse',
    }, diagInfo.join('\n')),
    tree,
  )
}

/** 注册右侧栏 files tab 类型与正文要用的最小宿主面（真实 ctx 满足它，测试桩也满足）。 */
export interface SidebarFilesTabCtx {
  readonly effect: (callback: () => unknown, name?: string) => unknown
  readonly slots: {
    inject(key: string, callback: () => unknown): unknown
    register(options: Record<string, unknown>, component: unknown): unknown
  }
  readonly get: (name: string) => unknown
  readonly logger?: (name: string) => { info(message: string): void; warn(message: string): void }
}

/**
 * 注册扩展：接管内置 `files` kind + keyed 正文 slot + 右键菜单动作。重复注册会
 * throw，模块只调一次。
 * @param ctx - 浏览器半边上下文（与 registerConversationTools 同一份）。
 * @returns 清理函数（注册都挂在 ctx.effect 里，随插件卸载清理）。
 */
export function registerSidebarFilesTab(ctx: SidebarFilesTabCtx): () => void {
  const slots = ctx.slots
  if (typeof slots?.inject !== 'function') return () => {}
  const fallbackLog = { info: (): void => { /* 无 logger */ }, warn: (m: string): void => { console.warn(`[${name}] ${m}`) } }
  const log = ctx.logger !== undefined ? ctx.logger('sidebar-files-tab') : fallbackLog
  const effect = ctx.effect as (callback: () => unknown, label?: string) => (() => void)
  // remote / readers 由插件根 ctx 提供（与会话区树同一份），不依赖宿主 keyed slot
  // 的 ownerProps——宿主 renderSlot(seat, {}, ...) 的第二个参数是空对象，
  // workspaceFiles 不在其中（2026-11-26 现场：右侧栏树报「无法读取工作区文件列表」）。
  const remote = (): unknown => ctx.get('remote')
  const readers = createMarkdownTurnReaders(remote)
  // 右侧栏折叠服务（点文件后折叠整列用）；缺席时点文件照常开编辑卡，不折叠。
  const sidebarRight = ((): { isExpanded: () => boolean; toggleExpanded: () => unknown } | undefined => {
    try {
      const sb = ctx.get('sidebarRight') as
        | { isExpanded?: () => boolean; toggleExpanded?: () => unknown }
        | undefined
      if (sb === undefined || typeof sb.isExpanded !== 'function' || typeof sb.toggleExpanded !== 'function') return undefined
      return { isExpanded: () => sb.isExpanded!(), toggleExpanded: () => sb.toggleExpanded!() }
    } catch { return undefined }
  })()
  // 当前前台会话：guide 入口（sidebar://files 不带 sessionId）回退到它。
  // 与 conversation-tools currentId 同款，但订阅随渲染实时走（切会话自动重渲染）。
  const currentSession = ((): { get: () => string | undefined; subscribe: (listener: () => void) => () => void } | undefined => {
    try {
      const ui = ctx.get('uiSession') as
        | { adapter?: { current?: { getSnapshot: () => { key?: string }; subscribe: (l: () => void) => () => void } } }
        | undefined
      const current = ui?.adapter?.current
      if (current === undefined || typeof current.subscribe !== 'function' || typeof current.getSnapshot !== 'function') return undefined
      return {
        get: () => current.getSnapshot().key,
        subscribe: listener => current.subscribe(listener),
      }
    } catch { return undefined }
  })()
  try {
    // 正文：以本插件 id 为 key 的 keyed slot（宿主按生效定义的 id 分发正文）。
    // remote / readers 由闭包注入；contextMenus / sessionRootOf 也从 ctx 取。
    slots.inject('sidebar.right.pane.tab', () => slots.register(
      { name: 'sidebar.right.pane.tab', key: SIDEBAR_FILES_TAB_ID },
      (bodyProps: { useTabInfo: () => TabInfoShape; shellOf?: (id: string) => InputShellFace | undefined }) =>
        createElement(SidebarFilesBody, {
          ...bodyProps,
          remote,
          readers,
          currentSession,
          sidebarRight,
          contextMenus: ctx.get('contextMenus') as ContextMenusLike | undefined,
          sessionRootOf: (sessionId: string): string | undefined => {
            try {
              const sessions = ctx.get('sessions') as { get?: (id: string) => { header?: { cwd?: string } } | undefined } | undefined
              const cwd = sessions?.get?.(sessionId)?.header?.cwd
              return typeof cwd === 'string' && cwd !== '' ? cwd : undefined
            } catch { return undefined }
          },
        }),
    ))
  } catch (error: unknown) {
    log.warn(`sidebar files tab body: 注册失败——${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 类型：extension 档位接管内置 files kind。id 必须全表唯一（第二次注册抛错）。
    effect(() => {
      const tabs = ctx.get('sidebarRightTabs') as
        { register(definition: Record<string, unknown>, disposer?: () => void): unknown } | undefined
      if (tabs === undefined || typeof tabs.register !== 'function') {
        log.warn('sidebar files tab: sidebarRightTabs 缺席，未能接管内置 files 类型')
        return () => {}
      }
      return tabs.register({
        id: SIDEBAR_FILES_TAB_ID,
        kind: 'files',
        priority: 'extension',
        patterns: ['dsh-resource://file/**'],
        canOpen: (address: string) => address.startsWith('dsh-resource://file/session/'),
        title: () => fallbackT('sidebarFiles.title'),
        keepMounted: true,
        // 引导入口：extension 接管内置 files kind 后，builtin 的 guide 被遮蔽，
        // + 号菜单里「文件」入口消失。补一条 guide（id 与 builtin 一致，不撞名），
        // 点它调 openTab('files') → 我们的 extension 接管 → 右侧栏出现文件树。
        // icon 省略：宿主 EntryBox 缺省用 CubeGlyph（entry.icon ?? CubeGlyph）。
        // commandId 省略：只用于快捷键匹配，可选；不传则 EntryBox 不显示快捷键提示。
        guide: [{
          id: 'workspace',
          order: 10,
          title: () => fallbackT('sidebarFiles.title'),
          description: () => fallbackT('sidebarFiles.guideDescription'),
        }],
      }) as () => void
    }, 'chat-power: sidebar files tab')
  } catch (error: unknown) {
    log.warn(`sidebar files tab type: 注册失败——${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    // 右键菜单动作（复制路径 / 在本机显示）由 conversation-tools 注册到同一
    // contextMenus 服务、同一对 kind——这里不重复注册（宿主对同 id 重复注册会抛
    // Duplicate menu contribution）。正文只负责把右键目标交给 menus.open，
    // 已有注册会解析出动作。
  } catch (error: unknown) {
    log.warn(`sidebar files context menu: 注册失败——${error instanceof Error ? error.message : String(error)}`)
  }
  return () => { /* ctx.effect 管的注册随插件卸载清理 */ }
}
