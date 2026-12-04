/**
 * 工具标签并入宿主「对话 / 轨迹」所在行。
 *
 * 不动宿主的座位表（conversation.view 条目全局共享、装不下每个会话各自的
 * 文件标签），沿用文件树行控件的同款做法——在宿主渲染出来的标签行
 * （`[data-conversation-tabs]`，role=tablist）里补挂自己的标签：
 *
 * 宿主那一行在**会话标题栏**里，与会话内容区（`[data-conversation-content]`）
 * 是**兄弟**（核对过 app.asar 的 ConversationHeader / ConversationContent）：
 * 只在内容区内部找标签行永远找不到，于是此前一直退回「自建行」，界面上
 * 就多出第二栏。故按「会话面板」作用域找——标题栏与内容区必须属于同一个
 * 面板，侧栏里的内嵌会话（子代理聊天）不认主会话那一行：
 *
 * - 会话视图（文件 / 浏览器 / 终端）与打开的文件标签排在宿主标签之后；
 * - 文件标签是一个整体：标题与关闭钮同处一个框里（Chrome 风格）；关闭 = 退出
 *   编辑（丢弃草稿，由调用方路由）；
 * - 有工具标签激活时给宿主行做 `data-chat-tools-live` 标记（样式据此把宿主
 *   自己的标签压成未选中，避免一行里出现两个高亮）；
 * - 宿主行缺席（未开开发者工具时没有轨迹行、标签行整行不渲染）就在会话
 *   内容区前自建一行（`data-chat-tools-row`），并带自己的「对话」标签；
 *   宿主行一旦出现就摘掉自建行，改挂宿主行。
 *
 * 宿主那一行由 React 渲染：它重渲染（视图增减、窗口变窄）时可能把新标签
 * 追加到行尾、落到我们之后，一行的顺序就乱了——同步时把标签组挪回末尾。
 *
 * 选中状态仍归 toolsState：补挂只是把入口画进宿主那一行，点击路由走调用方
 * 注入的处理器。事件用捕获阶段委托：我们的标签要先于宿主的视图切换拿到点击。
 */

/** 我们补挂在行内的标签组容器标记。 */
export const GROUP_ATTR = 'data-chat-tools-group'
/** 单个工具标签标记（我们的）。 */
export const TAB_ATTR = 'data-chat-tools-tab'
/**
 * 打开的文件的视图入口外壳。
 *
 * 打开的文件与浏览器、终端是同一类东西——都是「切过去就在下方那块地方看内容」
 * 的视图。在宿主标签行里它与它们并排、同一款对齐（同高同位、底部选中线）；
 * 同时它是一枚 Chrome 式标签：外壳本身就是框，标题钮与关闭钮都在框内。
 * （2026-11-18 现场：框画在内层标题钮上、关闭钮落在框外，位置也比旁边的
 * 视图低——外壳没吃到宿主行的对齐样式，样式只写给「组的直接子元素」。）
 */
export const DOC_ATTR = 'data-chat-tools-doc'
/** 标签上的工具标签 id（toolsState 里的 tab.id）。 */
export const TAB_ID_ATTR = 'data-chat-tools-tab-id'
/** 标签上的工具种类（kind 启动器才有）。 */
export const TAB_KIND_ATTR = 'data-chat-tools-tab-kind'
/** 标签的关闭钮标记。 */
export const TAB_CLOSE_ATTR = 'data-chat-tools-tab-close'
/** 自建行（宿主行缺席时）的标记。 */
export const ROW_ATTR = 'data-chat-tools-row'
/** 行容器上的「工具标签激活」标记：样式据此压暗宿主自己的标签。 */
export const LIVE_ATTR = 'data-chat-tools-live'
/** 自建行的「对话」标签标记（仅宿主行缺席时才有；点它回到对话界面）。 */
export const CHAT_BUTTON_ATTR = 'data-chat-tools-chat-button'
/**
 * 会话活跃时挂在会话标签文字前的那枚小圆点。
 *
 * 会话在跑（宿主会话投影 running 为真）时，会话标签前出现一枚轻微呼吸的圆点；
 * 跑完即清除。圆点由本包插进标签按钮里（宿主那一行的标签是 React 渲染的，
 * 标签正文由宿主画，所以这里只挂一个装饰性子节点，不接管标签本身）。
 */
