/**
 * 工作区文件树（懒加载版）。
 *
 * 宿主那棵树一次把一个目录的全部条目画出来（上限两千条），工作区一大就卡；
 * 加上每行一次 stat 请求（查文件大小），一次打开能发出上千个请求。
 *
 * 这棵树改成：**一次只展示当前目录的直接子项**；点开文件夹才加载下一层；
 * 每层最多显示 {@link FILE_PAGE_SIZE} 条，剩下的用「加载更多」继续显示。
 * 文件大小随目录列表一起回来（`list` 的结果带 `size`），不再逐个 stat。
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import styles from './file-tree-lazy.module.css'
import { watchDirectory } from './file-tree-watch.ts'
import { fileIconKind, fileIconPath } from './file-tree-icons.ts'
import { ancestorsOf, isCurrentRow, rootPathView } from './file-tree-view.ts'
import { handleTreeKey, visibleRows } from './file-tree-keyboard.ts'
import { fallbackT } from './locales.ts'
import { checkedFiles } from './checked-files.ts'
import type { WorkspaceFileTarget } from './file-tree-menu.ts'

/** 每层最多显示多少条（超出部分用「加载更多」继续）。 */
export const FILE_PAGE_SIZE = 100

/** remote 拿不到 `workspaceFiles.list` 时的提示。 */
const REMOTE_MISSING_ERROR = '无法读取工作区文件列表'
/** 列目录调用抛错时的提示。 */
const LIST_ERROR = '读取目录失败'

/** 目录里的一个条目。 */
export interface FileEntry {
  /** 条目名（目录里的一级名字）。 */
  readonly name: string
  /** 条目类型。 */
  readonly type: 'file' | 'directory' | 'other'
  /** 文件大小（字节）；目录没有。 */
  readonly size?: number
}

