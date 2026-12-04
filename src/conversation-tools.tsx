import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { browserState } from './browser/state.ts'
import { BrowserWorkspace } from './browser/workspace.tsx'
import { toolsState } from './tools-state.ts'
import { createToolsAdapter, toolSlot, browserBodySlot } from './tools-adapter.tsx'
import { attachToolsRow } from './tools-tabs.ts'
import { createToolMessageHider, isToolMessageNode, mountToolBody, toolHiddenNodes } from './tools-layout.ts'
import { createConversationScrollKeeper, type ConversationScrollKeeper } from './tools-scroll.ts'
import { attachFilesTreeAugment, hasHistoryForPhase, type AugmentHandlers } from './file-tree-augment.tsx'
import { LazyFileTree } from './file-tree-lazy.tsx'
import { currentEditingPath } from './current-editing-path.ts'
import {
  DIRECTORY_MENU_KIND, FILE_MENU_KIND, registerWorkspaceFileMenu,
  type ContextMenusLike, type WorkspaceFileTarget,
} from './file-tree-menu.ts'
import { copyTextToClipboard } from './send-actions.ts'
import { checkedFiles, toolsNotice } from './checked-files.ts'
import { createReferenceApplier } from './composer-references.ts'
import { openWorkspaceFileForEdit, openWorkspaceFileForPreview, setWorkspacePreviewPin } from './workspace-open.ts'
import { closeComposerEdit, getComposerEdit } from './composer-edit-state.ts'
import { selectionEditLanding } from './editing-view.ts'
import { saveWorkspaceText } from './workspace-save.ts'
import { startSendWatch, USER_NODE_SELECTOR } from './send-watch.ts'
import { onComposerSend } from './composer-send.ts'
import { sessionActivity, watchSessionRunning, type SessionsFace } from './session-activity.ts'
import { LOCAL_FILE_ACCEPT, LOCAL_FILE_MAX_BYTES, LocalFileComposerCard } from './local-file.tsx'
import { createMarkdownTurnReaders } from './markdown-turn-sources.ts'
import { installAnswerLinkInterception } from './answer-link-intercept.ts'
import { installChangedFilesInterception } from './changed-files-intercept.ts'
import { DocumentActions } from './document-actions.tsx'
import { sessionFileAddressOf } from './file-address.ts'
import { fallbackT } from './locales.ts'
import { readDefaultLinkOpenMode, openInBrowser } from './link-open.ts'
import { statusNoticeClass } from './ui-theme.ts'
import css from './conversation-tools.module.css'
const ROOT = 'chat-power.tools'
const BROWSER = 'chat-power.browser-workspace'
const BODY = toolSlot('sidebar.right.pane.tab')

/** 草稿文本按「会话 + contentId」保管：关闭标签不删，重开同内容自动找回。 */
const docKey = (sessionId: string, contentId: string): string => `${sessionId}:${contentId}`

/** 工具入口的图标：文件夹、地球、终端。 */
const TOOL_ENTRY_ICONS = {
  chat: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.6 4.2c0-.66.54-1.2 1.2-1.2h8.4c.66 0 1.2.54 1.2 1.2v5.2c0 .66-.54 1.2-1.2 1.2H6.6L3.6 13.2c-.3.2-.7 0-.7-.4v-2.2c-.19-.12-.3-.31-.3-.52V4.2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  files: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 4.2c0-.66.54-1.2 1.2-1.2h2.4l1.5 1.8h5.7c.66 0 1.2.54 1.2 1.2v6c0 .66-.54 1.2-1.2 1.2H3.2c-.66 0-1.2-.54-1.2-1.2V4.2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  browser: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.6" stroke="currentColor" stroke-width="1.3"/><path d="M2.6 8h10.8M8 2.4c1.5 1.6 2.2 3.5 2.2 5.6S9.5 12 8 13.6C6.5 12 5.8 10.1 5.8 8S6.5 4 8 2.4Z" stroke="currentColor" stroke-width="1.3"/></svg>',
  terminal: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.4" y="3" width="11.2" height="10" rx="1.6" stroke="currentColor" stroke-width="1.3"/><path d="M5 6.6 7.2 8.4 5 10.2M8.8 10.6h2.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // 打开的文件：与文件、浏览器、终端同一排的视图入口，图标也同款（14px、描边）。
  document: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.4 2.6h5L11.6 6v7.4H3.4V2.6Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8.4 2.6V6h3.2M5.4 8.6h4M5.4 10.8h4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
}