export const ACTIVE_DOT_ATTR = 'data-chat-tools-active-dot'
/**
 * 读屏用的运行状态（视觉隐藏的 live region）。
 *
 * 小圆点是纯装饰（aria-hidden），读屏用户看不到「会话在跑」；这枚 live region
 * 补上这句状态：会话开始时播报「会话运行中」，结束时播报「会话已结束」。
 */
export const ACTIVE_STATUS_ATTR = 'data-chat-tools-active-status'

/** 会话视图种类：与 toolsState 的 kind 一致。 */
export type ToolRowKind = 'browser' | 'terminal'

/** 行补挂要用的最小快照（toolsState.get 的形状）。 */
export interface ToolsRowTab {
  readonly id: string
  readonly kind: string
  readonly title: string
}
export interface ToolsRowSnapshot {
  readonly active?: string
  readonly tabs: readonly ToolsRowTab[]
}

/** 点击与状态路由；由 conversation-tools 按 toolsState / adapter 实现。 */
export interface ToolsRowHandlers {
  snapshot(sessionId: string): ToolsRowSnapshot
  /** 回到对话标签（点宿主「对话」或轨迹时，先把工具收起来）。 */
  activateChat(sessionId: string): void
  /** 选中一个已打开的标签。 */
  selectTab(sessionId: string, tabId: string): void
  /** 打开（或聚焦）一个会话视图。 */
  openKind(sessionId: string, kind: ToolRowKind): void
  /** 打开（或聚焦）右侧栏的文件树 tab（会话区唯一入口）。 */
  openFilesTab(sessionId: string): void
  /** 关闭标签（文件标签走丢弃草稿的关闭）。 */
  closeTab(sessionId: string, tabId: string): void
  /** 工具状态变化通知（toolsState.subscribe）。 */
  subscribe(listener: () => void): () => void
  /** 这个会话是否正在跑（宿主会话投影的 running）；缺席按「不跑」处理。 */
  isActive?(sessionId: string): boolean
  /**
   * 宿主「对话」视图标签的文案。
   *
   * 宿主那一行是 React 渲染的：标签按钮上没有视图 id，只有文案。靠文案认出
   * 哪一枚是会话标签，文案取不到时退回「行里第一枚宿主标签」（对话视图排在
   * 第一位）。
   */
  conversationLabel?(): string | undefined
  /**
   * 文案由调用方注入，模块不写死语言。
   *
   * `running` / `finished` 是读屏用的运行状态播报（视觉隐藏的 live region）；
   * 缺席就不播报。
   */
  labels: {
    chat: string
    kinds: Record<ToolRowKind, string>
    openFiles: string
    running?: string
    finished?: string
  }
  /** 每个入口的图标（SVG 源码）；没有就不画图标。 */
  icons?: Partial<Record<ToolRowKind, string> & { chat?: string; document?: string; files?: string }>
}