/** 一个目录的列表结果。 */
export interface DirectoryListing {
  /** 直接子项。 */
  readonly entries: readonly FileEntry[]
  /** 宿主是否因为上限截断了（还有更多没给）。 */
  readonly truncated: boolean
  /**
   * 取列表失败时的提示。成功（含空目录）为 undefined——空目录是有内容的正常
   * 结果，失败才是异常，两者都不能都退化成「空白」。
   */
  readonly error?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * 从远程调用的返回值里取出目录列表。
 *
 * 远程方法返回信封：`{ ok: true, value }` 或 `{ ok: false, error }`。
 *
 * @param value - 远程调用的返回值。
 * @returns 目录列表；形状不对时给空列表，`ok:false` 信封带上 error 提示。
 */
export function parseListing(value: unknown): DirectoryListing {
  if (!isRecord(value)) return { entries: [], truncated: false }
  // 失败信封：明确报错，不再让调用方把它当成「空目录」静默渲染成空白。
  if (value.ok === false) {
    const error = value.error
    const message = isRecord(error) && typeof error.message === 'string' ? error.message : undefined
    return { entries: [], truncated: false, error: message ?? '读取目录失败' }
  }
  if (value.ok !== true || !isRecord(value.value)) return { entries: [], truncated: false }
  const payload = value.value
  const raw = Array.isArray(payload.entries)
    ? payload.entries
    : Array.isArray(payload.items) ? payload.items : []
  const entries: FileEntry[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const name = typeof item.name === 'string' ? item.name : ''
    if (name === '') continue
    const type = item.type === 'directory' ? 'directory' : item.type === 'other' ? 'other' : 'file'
    const size = typeof item.size === 'number' ? item.size : undefined
    entries.push(size === undefined ? { name, type } : { name, type, size })
  }
  return { entries, truncated: payload.truncated === true }
}

/**
 * 目录在前、其余按名字排（与官方一致）。
 *
 * @param entries - 目录里的条目。
 * @returns 排好序的条目。
 */
export function sortEntries(entries: readonly FileEntry[]): FileEntry[] {
  return [...entries].sort((left, right) => {
    const group = Number(right.type === 'directory') - Number(left.type === 'directory')
    if (group !== 0) return group
    return left.name.localeCompare(right.name)
  })
}

/** 一个目录的状态。 */
export interface LevelState {
  /** 已取到的全部条目。 */
  readonly entries: readonly FileEntry[]
  /** 已经显示了多少条。 */
  readonly shown: number
  /** 取列表中。 */
  readonly loading: boolean
  /** 取列表失败时的提示。 */
  readonly error?: string
}

/**
 * 列目录成功后的显示条数。
 *
 * 载入态先把 `shown` 写成 0（此刻条目还没回来），完成时必须回到一整页——否则
 * `0 ?? PAGE_SIZE` 里 0 不是 nullish，首屏会一直停在 0 条、整棵树空白（2026-11-08
 * 现场）。已经「加载更多」过的进度（>0）则保留，不被一次刷新打回。
 */
export function shownAfterLoad(prevShown: number | undefined, pageSize: number): number {
  return prevShown !== undefined && prevShown > 0 ? prevShown : pageSize
}

/** 一份目录状态：取列表失败（remote 缺失 / 调用抛错 / 失败信封）时的明确反馈。 */
export function failedLevel(message: string): LevelState {
  return { entries: [], shown: 0, loading: false, error: message }
}

/**
 * 列目录成功（或收到失败信封）后的目录状态。
 *
 * @param prevShown - 载入态记下的显示进度（首次为 0）。
 * @param value - 远程调用的返回值（信封）。
 * @param pageSize - 每层每页条数。
 */
export function applyListing(prevShown: number | undefined, value: unknown, pageSize: number): LevelState {
  const listing = parseListing(value)
  if (listing.error !== undefined) return failedLevel(listing.error)
  return {
    entries: sortEntries(listing.entries),
    shown: shownAfterLoad(prevShown, pageSize),
    loading: false,
  }
}

/** 一个目录此刻该怎么呈现。 */
export type LevelView =
  | { kind: 'pending' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'empty' }
  | { kind: 'items' }

/**
 * 把一个目录状态归类成呈现方式：未同步 / 载入中 / 失败 / 空目录 / 有条目。
 *
 * 空目录与失败都要显式呈现——过去两者都退化成「一条都不画的空白」，用户分不清
 * 是目录真为空还是读失败了。
 */
export function levelView(level: LevelState | undefined): LevelView {
  if (level === undefined) return { kind: 'pending' }
  if (level.error !== undefined) return { kind: 'error', message: level.error }
  if (level.loading && level.entries.length === 0) return { kind: 'loading' }
  if (level.entries.length === 0) return { kind: 'empty' }
  return { kind: 'items' }
}

/** 远程列目录的最小面（真实远程对象满足它，测试里的假对象也满足）。 */
export interface ListingRemote {
  /** 列目录：返回 `{ ok: true, value }` 形状的信封。 */
  list(sessionId: string, path: string, signal?: AbortSignal): Promise<unknown>
}

/** 树的最小面。 */
export interface TreeRemote {
  /** 远程服务（取 workspaceFiles）。 */
  readonly remote: () => unknown
}

/** 勾选 → 输入框引用的回写面；右侧栏树用它把勾选写进输入框（与会话区树共用）。 */
export interface ReferenceWriter {
  (sessionId: string, path: string, checked: boolean): boolean
}

/** 多选框 / 悬浮编辑 / 大文件拦截的接线（做进组件内部后的回调面）。 */
export interface RowControls {
  /** 该会话里某路径是否处于勾选状态。 */
  checked?: (sessionId: string, path: string) => boolean
  /** 勾选状态变化：写输入框引用 + 记录勾选态。 */
  onToggle?: (sessionId: string, path: string, checked: boolean) => void
  /** 点击悬浮编辑按钮。 */
  onEdit?: (sessionId: string, path: string) => void
  /** 异步取文件字节大小；不可知回 undefined（此时不拦截）。 */
  statSize?: (sessionId: string, path: string) => Promise<number | undefined>
  /** 大文件打开被拦截后的提示。 */
  onBlockedOpen?: (sessionId: string, path: string, sizeBytes: number) => void
}

/** 悬浮编辑铅笔图标（描边，与选区弹条同款风格，颜色随文字）。 */
const EDIT_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11.2 2.2a1.6 1.6 0 0 1 2.6 2.6L6 12.5l-3.5.9.9-3.5 7.8-7.7Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>'

/** 超过这个大小的文件不允许树点击打开：宿主预览渲染巨行文件会冻结窗口。 */
export const FILE_OPEN_MAX_BYTES = 1024 * 1024

/** 行元素上的工作区相对路径（宿主写好的 data-files-path）。 */
function filesRowPath(row: { getAttribute(name: string): string | null }): string | undefined {
  const value = row.getAttribute('data-files-path')
  return value === null || value === '' ? undefined : value
}

/** 勾选框与悬浮编辑钮的标记；点击时据此截停、走我们自己的动作。 */
export const CHECK_ATTR = 'data-chat-file-check'
export const EDIT_ATTR = 'data-chat-file-edit'
/** 已补过控件的行（重绘后不重复补）。 */
export const DECORATED_ATTR = 'data-chat-file-decorated'
/** 行上的「文件过大」标记：值是被拦下的字节大小。 */
export const TOO_BIG_ATTR = 'data-chat-file-too-big'

/** 补控件与点击路由要用的最小元素面（真实 DOM 满足它，测试假件也满足）。 */
export interface ElementLike {
  setAttribute(name: string, value: string): void
  getAttribute(name: string): string | null
  hasAttribute(name: string): boolean
  prepend(node: unknown): void
  append(node: unknown): void
  after(node: unknown): void
  querySelector(selector: string): ElementLike | null
  closest(selector: string): unknown
  checked?: boolean
  innerHTML?: string
}

/** 建元素要用的最小 document 面。 */
export interface DocLike {
  createElement(tag: string): ElementLike
}

/**
 * 给一行文件补上勾选框与悬浮编辑钮（做进组件内部时用）。
 *
 * 会话区那棵树原先靠 file-tree-augment 的 DOM 覆盖层补控件，右侧栏树不在
 * `data-chat-tools-session` 容器内会落空——所以多选框与悬浮编辑收进组件本身。
 *
 * @returns 是否补了（已补过或不是文件行则不补）。
 */
export function decorateRow(row: ElementLike, sessionId: string, path: string, handlers: RowControls, doc: DocLike): boolean {
  if (row.hasAttribute(DECORATED_ATTR)) return false
  const check = doc.createElement('input')
  check.setAttribute('type', 'checkbox')
  check.setAttribute(CHECK_ATTR, '')
  check.setAttribute('data-chat-file-path', path)
  check.setAttribute('data-chat-file-session', sessionId)
  check.setAttribute('aria-label', fallbackT('fileTree.reference', { path }))
  check.checked = handlers.checked?.(sessionId, path) ?? false
  const edit = doc.createElement('button')
  edit.setAttribute('type', 'button')
  edit.setAttribute(EDIT_ATTR, '')
  edit.setAttribute('data-chat-file-path', path)
  edit.setAttribute('data-chat-file-session', sessionId)
  edit.setAttribute('aria-label', fallbackT('fileTree.editCopy', { path }))
  edit.setAttribute('title', fallbackT('fileTree.editCopy', { path }))
  edit.innerHTML = EDIT_ICON_SVG
  const open = row.querySelector('button:first-of-type')
  if (open !== null) open.prepend(check)
  else row.prepend(check)
  if (open !== null) open.after(edit)
  else row.append(edit)
  row.setAttribute(DECORATED_ATTR, '')
  // 大文件预拦截：decorate 时异步 stat，超过上限就给行打标记。点击时
  // handleRowControl 见标记即截停，宿主预览根本不会开始渲染。
  if (handlers.statSize !== undefined) {
    void handlers.statSize(sessionId, path).then((size) => {
      if (size !== undefined && size > FILE_OPEN_MAX_BYTES && row.hasAttribute(DECORATED_ATTR)) {
        row.setAttribute(TOO_BIG_ATTR, String(size))
        row.setAttribute('data-chat-file-session', sessionId)
      }
    }).catch(() => {})
  }
  return true
}

/**
 * 点到我们自己的控件上时的动作路由。
 *
 * @returns 是否是我们处理了这次点击（处理过就把事件截住，别让宿主顺手打开文件）。
 */
export function handleRowControl(
  event: { target: unknown; preventDefault(): void; stopPropagation(): void },
  handlers: RowControls,
): boolean {
  const target = event.target as { closest?: (selector: string) => unknown } | null
  if (target === null || typeof target.closest !== 'function') return false
  const edit = target.closest(`[${EDIT_ATTR}]`) as ElementLike | null
  if (edit !== null) {
    const path = edit.getAttribute('data-chat-file-path')
    const sessionId = edit.getAttribute('data-chat-file-session')
    if (path === null || sessionId === null || handlers.onEdit === undefined) return false
    event.stopPropagation()
    event.preventDefault()
    handlers.onEdit(sessionId, path)
    return true
  }
  // 大文件拦截：点在我们标记过的文件行上（且不是勾选框/编辑钮）→ 截停，
  // 宿主的「点行打开文件」根本不执行。
  const tooBig = target.closest(`[${TOO_BIG_ATTR}]`) as ElementLike | null
  if (tooBig !== null) {
    event.stopPropagation()
    event.preventDefault()
    const size = Number(tooBig.getAttribute(TOO_BIG_ATTR) ?? '0')
    const path = tooBig.getAttribute('data-files-path') ?? ''
    const sessionId = tooBig.getAttribute('data-chat-file-session') ?? ''
    handlers.onBlockedOpen?.(sessionId, path, size)
    return true
  }
  const check = target.closest(`[${CHECK_ATTR}]`) as ElementLike | null
  if (check !== null) {
    const path = check.getAttribute('data-chat-file-path')
    const sessionId = check.getAttribute('data-chat-file-session')
    if (path === null || sessionId === null) return false
    // 只截住传播，不取消默认行为：勾选框的勾选动作由浏览器做，
    // 取消默认行为会把刚勾上的状态弹回去（看起来像「勾不上」）。
    event.stopPropagation()
    const checked = (check as unknown as { checked?: boolean }).checked === true
    if (handlers.onToggle !== undefined) handlers.onToggle(sessionId, path, checked)
    // 写入失败时以会话状态为准回拨（成功时两者一致，重设无害）。
    ;(check as unknown as { checked?: boolean }).checked = handlers.checked?.(sessionId, path) ?? checked
    return true
  }
  return false
}

/**
 * 把行控件挂到树上：目录树重绘后新行会冒出来，所以盯着渲染结果补控件。
 *
 * 右侧栏树（以及宿主文件树 Factory 画的树）在 React 重绘后会丢手工补的 DOM，
 * 于是补控件与目录列表共用一个渲染计数：计数变了就重扫一遍。
 */
export function attachRowControls(root: HTMLElement, sessionId: string, handlers: () => RowControls): () => void {
  const doc = root.ownerDocument as unknown as DocLike
  let renderCount = -1
  const decorate = (): void => {
    const rows = root.querySelectorAll<HTMLElement>('li[data-files-entry="file"]')
    for (const row of rows) {
      const path = filesRowPath(row)
      if (path === undefined) continue
      decorateRow(row as unknown as ElementLike, sessionId, path, handlers(), doc)
    }
  }
  const sync = (): void => {
    const checks = root.querySelectorAll<HTMLElement>(`[${CHECK_ATTR}]`)
    for (const check of checks) {
      const path = check.getAttribute('data-chat-file-path')
      const sid = check.getAttribute('data-chat-file-session')
      if (path === null || sid === null) continue
      ;(check as unknown as { checked?: boolean }).checked = handlers().checked?.(sid, path) ?? false
    }
  }
  // 捕获阶段：先于宿主的「点行打开文件」拿到事件，勾选才不会顺手打开文件。
  const onClick = (event: Event): void => { handleRowControl(event, handlers()) }
  root.addEventListener('click', onClick, true)
  const observer = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => {
    const next = root.querySelectorAll('li[data-files-entry="file"]').length
    if (next !== renderCount) { renderCount = next; decorate(); sync() }
  })
  observer?.observe(root, { childList: true, subtree: true })
  decorate()
  sync()
  return () => {
    root.removeEventListener('click', onClick, true)
    observer?.disconnect()
  }
}