export function registerConversationTools(ctx: any) {
  if (typeof ctx.inject !== 'function') return
  const adapter = createToolsAdapter(ctx)
  const readers = createMarkdownTurnReaders(() => ctx.get('remote'))
  // 预览通道的资源钉住：把预览地址钉在标签生命周期上（与宿主右侧栏同款，
  // ctx.resources.pin——inject 已声明 'resources'，见 index.ts）。下面的守卫是
  // 双保险：宿主异常导致服务缺失时降级为不钉，正文挂载后自会订阅，不挡预览。
  try {
    const resources = ctx.get('resources') as { pin?: (address: string, signal: AbortSignal) => unknown } | undefined
    if (resources !== null && typeof resources === 'object' && typeof resources.pin === 'function') {
      setWorkspacePreviewPin((address, signal) => {
        try { resources.pin!(address, signal) } catch { /* 钉不住不挡预览 */ }
      })
    }
  } catch { /* resources 服务不可读：同上降级 */ }
  const docs = new Map<string, { name: string; text: string; seq: number }>()
  const currentId = () => ctx.get('uiSession')?.adapter.current.getSnapshot().key as string | undefined
  // 退出文件编辑：丢弃草稿（暂存文本移除、草稿标记清除），再关标签。
  // 重开同一路径会重新读文件，不会悄悄找回旧草稿。
  const closeDocument = (sessionId: string, tabId: string): void => {
    const tab = toolsState.get(sessionId).tabs.find(t => t.id === tabId)
    if (tab === undefined) return
    docs.delete(docKey(sessionId, tab.contentId))
    toolsState.markDraft(sessionId, tabId, false)
    adapter.close(sessionId, tabId)
  }
  // 勾选 → 输入框引用：优先走宿主输入外壳（引用渲染成卡片 chip），
  // 外壳不可达退回 execCommand 插入纯文本提及（选区弹条同款通道）。
  const applyReference = createReferenceApplier({
    shellOf: sessionId => {
      const conversation = ctx.get('conversation') as any
      const shell = conversation?.input?.shell?.(sessionId)
      return typeof shell === 'object' && shell !== null ? shell : undefined
    },
    insertViaCommand: text => {
      const composer = document.querySelector<HTMLElement>('[data-composer-input]')
      if (composer === null || typeof document.execCommand !== 'function') return false
      composer.focus()
      return document.execCommand('insertText', false, text)
    },
  })
  // **显式编辑**入口的统一编辑通道（文件树悬浮编辑钮、预览中的「编辑」钮）：
  // 读整篇 → 打开 file-edit 标签 + 编辑卡。实现在 workspace-open.ts。
  // 普通打开（树行点击、文档链接、改动卡、edit-workspace 事件）走预览通道
  // `openWorkspaceFileForPreview`，不进编辑。
  const openWorkspaceEditor = (sessionId: string, path: string): void =>
    openWorkspaceFileForEdit({ remote: () => ctx.get('remote'), readers }, sessionId, path)
  // 会话的工作目录（根路径显示用）：会话头的 cwd，缺席时退回沙箱根。
  const sessionRootPath = (sessionId: string): string | undefined => {
    try {
      const sessions = ctx.get('sessions') as any
      const session = sessions?.get?.(sessionId)
      const cwd = session?.header?.cwd
      if (typeof cwd === 'string' && cwd !== '') return cwd
    } catch { /* 会话服务不可用：没有根路径就不显示 */ }
    return undefined
  }
  // 文件树右键菜单：复制路径 / 在本机显示。菜单由宿主那份负责渲染，
  // 我们只注册自己的动作。
  const openFileMenu = (target: WorkspaceFileTarget, point: { x: number; y: number }): void => {
    const menus = ctx.get('contextMenus') as ContextMenusLike | undefined
    if (menus === undefined || typeof menus.open !== 'function') return
    menus.open(
      { kind: target.directory ? DIRECTORY_MENU_KIND : FILE_MENU_KIND, value: target },
      point,
    )
  }
  // 行控件按会话走：会话 ID 写在控件上，点击时不用再猜是哪个会话。
  const augmentHandlers = (): AugmentHandlers => ({
    checked: (sessionId, path) => checkedFiles.has(sessionId, path),
    onToggle: (sessionId, path, checked) => {
      if (!applyReference(sessionId, path, checked)) {
        toolsNotice.set(sessionId, checked ? '暂时无法写入输入框引用' : '输入框暂不可访问，未能移除该引用')
        return
      }
      checkedFiles.toggle(sessionId, path, checked)
      toolsNotice.clear(sessionId)
    },
    onEdit: (sessionId, path) => openWorkspaceEditor(sessionId, path),
    subscribeChanges: listener => checkedFiles.subscribe(listener),
    statSize: (sessionId, path) => readers.statSize(sessionId, path),
    onBlockedOpen: (sessionId, path, sizeBytes) => {
      toolsNotice.set(sessionId, `文件 ${path.split('/').at(-1)}（${(sizeBytes / 1048576).toFixed(1)} MB）超过预览上限，已阻止打开；请在编辑器中查看或勾选后引用。`)
    },
  })
  // 打开（或聚焦）一个会话视图：同种类标签已开就选中，没有才新建。
  const openKind = (sessionId: string, kind: 'files' | 'browser' | 'terminal'): void => {
    const existing = toolsState.get(sessionId).tabs.find(t => t.kind === kind)
    if (existing !== undefined) { toolsState.select(sessionId, existing.id); return }
    try { adapter.open(sessionId, kind) } catch (error) { toolsNotice.set(sessionId, String(error)) }
  }
  function ToolArea(props: any) {
    const id = props.sessionId as string
    const s = useSyncExternalStore(toolsState.subscribe, () => toolsState.get(id), () => toolsState.get(id))
    const notice = useSyncExternalStore(toolsNotice.subscribe, () => toolsNotice.get(id), () => toolsNotice.get(id))
    // 当前编辑文件：真相源已提到 composer-edit-state（按会话 + 标签），两侧树共用。
    const editingPath = useSyncExternalStore(currentEditingPath.subscribe, () => currentEditingPath.activePathOf(id), () => currentEditingPath.activePathOf(id))
    const activeTab = s.tabs.find(t => t.id === s.active)
    // 文件类标签（工作区文件编辑 / 文档预览）激活时：给工具区打标记，
    // 样式据此让文件内容与上方（标签行）、下方（输入框）各留 10px。
    const fileLive = activeTab !== undefined && (activeTab.kind === 'local' || activeTab.kind === 'text')
    return <section hidden={activeTab?.kind === 'browser'} className={css.tools} data-chat-tools="" data-chat-tools-file-live={fileLive ? '' : undefined} aria-label="会话工具">
      {(notice !== '') && <p role="alert" className={statusNoticeClass} data-variant="error">{notice}</p>}
      <div className={css.content} data-chat-tools-bodies="" data-chat-tools-session={id}>
        {s.tabs.map(tab => {
          if (tab.kind === 'chat' || tab.kind === 'browser') return null
          const visible = tab.id === s.active
          const definition = adapter.definitions.get(tab.kind)
          const info = adapter.tabInfo(id, tab, visible)
          const doc = docs.get(docKey(id, tab.contentId))
          return <div key={tab.id} hidden={!visible} className={css.body} data-chat-tools-editor={tab.kind === 'local' ? '' : undefined}>
            {tab.kind === 'local' && doc !== undefined
              ? <LocalFileComposerCard variant="tab" doc={doc} readers={readers} t={fallbackT} sessionId={id}
                  onReveal={tab.contentId.startsWith('edit://') ? () => {
                    const path = decodeURIComponent(tab.contentId.slice('edit://'.length))
                    void readers.revealFile(id, path).catch(() => { toolsNotice.set(id, `打开所在文件夹失败：${path}`) })
                  } : undefined}
                  onDraftChange={text => {
                    docs.set(docKey(id, tab.contentId), { ...doc, text, seq: Date.now() })
                    toolsState.markDraft(id, tab.id, true)
                  }}
                  onSent={() => toolsState.activateChat(id)}
                  // 仅保存：来自工作区文件的编辑写回原文件（受限写回通道，不发送）；
                  // 本机文件没有可写回路径，不提供保存。
                  onSave={tab.contentId.startsWith('edit://')
                    ? (text: string) => saveWorkspaceText(id, decodeURIComponent(tab.contentId.slice('edit://'.length)), text)
                    : undefined}
                  // 卡内「退出编辑」直接丢弃草稿：暂存文本移除，重开重新读文件。
                  onClose={() => closeDocument(id, tab.id)} />
              : definition && props.renderSlot(BODY, {}, { entryKey: definition.id, hookContext: () => info })}
          </div>
        })}
      </div>
    </section>
  }
  // The tab strip is an independently owned session view in normal conversation
  // flow, inserted before the conversation content. We never reparent host React
  // nodes or borrow their slot authorization.
  function PortalRoot(props: any) {
    const id = useSyncExternalStore(ctx.get('uiSession').adapter.current.subscribe, currentId, currentId)
    const s = useSyncExternalStore(toolsState.subscribe, () => toolsState.get(id ?? ''), () => toolsState.get(id ?? ''))
    const activeTab = s.tabs.find(t => t.id === s.active)
    const toolActive = activeTab !== undefined && activeTab.kind !== 'chat'
    const [mounts, setMounts] = useState<{ button: HTMLElement | null; body: HTMLElement; content: Element | null } | null>(null)
    const [reference, setReference] = useState<any>(null)
    const [browserReference, setBrowserReference] = useState<any>(null)
    const browserHeld = useRef<any>(null)
    // 会话滚动位置保管：记与还不在同一次布局效果里（收起时记、退出时还），
    // 所以挂在 ref 上跨运行存活。
    const scrollKeeperRef = useRef<ConversationScrollKeeper | null>(null)
    if (scrollKeeperRef.current === null) scrollKeeperRef.current = createConversationScrollKeeper()
    useEffect(() => {
      if (!id || browserHeld.current) return
      const ref = ctx.get('sessions').retain(id, { source: 'chatPowerBrowser' })
      browserHeld.current = ref
      adapter.setBrowserSession(id)
      setBrowserReference({ id, ref })
      ref.ready.catch((error: unknown) => console.error('[chat-power] browser session:', error))
    }, [id])
    useEffect(() => () => { browserHeld.current?.release(); browserState.dispose() }, [])
    const browserActive = activeTab?.kind === 'browser'
    useEffect(() => { browserState.setVisible(browserActive) }, [browserActive])
    useEffect(() => {
      if (!id) { setReference(null); return }
      const ref = ctx.get('sessions').retain(id, { source: 'chatPowerTools' })
      setReference({ id, ref })
      void ref.ready.catch((error: unknown) => console.error('Conversation tools session:', error))
      return () => ref.release()
    }, [id])
    useLayoutEffect(() => {
      let attached: HTMLElement | null = null
      let body: HTMLElement | null = null
      const attach = () => {
        const leading = document.querySelector<HTMLElement>('[data-conversation-header-leading]')
        let root = leading?.closest('header')?.parentElement
        while (root && !root.querySelector('[data-conversation-content]')) root = root.parentElement
        if (!leading || !root || (attached === root && body !== null && body.isConnected)) return
        body?.remove()
        attached = root
        const content = root.querySelector('[data-conversation-content]')
        body = document.createElement('div'); body.className = css.chat ?? ''
        body.dataset.chatToolsMount = ''
        // 正文挂进会话内容的滚动层（宿主视图之后、composer 之前）：激活工具标签时
        // 顺序固定为「标签行在上、正文居中、composer 在下」。此前挂在 content 之前、
        // 激活时 content 塌缩，标签行被挤到正文下方、输入框之上（2026-11-08 空白现场）。
        if (content) mountToolBody(content, body); else root.append(body)
        setMounts({ button: null as unknown as HTMLElement, body, content })
      }
      attach()
      // attach 自己的 remove/insert 也是 childList 变异：回调末尾吞掉本次造成的
      // 记录，掐断「自己触发自己」的无限微任务循环（2026-11-07 空转现场：该循环
      // 打满一核且饿死定时器/console/调试器）。外来变异不受影响，照常触发。
      const observer = new MutationObserver(() => {
        attach()
        observer.takeRecords()
      })
      observer.observe(document.body, { childList: true, subtree: true })
      return () => { observer.disconnect(); body?.remove() }
    }, [])
    // 会话接线：首次见到会话时按内容相位定默认标签（hero=新会话→工作区文件；
    // active=旧会话→会话标签），并侦测发送（聊天流新增用户消息→切到会话标签）。
    useEffect(() => {
      if (!id || !mounts) return
      const content = mounts.content
      if (!content) return
      let observer: MutationObserver | undefined
      let fallback: ReturnType<typeof setTimeout> | undefined
      const teardown = (): void => {
        observer?.disconnect(); observer = undefined
        if (fallback !== undefined) { clearTimeout(fallback); fallback = undefined }
      }
      const decide = (): void => {
        const decision = hasHistoryForPhase(content.getAttribute('data-content-phase'))
        if (decision !== undefined) { toolsState.seed(id, decision); teardown(); return }
        if (observer === undefined) {
          observer = new MutationObserver(decide)
          observer.observe(content, { attributes: true, attributeFilter: ['data-content-phase'] })
        }
      }
      // 兜底：相位迟迟不定（宿主变化）就按聊天流里已有的用户消息判定。
      fallback = setTimeout(() => {
        toolsState.seed(id, content.querySelectorAll(USER_NODE_SELECTOR).length > 0)
        teardown()
      }, 5000)
      decide()
      const stopWatch = startSendWatch({
        root: () => content.querySelector('[data-conversation-scroll]'),
        isUserTurn: node => node.matches?.(USER_NODE_SELECTOR) === true || node.querySelector?.(USER_NODE_SELECTOR) !== null,
        onSend: () => {
          // 输入框提交新任务：**不切标签**（用户可能正停在文件预览 / 浏览器 /
          // 终端那一格）。文件编辑卡的发送走它自己的 onSent，仍自动切会话。
          onComposerSend(id)
        },
      })
      return () => { teardown(); stopWatch() }
    }, [id, mounts])
    // 会话活跃状态：宿主会话投影的 running（开始与结束来自同一份订阅，
    // 不会出现「开始了却收不到结束」的常亮）。标签行据此给会话标签挂小圆点。
    useEffect(() => {
      if (!id) return
      const sessions = ctx.get('sessions') as unknown as SessionsFace
      return watchSessionRunning(sessions, id, sessionActivity)
    }, [id])
    // 布局切换：工具标签激活时收起聊天消息（composer 留在下方），工具条带撑满；
    // 会话标签激活时恢复宿主布局。正文已挂在滚动层里，content 保持宿主 flex:1
    // 不动——塌缩它才会把标签行挤到正文下方。
    useLayoutEffect(() => {
      if (!mounts) return
      const body = mounts.body
      body.hidden = !id
      const content = mounts.content
      const scroll = content?.querySelector<HTMLElement>('[data-conversation-scroll]') ?? null
      // 工具标签激活才收起宿主视图（对话/轨迹）；回到对话 / 轨迹即恢复——content 保持
      // 宿主 flex:1 不塌缩，正文（flex:1）自然落在标签行与 composer 之间。
      // 初始视图与激活期间宿主新补渲染的视图都走同一个 hider：隐藏时记原 display，
      // 退出时一并恢复——不再只还初始节点（否则「激活→插入新视图→退出」后新视图永远
      // display:none，2026-11-08 审查发现）。
      const hider = createToolMessageHider()
      const messages = scroll === null
        ? []
        : toolHiddenNodes(scroll, body, toolActive).filter((node): node is HTMLElement =>
            node instanceof HTMLElement)
      let guard: MutationObserver | undefined
      if (toolActive && id) {
        // 收起之前先记下会话滚动刻度：视图一收起，滚动层内容塌缩，scrollTop
        // 会被浏览器钳到 0，到时候就无从恢复了（2026-11-18 现场：点开文件再
        // 点回会话，位置跳到历史开头）。
        if (scroll !== null) scrollKeeperRef.current!.capture(scroll, id)
        for (const node of messages) hider.hide(node)
        body.dataset.chatStripLive = ''
        // 兜底：工具标签激活期间宿主补渲染的新视图节点也要收起。
        if (scroll !== null && typeof MutationObserver !== 'undefined') {
          guard = new MutationObserver(records => {
            for (const record of records) {
              for (const node of record.addedNodes) {
                if (node instanceof HTMLElement && isToolMessageNode(node, body)) hider.hide(node)
              }
            }
          })
          guard.observe(scroll, { childList: true })
        }
      } else {
        delete body.dataset.chatStripLive
        delete body.dataset.chatEditorLive
      }
      return () => {
        guard?.disconnect()
        delete body.dataset.chatEditorLive
        hider.restore()
        // 视图恢复、内容高度回来之后再写回刻度（贴底还贴底，中间还原刻度；
        // 激活期间切了会话则不写——见 tools-scroll.ts）。
        if (scroll !== null) scrollKeeperRef.current!.restore(scroll)
      }
    }, [mounts, toolActive, id])
    if (!mounts) return null
    return <>
      {reference && reference.id === id && createPortal(
        <props.SessionProvider session={reference.ref}>{props.renderSlot(ROOT, {})}</props.SessionProvider>, mounts.body)}
      {browserReference && createPortal(<div className={css.browserWorkspace} hidden={!browserActive}>
        <props.SessionProvider session={browserReference.ref}>{props.renderSlot(BROWSER, {})}</props.SessionProvider>
      </div>, mounts.body)}
    </>
  }
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'chat-power-tools-portal',
    children: { [ROOT]: { kind: 'single', scope: 'session' }, [BROWSER]: { kind: 'single', scope: 'session' } },
  }, PortalRoot))
  ctx.slots.inject(ROOT, () => ctx.slots.register({ name: ROOT, children: {
    [BODY]: { kind: 'keyed', scope: 'session', inject: { hooks: { tabInfo: (_: any, hook: any) => hook } } },
    [toolSlot('sidebar.right.pane.tab.title')]: { kind: 'keyed', scope: 'session', inject: { hooks: { tabInfo: (_: any, hook: any) => hook } } },
    [toolSlot('sidebar.right.tab.guide.entry')]: { kind: 'keyed', scope: 'session' },
  } }, ToolArea))
  ctx.slots.inject(BROWSER, () => ctx.slots.register({ name: BROWSER, children: {
    [browserBodySlot]: { kind: 'keyed', scope: 'session', inject: { hooks: { tabInfo: (_: any, hook: any) => hook } } },
  } }, (props: any) => <BrowserWorkspace renderPage={(page, visible) => {
    const definition = adapter.definitions.get('browser')
    if (!definition) return <p role="alert">浏览器模块尚未就绪</p>
    const info = adapter.tabInfo(props.sessionId, browserState.tab(page), visible && !!browserState.get().visible)
    return props.renderSlot(browserBodySlot, {}, { entryKey: definition.id, hookContext: () => info })
  }} />))
  // 宿主「对话」视图标签的文案：标签行里认出哪一枚是会话标签靠它（宿主那一行
  // 的标签按钮上没有视图 id，只有文案）。取不到就退回「行里第一枚」。
  const hostConversationLabel = (): string | undefined => {
    try {
      const entries = ctx.slots?.entries?.('conversation.view') as
        { options?: { id?: string; label?: unknown } }[] | undefined
      for (const entry of entries ?? []) {
        if (entry?.options?.id !== 'chat') continue
        const label = entry.options.label
        if (typeof label === 'string') return label
        if (typeof label === 'function') {
          const value = (label as () => unknown)()
          return typeof value === 'string' ? value : undefined
        }
      }
    } catch { /* 座位表读不到：退回按顺序取第一枚宿主标签 */ }
    return undefined
  }
  // 工具标签并入宿主「对话 / 轨迹」行：在宿主渲染出来的标签行上补挂自己的标签。
  // 文件树的唯一一份现在住右侧栏（本包注册 extension files 接管内置 kind），
  // 会话区只剩一枚「打开右侧文件树」的跳转钮——右侧栏被折叠/窄屏不可用时，
  // 它是回文件树的唯一入口（两份树不并存）。
  ctx.effect(() => attachToolsRow({
    snapshot: id => toolsState.get(id),
    activateChat: id => toolsState.activateChat(id),
    selectTab: (id, tabId) => toolsState.select(id, tabId),
    openKind,
    openFilesTab: (id: string) => {
      const sidebar = ctx.get('sidebarRight') as { openTab?: (kind: string, options?: any) => void } | undefined
      if (sidebar === undefined || typeof sidebar.openTab !== 'function') {
        toolsNotice.set(id, '右侧栏尚未就绪，无法打开文件树')
        return
      }
      try { sidebar.openTab('files') } catch (error) { toolsNotice.set(id, String(error)) }
    },
    closeTab: (id, tabId) => {
      const tab = toolsState.get(id).tabs.find(t => t.id === tabId)
      // 文件编辑标签：先关编辑事务（还原输入框草稿、还回落点），事务的 onClose
      // 再关标签本身；事务已不在（残余空壳）才直接关标签。
      if (tab !== undefined && tab.kind === 'file-edit') {
        if (getComposerEdit(tabId) !== undefined) closeComposerEdit(tabId, 'cancel')
        else adapter.close(id, tabId)
        return
      }
      if (tab !== undefined && (tab.kind === 'local' || tab.kind === 'text')) { closeDocument(id, tabId); return }
      adapter.close(id, tabId)
    },
    // 标签行要跟着两处变化重画：标签状态（toolsState）与会话活跃（running）。
    subscribe: listener => {
      const offState = toolsState.subscribe(listener)
      const offActivity = sessionActivity.subscribe(listener)
      return () => { offState(); offActivity() }
    },
    // 会话活跃（宿主 running）：标签行据此在会话标签前挂一枚呼吸的小圆点。
    isActive: sessionId => sessionActivity.isActive(sessionId),
    conversationLabel: () => hostConversationLabel(),
    labels: {
      chat: fallbackT('tools.chat'),
      kinds: {
        browser: fallbackT('tools.browser'),
        terminal: fallbackT('tools.terminal'),
      },
      openFiles: fallbackT('tools.openFiles'),
      // 读屏用的运行状态（小圆点是装饰，读屏靠这句）。
      running: fallbackT('tools.running'),
      finished: fallbackT('tools.finished'),
    },
    icons: TOOL_ENTRY_ICONS,
  }), 'chat-power: tools tab row')
  // 宿主把文档预览那一排的尾部交给这个插槽，并把当前文件的绝对路径作为属性送进来；
  // 会话号来自插槽的会话作用域。本包把两个动作做成图标钮（见 document-actions.tsx）。
  function DocumentActionsSlot(props: { sessionId: string; absolutePath: string }) {
    return <DocumentActions
      sessionId={props.sessionId}
      absolutePath={props.absolutePath}
      readers={readers}
      onEdit={(id, path) => { openWorkspaceEditor(id, path) }}
    />
  }
  ctx.slots.inject(toolSlot('sidebar.right.tab.document.actions'), () => ctx.slots.register({
    name: toolSlot('sidebar.right.tab.document.actions'), id: 'chat-power-document-actions',
  }, DocumentActionsSlot))
  adapter.install()
  // 文件树行控件：会话区那份树已随 files 工具标签移除，attachFilesTreeAugment 只
  // 认 `data-chat-tools-session` 容器，不会命中右侧栏树（右侧栏树的多选框与
  // 悬浮编辑已做进 LazyFileTree 组件内部，见 file-tree-lazy.tsx 的说明）。
  ctx.effect(() => attachFilesTreeAugment(augmentHandlers), 'chat-power: files tree augment')
  // 回答块里的文档链接：改为在会话主区域**只读预览**打开，不再跳右侧栏、
  // 不进编辑。认领规则见 answer-link-intercept.ts（宿主文件链接按钮 /
  // markdown 相对路径链接 / 文档卡片三种形态），范围是「回答内容」——宿主回答行
  // 是插件那个「每轮一框」的兄弟节点（框只承载标题），先前限定在框内等于
  // 这项功能从未生效。
  ctx.effect(() => installAnswerLinkInterception((sessionId, path) => { openWorkspaceFileForPreview(sessionId, path) }), 'chat-power: answer link open')
  // 宿主每轮末尾那张「改动文件卡」（已编辑的文件）：点它原本开右侧栏的 review
  // 对比，改成在会话主区域**只读预览**打开——会话区里已有等价的文件列表；
  // 显式编辑仍走各入口自己的「编辑」钮。
  ctx.effect(() => installChangedFilesInterception({
    open: (sessionId, path) => { openWorkspaceFileForPreview(sessionId, path) },
    rootOf: sessionRootPath,
  }), 'chat-power: changed files open in chat')
  // `chat-power:edit-workspace` 事件是普通打开入口（历史命名带 edit，语义已改为
  // 预览优先）：在会话主区域开只读预览，不进编辑。
  ctx.effect(() => {
    const edit = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (typeof detail?.sessionId === 'string' && typeof detail?.path === 'string') openWorkspaceFileForPreview(detail.sessionId, detail.path)
    }
    window.addEventListener('chat-power:edit-workspace', edit)
    return () => window.removeEventListener('chat-power:edit-workspace', edit)
  }, 'chat-power: edit workspace in composer')
  ctx.effect(() => attachFilesTreeAugment(augmentHandlers), 'chat-power: files tree augment')
  // 工作区文件树的右键菜单：复制路径、在本机显示。菜单由宿主那份渲染，
  // 我们只注册动作。
  ctx.effect(() => {
    const menus = ctx.get('contextMenus') as ContextMenusLike | undefined
    if (menus === undefined || typeof menus.register !== 'function') return () => {}
    return registerWorkspaceFileMenu(menus, {
      copyPath: (path) => {
        void copyTextToClipboard(path).then(ok => {
          toolsNotice.set(currentId() ?? '', ok ? '已复制路径' : '复制失败')
        })
      },
      reveal: (path) => {
        const sessionId = currentId()
        if (sessionId === undefined) return
        void readers.revealFile(sessionId, path).catch(error => {
          toolsNotice.set(sessionId, `打开所在文件夹失败：${String(error)}`)
        })
      },
      absolutePath: (sessionId, path) => {
        const root = sessionRootPath(sessionId)
        if (root === undefined) return path
        return root.endsWith('/') ? `${root}${path}` : `${root}/${path}`
      },
    })
  }, 'chat-power: files tree context menu')
  // 选区编辑卡打开时：活动标签是其它工具标签就切回聊天，让输入框恢复、选区卡
  // 锚回输入框上方。**file-edit 活动时不切**——那条广播也是文件编辑事务打开时
  // 发的，此时活动标签就是刚开的 file-edit，切回会把完整编辑卡塌成小草稿框
  // （判定见 editing-view.ts 的 selectionEditLanding）。
  ctx.effect(() => {
    if (typeof window === 'undefined') return () => {}
    const onOpen = (event: Event): void => {
      const sessionId = (event as CustomEvent).detail?.sessionId
      if (typeof sessionId !== 'string' || sessionId === '') return
      selectionEditLanding(toolsState, sessionId)
    }
    window.addEventListener('chat-power:selection-edit-open', onOpen)
    return () => { window.removeEventListener('chat-power:selection-edit-open', onOpen) }
  }, 'chat-power: selection edit composer restore')
  // One policy for ordinary HTTP links across the application. Explicit modifiers
  // retain browser conventions. Native browser's external button remains explicit.
  ctx.effect(() => {
    const click = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor || anchor.hasAttribute('download')) return
      const url = new URL(anchor.href, location.href)
      if (!['https:', 'http:'].includes(url.protocol) || url.origin === location.origin) return
      const id = currentId(); if (!id) return
      event.preventDefault(); event.stopImmediatePropagation()
      if (readDefaultLinkOpenMode() === 'browser') { openInBrowser(url.href); return }
      adapter.open(id, 'browser', { params: { url: url.href } })
    }
    document.addEventListener('click', click, true)
    return () => document.removeEventListener('click', click, true)
  })
}