/** 行补挂与点击路由要用的最小元素面（真实 DOM 满足它，测试里的假元素也满足）。 */
export interface RowElementLike {
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  hasAttribute(name: string): boolean
  removeAttribute(name: string): void
  append(node: unknown): void
  remove(): void
  /** 清空并按需换上新的子节点（同步时重画标签组用）。 */
  replaceChildren(...nodes: unknown[]): void
  insertBefore(node: unknown, before: unknown): void
  querySelector(selector: string): RowElementLike | null
  querySelectorAll(selector: string): Iterable<RowElementLike>
  closest(selector: string): RowElementLike | null
  /** 真实 DOM 有；测试假件可缺省。向上找「含 content 的会话容器」用（见 sessionContentOf）。 */
  readonly parentElement?: RowElementLike | null
  /** 真实 DOM 有 children；测试假件可缺省（护栏签名比对退化到总是重画）。 */
  readonly children?: { readonly length: number }
  /**
   * 真实 DOM 有 lastElementChild；测试假件可缺省。
   *
   * 用来保证我们的标签组排在宿主标签**之后**：宿主那一行是 React 渲染的，
   * 它重渲染（窗口变窄、视图增减）时可能把新标签追加到行尾、插到我们前面，
   * 于是顺序被挤乱——要把组挪回末尾。
   */
  readonly lastElementChild?: RowElementLike | null
  /**
   * 真实 DOM 有 firstChild；测试假件可缺省。
   *
   * 活跃小圆点要挂在标签文字**前面**，所以要知道第一个子节点是谁。
   */
  readonly firstChild?: RowElementLike | null
  /** 真实 DOM 有 textContent；测试假件可缺省（认标签靠文案、读屏状态靠写它）。 */
  textContent?: string | null
  /**
   * 真实 DOM 有 childNodes；测试假件可缺省。
   *
   * 找「文字节点在哪一层」要用：宿主标签正文是一个 display:block 的 span，
   * 圆点插在它**外面**会多出一行匿名块（按钮被撑高、圆点跑到文字上方）。
   */
  readonly childNodes?: { readonly length: number; readonly [index: number]: RowNodeLike | undefined }
  ownerDocument?: RowDocumentLike
  /** 图标用 SVG 源码填进去（真实 DOM 有；测试假件可缺省）。 */
  innerHTML?: string
}

/** 子节点（真实 DOM 的 Node；测试假件可只给 nodeType 与 textContent）。 */
export interface RowNodeLike {
  /** 1 = 元素，3 = 文本节点。 */
  readonly nodeType?: number
  readonly textContent?: string | null
}

/** 建元素与查页面要用的最小 document 面。 */
export interface RowDocumentLike {
  createElement(tag: string): RowElementLike
  createTextNode(text: string): unknown
  querySelectorAll(selector: string): Iterable<RowElementLike>
}

/** 当前工具标签是否处于激活（快照里 active 指着它）。 */
function isActive(snapshot: ToolsRowSnapshot, tab: ToolsRowTab): boolean {
  return snapshot.active === tab.id
}

/** 自建行的样式全走属性选择器（标记字符串本包独占），模块不依赖 CSS 类名。 */
export interface ToolsRowClasses {}

/** 会话内容根上的会话 id；不是会话内容根则 undefined。 */
function sessionOfContent(root: RowElementLike): string | undefined {
  const value = root.getAttribute('data-conversation-session')
  return value === null || value === '' ? undefined : value
}

/**
 * 找这次点击归属的会话内容根。
 *
 * 点击落点有两种：要么在 content 内（我们的工具标签 / 自建行，`closest` 直接命中）；
 *要么在 header 的宿主视图标签行（`[data-conversation-tabs]` 在 header 里、与
 * content 是兄弟、不在 content 内——核对过 app.asar 的 ConversationHeader/
 * ConversationContent）。后者若只靠 `closest('[data-conversation-content]')` 会拿到
 * null，于是点「对话/轨迹/提示词」既回不了对话、也放行不了宿主切换。所以就近取不到
 * 内容根时，沿 parentElement 向上找到**这次点击所在的会话容器**（header 与 content
 * 的共同父），再取它的 content——作用域限定在本会话，不会乱抓全局第一个。
 */
function sessionContentOf(target: RowElementLike): RowElementLike | null {
  const near = target.closest('[data-conversation-content]')
  if (near !== null) return near
  let node: RowElementLike | null = target.parentElement ?? null
  while (node !== null) {
    const content = node.querySelector('[data-conversation-content]')
    if (content !== null) return content
    node = node.parentElement ?? null
  }
  return null
}

/**
 * 找本次会话的宿主标签行（对话 / 轨迹 / 提示词 那一行）。
 *
 * 宿主那一行在**会话标题栏**里，与会话内容区是**兄弟**（核对过 app.asar 的
 * ConversationHeader / ConversationContent）：只在内容区内部找标签行永远找不到，
 * 于是此前一直退回「自建行」，界面上就多出第二栏。
 *
 * 作用域按「这一行归属哪个会话」判定：宿主那一行与它的会话内容区同属一个面板，
 * 所以从行往上找它所属的内容区（与点击路由里的 sessionContentOf 同一套办法），
 * 那个内容区就是本次会话才认。侧栏里的内嵌会话（子代理聊天）没有自己的标题栏，
 * 它往上看见的宿主行归属主会话——主会话的标签混进内嵌会话那一行，两个会话的
 * 标签就串在一处了。
 */