function listingRemote(remote: () => unknown): ListingRemote | undefined {
  const holder = remote()
  const files = isRecord(holder) ? holder.workspaceFiles : undefined
  if (!isRecord(files) || typeof files.list !== 'function') return undefined
  return { list: files.list.bind(files) as ListingRemote['list'] }
}

/**
 * 把路径里的引号转义掉，好放进属性选择器里。
 *
 * @param value - 路径。
 * @returns 转义后的字符串。
 */
function cssEscape(value: string): string {
  return value.replace(/["\\]/g, '\\$&')
}

export function LazyFileTree(props: {
  /** 会话 ID（远程调用要带）。 */
  readonly sessionId: string
  /** 远程服务。 */
  readonly remote: () => unknown
  /** 文案。 */
  readonly t: (key: string, vars?: Record<string, string | number>) => string
  /** 点文件：交给上层打开。 */
  readonly onOpenFile?: (path: string) => void
  /** 当前打开/编辑中的文件（工作区相对路径）：这一行会高亮。 */
  readonly currentPath?: string
  /** 根路径显示（会话工作目录）。 */
  readonly rootPath?: string
  /** 重新读取整棵树。 */
  readonly onRefresh?: () => void
  /** 右键菜单：打开菜单（目标是这一行）。 */
  readonly onContextMenu?: (target: WorkspaceFileTarget, point: { x: number; y: number }) => void
  /** 行内控件（做进组件内部）：勾选、悬浮编辑、大文件拦截。 */
  readonly controls?: RowControls
  /** 勾选 → 输入框引用的回写函数（与会话区树共用 checkedFiles store）。 */
  readonly writeReference?: ReferenceWriter
  /** 目录变更时重读的那层（宿主文件树 Factory 的 autoRefresh 同款）。 */
  readonly watchPath?: string
}): ReactNode {
  const [levels, setLevels] = useState<Record<string, LevelState>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [focusedPath, setFocusedPath] = useState<string | undefined>(undefined)

  // 取远程对象的函数每次渲染都是新的（父组件传的内联箭头），不能进依赖——
  // 否则 load 每次渲染都重建、首屏加载的 effect 反复触发、监听被反复重建。
  // remoteRef 保持最新引用，依赖里只放稳定的东西。
  const remoteRef = useRef(props.remote)
  remoteRef.current = props.remote

  const load = useCallback((path: string): void => {
    const api = listingRemote(() => remoteRef.current())
    if (api === undefined) {
      // remote 缺失（能力没接上 / 换了连接）：明确报错，不再静默 return 成空白。
      setLevels(prev => ({ ...prev, [path]: failedLevel(REMOTE_MISSING_ERROR) }))
      return
    }
    setLevels(prev => ({ ...prev, [path]: { entries: prev[path]?.entries ?? [], shown: prev[path]?.shown ?? 0, loading: true } }))
    // 根目录用「.」表示：宿主拒绝空路径（直接报 path is required）。
    void api.list(props.sessionId, path === '' ? '.' : path).then((value) => {
      setLevels(prev => ({ ...prev, [path]: applyListing(prev[path]?.shown, value, FILE_PAGE_SIZE) }))
    }).catch(() => {
      setLevels(prev => ({ ...prev, [path]: failedLevel(LIST_ERROR) }))
    })
  }, [props.sessionId])

  useEffect(() => {
    load('')
  }, [load])

  // 行控件（多选框 + 悬浮编辑）做进组件内部：宿主右侧栏树不在
  // `data-chat-tools-session` 容器内，DOM 覆盖层（file-tree-augment）会落空。
  // 补控件与目录列表的变化用渲染计数对齐：重绘后新行冒出来即补、即回拨勾选态。
  const rootRef = useRef<HTMLDivElement>(null)
  const controls = props.controls
  const renderCount = useMemo(() => Object.values(levels).reduce((sum, level) => sum + level.entries.length, 0)
    .toString() + Object.values(expanded).filter(Boolean).length.toString(), [levels, expanded])
  useEffect(() => {
    if (controls === undefined) return
    const root = rootRef.current
    if (root === null) return
    let renderCountLocal = -1
    const handlers = (): RowControls => ({
      checked: (sessionId, path) => controls.checked?.(sessionId, path) ?? false,
      onToggle: controls.onToggle,
      onEdit: controls.onEdit,
      statSize: controls.statSize,
      onBlockedOpen: controls.onBlockedOpen,
    })
    const decorate = (): void => {
      const rows = root.querySelectorAll<HTMLElement>('li[data-files-entry="file"]')
      for (const row of rows) {
        const path = filesRowPath(row)
        if (path === undefined) continue
        decorateRow(row as unknown as ElementLike, props.sessionId, path, handlers(), root.ownerDocument as unknown as DocLike)
      }
    }
    const sync = (): void => {
      const checks = root.querySelectorAll<HTMLElement>(`[${CHECK_ATTR}]`)
      for (const check of checks) {
        const path = check.getAttribute('data-chat-file-path')
        const sid = check.getAttribute('data-chat-file-session')
        if (path === null || sid === null) continue
        ;(check as unknown as { checked?: boolean }).checked = controls.checked?.(sid, path) ?? false
      }
    }
    const stop = () => {
      renderCountLocal = -1
    }
    const count = (): number => {
      const total = Object.values(levels).reduce((sum, level) => sum + level.entries.length, 0)
        + Object.values(expanded).filter(Boolean).length
      return total
    }
    const tick = (): void => {
      const next = count()
      if (next !== renderCountLocal) { renderCountLocal = next; decorate(); sync() }
    }
    const observer = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(tick)
    observer?.observe(root, { childList: true, subtree: true })
    const onClick = (event: Event): void => { handleRowControl(event, handlers()) }
    root.addEventListener('click', onClick, true)
    decorate()
    sync()
    return () => {
      root.removeEventListener('click', onClick, true)
      observer?.disconnect()
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls, renderCount, props.sessionId])

  // 自动刷新：展开着的目录挂上变更监听，文件一变就重读那一层。
  // 折叠的目录不监听（没人看）；根目录永远展开，所以永远在监听。
  const watched = useMemo(() => {
    const paths = Object.keys(expanded).filter(path => expanded[path] === true)
    paths.push('')
    return paths.sort()
  }, [expanded])
  const watchKey = watched.join('|')
  useEffect(() => {
    const controller = new AbortController()
    // 每个目录一个监听：目录多时并发订阅，但每个都是独立的取消信号。
    for (const path of watched) {
      void watchDirectory({
        host: remoteRef.current(),
        sessionId: props.sessionId,
        path,
        signal: controller.signal,
        onChange: () => { load(path) },
      })
    }
    return () => { controller.abort() }
    // watchKey 是展开集合的稳定表示：watched 每次渲染都是新数组，不能进依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey, load, props.sessionId])

  const toggle = (path: string): void => {
    const open = expanded[path] === true
    setExpanded(prev => ({ ...prev, [path]: !open }))
    if (!open && levels[path] === undefined) load(path)
  }

  const more = (path: string): void => {
    setLevels(prev => {
      const level = prev[path]
      if (level === undefined) return prev
      return { ...prev, [path]: { ...level, shown: level.shown + FILE_PAGE_SIZE } }
    })
  }

  // 当前文件的祖先目录自动展开：打开的文件在树里要看得见。
  const currentPath = props.currentPath
  useEffect(() => {
    const ancestors = ancestorsOf(currentPath)
    if (ancestors.length === 0) return
    setExpanded(prev => {
      let changed = false
      const next = { ...prev }
      for (const ancestor of ancestors) {
        if (next[ancestor] !== true) { next[ancestor] = true; changed = true }
      }
      return changed ? next : prev
    })
  }, [currentPath])

  // 当前文件所在行的祖先要读出来才能显示——没有列出过的目录是空的。
  useEffect(() => {
    const ancestors = ancestorsOf(currentPath)
    for (const ancestor of ancestors) {
      if (levels[ancestor] === undefined) load(ancestor)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPath])

  // 键盘导航：在可见行列表上算动作。
  const rows = useMemo(() => {
    const entries: Record<string, { name: string; type: 'file' | 'directory' | 'other' }[]> = {}
    for (const [path, level] of Object.entries(levels)) {
      entries[path] = level.entries.map(entry => ({ name: entry.name, type: entry.type }))
    }
    return visibleRows(entries, expanded)
  }, [levels, expanded])

  const focusRow = useCallback((path: string): void => {
    setFocusedPath(path)
    const element = document.querySelector<HTMLElement>(`[data-files-path="${cssEscape(path)}"] button`)
    element?.focus()
  }, [])

  const onKeyDown = useCallback((event: React.KeyboardEvent, path: string): void => {
    const outcome = handleTreeKey(rows, path, event.key)
    if (outcome.toggle !== undefined) {
      event.preventDefault()
      toggle(outcome.toggle)
      return
    }
    if (outcome.open !== undefined) {
      event.preventDefault()
      props.onOpenFile?.(outcome.open)
      return
    }
    if (outcome.focus !== undefined) {
      event.preventDefault()
      focusRow(outcome.focus)
    }
  }, [focusRow, props, rows])

  const renderLevel = (path: string, depth: number): ReactNode => {
    const level = levels[path]
    const view = levelView(level)
    if (view.kind === 'pending') return null
    if (view.kind === 'error') return <div className={styles.hint}>{view.message}</div>
    if (view.kind === 'loading') return <div className={styles.hint}>载入中…</div>
    if (view.kind === 'empty') return <div className={styles.hint}>{props.t('fileTree.empty')}</div>
    // view.kind === 'items'：level 必有条目。
    const visible = level!.entries.slice(0, level!.shown)
    const rest = level!.entries.length - visible.length
    return <>
      <ul className={styles.list} data-files-list="">
        {visible.map((entry) => {
          const entryPath = path === '' ? entry.name : `${path}/${entry.name}`
          const isDirectory = entry.type === 'directory'
          const open = expanded[entryPath] === true
          const current = !isDirectory && isCurrentRow(entryPath, props.currentPath)
          return <Fragment key={entryPath}>
            <li
              key={entryPath}
              className={styles.item}
              data-files-entry={isDirectory ? 'directory' : 'file'}
              data-files-path={entryPath}
            >
              <button
                type="button"
                className={styles.row}
                data-current={current || undefined}
                aria-current={current ? 'true' : undefined}
                aria-expanded={isDirectory ? open : undefined}
                tabIndex={entryPath === focusedPath ? 0 : -1}
                onFocus={() => setFocusedPath(entryPath)}
                onKeyDown={event => { onKeyDown(event, entryPath) }}
                onContextMenu={event => {
                  if (props.onContextMenu === undefined) return
                  event.preventDefault()
                  event.stopPropagation()
                  props.onContextMenu(
                    { sessionId: props.sessionId, path: entryPath, directory: isDirectory },
                    { x: event.clientX, y: event.clientY },
                  )
                }}
                onClick={() => {
                  if (isDirectory) toggle(entryPath)
                  else props.onOpenFile?.(entryPath)
                }}
              >
                {isDirectory && (
                  // 树形标识：展开/收起箭头（目录才有）。
                  <span className={styles.caret} data-open={open || undefined} aria-hidden="true">
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M6 4l4 4-4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  </span>
                )}
                {isDirectory ? (
                  <span className={styles.icon} aria-hidden="true">
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M2 4.2c0-.66.54-1.2 1.2-1.2h2.4l1.5 1.8h5.7c.66 0 1.2.54 1.2 1.2v6c0 .66-.54 1.2-1.2 1.2H3.2c-.66 0-1.2-.54-1.2-1.2V4.2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
                  </span>
                ) : (
                  // 文件类型图标：代码、样式、图片、压缩包……一眼能看出是什么文件。
                  <span className={styles.icon} aria-hidden="true">
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d={fileIconPath(fileIconKind(entry.name))} stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  </span>
                )}
                <span className={styles.name}>{entry.name}</span>
                {entry.type === 'file' && entry.size !== undefined && (
                  <span className={styles.size}>{formatSize(entry.size)}</span>
                )}
              </button>
            </li>
            {isDirectory && open && renderLevel(entryPath, depth + 1)}
          </Fragment>
        })}
      </ul>
      {rest > 0 && (
        <button type="button" className={styles.more} data-files-more="" onClick={() => more(path)}>
          {props.t('fileTree.loadMore', { count: rest })}
        </button>
      )}
    </>
  }

  const root = rootPathView(props.rootPath)
  return <div ref={rootRef} className={styles.tree} data-chat-lazy-file-tree="">
    {(root.leaf !== '' || root.directories.length > 0) && (
      // 根路径：目录段弱化、末段高亮，长路径省略中段、悬停看全路径。
      <div className={styles.root} title={props.rootPath}>
        {root.directories.map((part, index) => (
          <span key={`${part}-${index}`} className={styles.rootPart}>
            <span className={styles.rootSeparator}>/</span>{part}
          </span>
        ))}
        {root.leaf !== '' && <span className={styles.rootLeaf}>{root.leaf}</span>}
        {props.onRefresh !== undefined && (
          <button type="button" className={styles.refresh} data-files-refresh=""
            aria-label={props.t('fileTree.refresh')} title={props.t('fileTree.refresh')}
            onClick={() => { props.onRefresh?.(); load('') }}>
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5V5h-2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        )}
      </div>
    )}
    {renderLevel('', 0)}
  </div>
}

/** 字节数转成人类看得懂的短文本。 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