function hostRowOf(root: RowElementLike): RowElementLike | null {
  let node: RowElementLike | null = root.parentElement ?? null
  while (node !== null) {
    // 同一层可能有多个标签行（别的面板的），逐个比对归属，别只取第一个。
    for (const row of node.querySelectorAll('[data-conversation-tabs]')) {
      if (sessionContentOf(row) === root) return row
    }
    node = node.parentElement ?? null
  }
  return null
}

/** 每个会话内容根上次同步的签名：快照与行都没变就不再碰 DOM。 */
interface SyncSignature {
  readonly sig: string
  readonly row: RowElementLike
  readonly children: number
}
const lastSync = new WeakMap<RowElementLike, SyncSignature>()

/** 快照签名：标签集合与激活态（重画与否的唯一依据）。 */
function signatureOf(snapshot: ToolsRowSnapshot): string {
  return `${snapshot.active ?? ''}|${snapshot.tabs.map(tab => `${tab.id}~${tab.kind}~${tab.title}`).join(',')}`
}

/**
 * 找出这一行里代表「会话」的那一枚标签。
 *
 * - 自建行（宿主行缺席）：是我们自己画的那枚「会话」钮（{@link CHAT_BUTTON_ATTR}）。
 * - 宿主行：宿主渲染的对话标签。宿主那一行的标签按钮上没有视图 id，只有文案，
 *   所以按宿主视图标签的文案认（取不到就取第一枚——对话视图排在最前）。
 *   我们自己那组标签（带 {@link TAB_ATTR}）要排除掉。
 */
function conversationTabOf(row: RowElementLike, handlers: ToolsRowHandlers): RowElementLike | null {
  const own = row.querySelector(`[${CHAT_BUTTON_ATTR}]`)
  if (own !== null) return own
  const candidates = [...row.querySelectorAll('button[role=tab]')].filter(button => !button.hasAttribute(TAB_ATTR))
  if (candidates.length === 0) return null
  const label = handlers.conversationLabel?.()
  if (label !== undefined && label !== '') {
    const matched = candidates.find(button => (button.textContent ?? '').trim() === label)
    if (matched !== undefined) return matched
  }
  return candidates[0] ?? null
}

/** 标签按钮里「文字节点在哪一层」。 */
interface LabelSpot {
  /** 装着这段文字的元素。 */
  readonly holder: RowElementLike
  /** 文字节点本身（小圆点插在它前面）。 */
  readonly before: unknown
}

/**
 * 找标签按钮里装文字的那一层。
 *
 * 宿主的标签正文是一个 **display:block** 的 span（app.asar 的 `.tabLabel`）：
 * 把圆点作为它的**兄弟**插在前面会多出一行匿名块——按钮从 35px 撑到 51px，
 * 圆点跑到文字上方（2026-12-04 复核 B1）。所以圆点必须插进**装着文字的那一层
 * 里面**，与文字同处一个行盒：行高不变、选中下划线的位置也不动。
 *
 * @param tab - 标签按钮。
 * @param label - 标签文案（用来优先认准正文那一段文字）。
 * @returns 文字所在的位置；按钮里没有文字时 null。
 */
function labelSpotOf(tab: RowElementLike, label: string | undefined): LabelSpot | null {
  const spots: LabelSpot[] = []
  const walk = (element: RowElementLike): void => {
    const children = element.childNodes
    if (children === undefined) return
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index]
      if (child === undefined) continue
      if (child.nodeType === 3) {
        if ((child.textContent ?? '').trim() !== '') spots.push({ holder: element, before: child })
        continue
      }
      if (child.nodeType === 1) walk(child as RowElementLike)
    }
  }
  walk(tab)
  if (spots.length === 0) return null
  if (label !== undefined && label !== '') {
    const matched = spots.find(spot => ((spot.before as RowNodeLike).textContent ?? '').trim() === label)
    if (matched !== undefined) return matched
  }
  return spots[0] ?? null
}

/**
 * 按会话活跃状态挂/摘会话标签前的小圆点。
 *
 * 圆点插在标签**文字之前**、且与文字同一行（见 {@link labelSpotOf}）；会话不跑
 * 了就摘掉。没有会话标签（宿主行与自建行都不在）时什么都不做。
 */
function applyActiveDot(
  row: RowElementLike,
  doc: RowDocumentLike,
  handlers: ToolsRowHandlers,
  active: boolean,
): void {
  const tab = conversationTabOf(row, handlers)
  if (tab === null) return
  const existing = tab.querySelector(`[${ACTIVE_DOT_ATTR}]`)
  if (!active) {
    existing?.remove()
    return
  }
  if (existing !== null) return
  const spot = labelSpotOf(tab, handlers.conversationLabel?.())
  if (spot === null) return
  const dot = doc.createElement('span')
  dot.setAttribute(ACTIVE_DOT_ATTR, '')
  dot.setAttribute('aria-hidden', 'true')
  spot.holder.insertBefore(dot, spot.before)
}

/**
 * 读屏用的运行状态：视觉隐藏的 live region，播报「会话运行中 / 会话已结束」。
 *
 * 小圆点是装饰（aria-hidden），读屏用户看不见；这枚 live region 补上这句状态。
 */
function applyActiveStatus(
  group: RowElementLike | null,
  doc: RowDocumentLike,
  handlers: ToolsRowHandlers,
  active: boolean,
): void {
  if (group === null) return
  const { running, finished } = handlers.labels
  if (running === undefined && finished === undefined) return
  let status = group.querySelector(`[${ACTIVE_STATUS_ATTR}]`)
  if (status === null) {
    status = doc.createElement('span')
    status.setAttribute(ACTIVE_STATUS_ATTR, '')
    status.setAttribute('role', 'status')
    status.setAttribute('aria-live', 'polite')
    group.append(status)
  }
  const text = active ? (running ?? '') : (finished ?? '')
  if ((status.textContent ?? '') !== text) status.textContent = text
}

/**
 * 把一个会话的工具标签同步进行容器：宿主行在场就补挂进宿主行，否则维护自建行。
 * @returns 该会话的行容器（宿主行或自建行），会话不明时 undefined。
 */
export function syncSessionToolsRow(root: RowElementLike, doc: RowDocumentLike, handlers: ToolsRowHandlers, classes: ToolsRowClasses): RowElementLike | undefined {
  const sessionId = sessionOfContent(root)
  if (sessionId === undefined) return undefined
  const snapshot = handlers.snapshot(sessionId)
  const hostRow = hostRowOf(root)
  let row: RowElementLike
  let ownsChatButton: boolean
  if (hostRow !== null) {
    // 宿主行在场：摘掉可能残留的自建行，改挂宿主行。
    for (const owned of root.querySelectorAll(`[${ROW_ATTR}]`)) owned.remove()
    row = hostRow
    ownsChatButton = false
  } else {
    let owned = root.querySelector(`[${ROW_ATTR}]`)
    if (owned === null) {
      owned = doc.createElement('div')
      owned.setAttribute(ROW_ATTR, '')
      owned.setAttribute('role', 'tablist')
      // 自建行的「对话」标签：宿主行缺席（只注册了对话一个视图、或隐藏了标题栏）
      // 时没有别的入口回对话，所以自己画一个，排在工具标签之前。图标 + 文字。
      const chat = doc.createElement('button')
      chat.setAttribute('type', 'button')
      chat.setAttribute('role', 'tab')
      chat.setAttribute(CHAT_BUTTON_ATTR, '')
      chat.setAttribute('aria-selected', 'true')
      const chatIcon = handlers.icons?.chat
      if (chatIcon !== undefined && chatIcon !== '') {
        const mark = doc.createElement('span')
        mark.setAttribute('aria-hidden', 'true')
        mark.setAttribute('data-chat-tools-icon', '')
        mark.innerHTML = chatIcon
        chat.append(mark)
      }
      chat.append(doc.createTextNode(handlers.labels.chat))
      owned.append(chat)
      const group = doc.createElement('div')
      group.setAttribute(GROUP_ATTR, '')
      owned.append(group)
      const scroll = root.querySelector('[data-conversation-scroll]')
      if (scroll !== null) root.insertBefore(owned, scroll)
      else root.append(owned)
    }
    row = owned
    ownsChatButton = true
  }
  // 活跃提示（会话标签前的小圆点 + 读屏状态）：**独立于标签组**。
  // 标签组是整体重画的：活跃一翻转就重画，标签按钮会被换掉，焦点与悬停随之
  // 丢失（2026-12-04 复核 S1）。所以这一步只动小圆点与 live region 两处，
  // 且都是「有差异才写」——写完不会把自己的观察器再喂一轮。
  const active = handlers.isActive?.(sessionId) === true
  applyActiveDot(row, doc, handlers, active)
  // 自反馈护栏（2026-11-07 空转现场）：全量重画的 childList/attribute 变异会
  // 触发自己的 MutationObserver 再次 sync——微任务互相排队、永不排空，一核
  // 打满且饿死定时器与调试器。签名比对必须先于**标签组**的任何 DOM 写
  // （setAttribute 即使写同值也会产生变异记录）：快照没变、行没换、子节点齐全
  // 就原样返回。
  const sig = signatureOf(snapshot)
  // 组内子节点：跳转钮 + 两个种类入口各一枚 + 每个文件标签一个外壳（标题与关闭钮同框）
  // +（给了读屏文案时）一枚运行状态节点。
  const hasActiveStatus = handlers.labels.running !== undefined || handlers.labels.finished !== undefined
  const expectedChildren = 3
    + (hasActiveStatus ? 1 : 0)
    + snapshot.tabs.filter(tab => !['chat', 'files', 'browser', 'terminal'].includes(tab.kind)).length
  const prev = lastSync.get(root)
  const groupForCheck = row.querySelector(`[${GROUP_ATTR}]`)
  // 宿主那一行是 React 渲染的：它重渲染时可能把新标签插到我们前面，顺序就乱了。
  // 顺序不对也算「变了」——要重画并把组挪回末尾。
  const outOfOrder = groupForCheck !== null && row.lastElementChild !== undefined && row.lastElementChild !== groupForCheck
  if (prev !== undefined && prev.sig === sig && prev.row === row && groupForCheck !== null && !outOfOrder && (groupForCheck.children?.length ?? -1) === expectedChildren) {
    applyActiveStatus(groupForCheck, doc, handlers, active)
    return row
  }
  lastSync.set(root, { sig, row, children: expectedChildren })
  // 以下是重画路径：只在快照或行结构真的变了时走到。
  const activeTool = snapshot.tabs.find(tab => tab.kind !== 'chat' && isActive(snapshot, tab))
  if (activeTool === undefined) row.removeAttribute(LIVE_ATTR)
  else row.setAttribute(LIVE_ATTR, '')
  if (ownsChatButton) {
    // 自建行的「对话」标签：没有工具激活时它高亮——当前正看对话（含对话标签
    // 本身激活、或尚无激活标签）；某个工具激活时让位给那个工具。
    const chatButton = row.querySelector(`[${CHAT_BUTTON_ATTR}]`)
    if (chatButton !== null) chatButton.setAttribute('aria-selected', activeTool === undefined ? 'true' : 'false')
  }
  let group = row.querySelector(`[${GROUP_ATTR}]`)
  if (group === null) {
    group = doc.createElement('div')
    group.setAttribute(GROUP_ATTR, '')
    // 宿主那一行是 role="tablist"：我们的组是它的子元素，要声明自己是
    // 呈现性的容器（presentation），里面的按钮才算这一行里的标签。
    group.setAttribute('role', 'presentation')
    row.append(group)
  }
  // 同步是全量重画：先清掉上一轮的标签，再按当前快照重建（目录树重绘、
  // 标签开关都会反复走到这里，不清空就会越叠越多）。
  group.replaceChildren()
  const render = (element: RowElementLike): void => { group!.append(element) }
  // 文件树已迁到右侧栏（extension 接管内置 files kind）：会话区不再画树，
  // 只留一枚「打开右侧文件树」跳转钮——右侧栏被折叠/窄屏不可用时它是唯一入口。
  const jump = doc.createElement('button')
  jump.setAttribute('type', 'button')
  jump.setAttribute('role', 'tab')
  jump.setAttribute(TAB_ATTR, '')
  jump.setAttribute(TAB_KIND_ATTR, 'files')
  jump.setAttribute('title', handlers.labels.openFiles)
  const jumpIcon = handlers.icons?.files ?? handlers.icons?.document
  if (jumpIcon !== undefined && jumpIcon !== '') {
    const mark = doc.createElement('span')
    mark.setAttribute('aria-hidden', 'true')
    mark.setAttribute('data-chat-tools-icon', '')
    mark.innerHTML = jumpIcon
    jump.append(mark)
  }
  jump.append(doc.createTextNode(handlers.labels.openFiles))
  render(jump)
  for (const kind of ['browser', 'terminal'] as const) {
    const kindTab = snapshot.tabs.find(tab => tab.kind === kind)
    const button = doc.createElement('button')
    button.setAttribute('type', 'button')
    button.setAttribute('role', 'tab')
    button.setAttribute(TAB_ATTR, '')
    button.setAttribute(TAB_KIND_ATTR, kind)
    button.setAttribute('aria-selected', kindTab !== undefined && isActive(snapshot, kindTab) ? 'true' : 'false')
    button.setAttribute('title', handlers.labels.kinds[kind])
    // 入口带图标：先图标后文字（图标是纯装饰，文字才是名字）。
    const icon = handlers.icons?.[kind]
    if (icon !== undefined && icon !== '') {
      const mark = doc.createElement('span')
      mark.setAttribute('aria-hidden', 'true')
      mark.setAttribute('data-chat-tools-icon', '')
      mark.innerHTML = icon
      button.append(mark)
    }
    button.append(doc.createTextNode(handlers.labels.kinds[kind]))
    render(button)
  }
  for (const tab of snapshot.tabs) {
    if (tab.kind === 'chat' || tab.kind === 'files' || tab.kind === 'browser' || tab.kind === 'terminal') continue
    // 打开的文件 = 一枚 Chrome 式标签：外壳本身就是框，标题钮与关闭钮都在框内
    // （框里再套按钮不是合法 HTML，所以关闭钮是标题钮的兄弟，靠事件委托区分
    // 落点）。外壳挂上标签与标签 id：点它（含框内空白处）就是选中这个标签。
    // 排在三个视图入口之后；关闭钮平时不显形，悬停 / 聚焦 / 激活才出现。
    const wrap = doc.createElement('span')
    wrap.setAttribute(DOC_ATTR, '')
    wrap.setAttribute(TAB_ATTR, '')
    wrap.setAttribute(TAB_ID_ATTR, tab.id)
    wrap.setAttribute('title', tab.title)
    if (isActive(snapshot, tab)) wrap.setAttribute('data-chat-tools-tab-active', '')
    const button = doc.createElement('button')
    button.setAttribute('type', 'button')
    button.setAttribute('role', 'tab')
    button.setAttribute(TAB_ATTR, '')
    button.setAttribute(TAB_ID_ATTR, tab.id)
    button.setAttribute('aria-selected', isActive(snapshot, tab) ? 'true' : 'false')
    button.setAttribute('title', tab.title)
    const icon = handlers.icons?.document
    if (icon !== undefined && icon !== '') {
      const mark = doc.createElement('span')
      mark.setAttribute('aria-hidden', 'true')
      mark.setAttribute('data-chat-tools-icon', '')
      mark.innerHTML = icon
      button.append(mark)
    }
    button.append(doc.createTextNode(tab.title))
    wrap.append(button)
    const close = doc.createElement('button')
    close.setAttribute('type', 'button')
    close.setAttribute(TAB_CLOSE_ATTR, '')
    close.setAttribute(TAB_ID_ATTR, tab.id)
    close.setAttribute('aria-label', tab.title)
    close.append(doc.createTextNode('×'))
    wrap.append(close)
    render(wrap)
  }
  if (ownsChatButton) row.setAttribute('data-chat-tools-owns-chat', '')
  else row.removeAttribute('data-chat-tools-owns-chat')
  // 读屏用的运行状态（视觉隐藏的 live region）：小圆点是装饰，这里补上那句状态。
  applyActiveStatus(group, doc, handlers, active)
  // 组要排在宿主自己的标签之后：宿主重渲染把新标签插到我们前面时，挪回末尾。
  // 挪动是一次 DOM 写（会喂给自己的观察者），但下一次同步顺序已对，护栏会原样返回。
  if (row.lastElementChild !== undefined && row.lastElementChild !== group) row.append(group)
  return row
}

/**
 * 点击路由：点到我们的标签 / 关闭钮上时走调用方处理器并截住事件；
 * 点到宿主自己的标签上且该会话有工具激活时，先把工具收起来再放行。
 * @returns 是否是我们处理了这次点击。
 */
export function handleToolsRowClick(event: { target: unknown; preventDefault(): void; stopPropagation(): void }, handlers: ToolsRowHandlers): boolean {
  const target = event.target as unknown as RowElementLike | null
  if (target === null || typeof target.closest !== 'function') return false
  const content = sessionContentOf(target)
  const sessionId = content === null ? undefined : sessionOfContent(content)
  if (sessionId === undefined) return false
  const close = target.closest(`[${TAB_CLOSE_ATTR}]`) as RowElementLike | null
  if (close !== null) {
    const tabId = close.getAttribute(TAB_ID_ATTR)
    if (tabId === null) return false
    event.stopPropagation()
    event.preventDefault()
    handlers.closeTab(sessionId, tabId)
    return true
  }
  // 自建行自己的「对话」标签：回到对话（自建行模式下宿主对话标签不在场）。
  const chatButton = target.closest(`[${CHAT_BUTTON_ATTR}]`) as RowElementLike | null
  if (chatButton !== null) {
    event.stopPropagation()
    handlers.activateChat(sessionId)
    return true
  }
  const tab = target.closest(`[${TAB_ATTR}]`) as RowElementLike | null
  if (tab !== null) {
    const kind = tab.getAttribute(TAB_KIND_ATTR)
    event.stopPropagation()
    if (kind !== null) {
      if (kind === 'files') handlers.openFilesTab(sessionId)
      else handlers.openKind(sessionId, kind as ToolRowKind)
    } else {
      const tabId = tab.getAttribute(TAB_ID_ATTR)
      if (tabId === null) return false
      handlers.selectTab(sessionId, tabId)
    }
    return true
  }
  // 宿主自己的标签（对话 / 轨迹）：有工具激活时先回对话，避免「点了没反应」。
  const hostTab = target.closest('[data-conversation-tabs] button[role=tab]')
  if (hostTab !== null) {
    const snapshot = handlers.snapshot(sessionId)
    const activeTool = snapshot.tabs.find(item => item.kind !== 'chat' && isActive(snapshot, item))
    if (activeTool !== undefined) handlers.activateChat(sessionId)
  }
  return false
}

/**
 * 把行补挂到页面上：目录变化后新会话 / 新行会冒出来，所以盯着页面变化同步；
 * 工具状态变化也走同一份同步。
 */
export function attachToolsRow(handlers: ToolsRowHandlers): () => void {
  if (typeof document === 'undefined') return () => {}
  const doc = document as unknown as RowDocumentLike
  const sync = (): void => {
    for (const root of doc.querySelectorAll('[data-conversation-content][data-conversation-session]')) {
      syncSessionToolsRow(root as RowElementLike, doc, handlers, {})
    }
  }
  // 捕获阶段：我们的标签先于宿主的视图切换拿到点击。
  const onClick = (event: Event): void => { handleToolsRowClick(event, handlers) }
  document.addEventListener('click', onClick, true)
  const observer = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(sync)
  observer?.observe(document.body, { childList: true, subtree: true })
  const unsubscribe = handlers.subscribe(sync)
  sync()
  return () => {
    document.removeEventListener('click', onClick, true)
    observer?.disconnect()
    unsubscribe()
  }
}
