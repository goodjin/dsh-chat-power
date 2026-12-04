// @vitest-environment jsdom
/**
 * 会话活跃小圆点（2026-12-04）：会话在跑时，会话标签文字前挂一枚轻微呼吸的
 * 小圆点，跑完即摘掉。
 *
 * 钉住六件事：
 * 1. 宿主行（标题栏里那一行）：活跃时圆点挂在「对话」标签里、排在文字之前；
 *    不活跃时摘掉；
 * 2. 圆点插在**装文字的那一层里面**（不是标签正文的兄弟）——正文是块级，
 *    当兄弟会多出一行匿名块、按钮被撑高（复核 B1；布局量测见
 *    tests/tab-dot-layout.spec.ts 的真实浏览器量测）；
 * 3. 自建行（宿主行缺席）：圆点挂在我们自己画的「会话」标签上；
 * 4. 宿主重渲染把圆点抹掉后，同步会把它补回去；
 * 5. 活跃翻转**不重建标签组**（重建会把标签按钮换掉，焦点与悬停随之丢失）；
 * 6. 读屏用户能听到运行状态（视觉隐藏的 live region 播报运行中/已结束）。
 */
import { describe, expect, it } from 'vitest'

import {
  ACTIVE_DOT_ATTR,
  ACTIVE_STATUS_ATTR,
  CHAT_BUTTON_ATTR,
  GROUP_ATTR,
  ROW_ATTR,
  handleToolsRowClick,
  syncSessionToolsRow,
  type RowDocumentLike,
  type RowElementLike,
  type ToolsRowHandlers,
} from '../src/tools-tabs.ts'

const doc = (): RowDocumentLike => document as unknown as RowDocumentLike

interface Built {
  readonly content: HTMLElement
  readonly hostRow: HTMLElement | null
  readonly hostTab: HTMLElement | null
  readonly hostLabel: HTMLElement | null
}

/** 按 app.asar 里 dsh-client-ui-conversation 的真实嵌套搭一棵会话 DOM。 */
function buildSession(sessionId: string, withHostRow = true): Built {
  const panel = document.createElement('div')
  const header = document.createElement('header')
  let hostRow: HTMLElement | null = null
  let hostTab: HTMLElement | null = null
  let hostLabel: HTMLElement | null = null
  if (withHostRow) {
    hostRow = document.createElement('div')
    hostRow.setAttribute('data-conversation-tabs', '')
    hostRow.setAttribute('role', 'tablist')
    hostTab = document.createElement('button')
    hostTab.setAttribute('role', 'tab')
    // 宿主的标签正文是 display:block 的一层（app.asar 的 .tabLabel）。
    hostLabel = document.createElement('span')
    hostLabel.textContent = '对话'
    hostTab.appendChild(hostLabel)
    hostRow.appendChild(hostTab)
    header.appendChild(hostRow)
  }
  const content = document.createElement('div')
  content.setAttribute('data-conversation-content', '')
  content.setAttribute('data-conversation-session', sessionId)
  const scroll = document.createElement('div')
  scroll.setAttribute('data-conversation-scroll', '')
  content.appendChild(scroll)
  panel.appendChild(header)
  panel.appendChild(content)
  document.body.appendChild(panel)
  return { content, hostRow, hostTab, hostLabel }
}

const handlers = (active: () => boolean, actions: string[] = []): ToolsRowHandlers => ({
  snapshot: () => ({ active: 't1', tabs: [{ id: 't1', kind: 'local', title: 'a.md' }] }),
  activateChat: sessionId => { actions.push(`chat:${sessionId}`) },
  selectTab: () => {},
  openKind: () => {},
  closeTab: () => {},
  subscribe: () => () => {},
  openFilesTab: () => {},
  labels: {
    chat: '会话',
    kinds: { browser: '浏览器', terminal: '终端' },
    openFiles: '文件树',
    running: '会话运行中',
    finished: '会话已结束',
  },
  isActive: () => active(),
  conversationLabel: () => '对话',
})

describe('会话活跃小圆点', () => {
  it('宿主行：活跃时圆点挂在「对话」标签里、排在文字之前；结束即摘掉', () => {
    const { content, hostTab, hostLabel } = buildSession('dot-1')
    let active = true
    const h = handlers(() => active)
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    const dot = hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)
    expect(dot).not.toBeNull()
    // 圆点在文字之前，且与文字同处一层（不是块级正文的兄弟）。
    expect(hostLabel!.firstElementChild).toBe(dot)
    expect(hostTab!.querySelectorAll(`[${ACTIVE_DOT_ATTR}]`).length).toBe(1)

    active = false
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    expect(hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)).toBeNull()
    expect(hostTab!.textContent).toContain('对话')
  })

  it('圆点不新增标签按钮的元素子节点（块级正文旁多一个兄弟就会多出一行匿名块）', () => {
    const { content, hostTab } = buildSession('dot-2b')
    const h = handlers(() => true)
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    // 按钮下仍然只有标签正文那一层；圆点在里面。
    expect(hostTab!.children.length).toBe(1)
    expect(hostTab!.firstElementChild!.querySelector(`[${ACTIVE_DOT_ATTR}]`)).not.toBeNull()
  })

  it('自建行（宿主行缺席）：圆点挂在我们自己画的「会话」标签上', () => {
    const { content } = buildSession('dot-2', false)
    let active = true
    const h = handlers(() => active)
    const row = syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})!
    const chatButton = row.querySelector(`[${CHAT_BUTTON_ATTR}]`)
    expect(chatButton).not.toBeNull()
    expect(chatButton!.querySelector(`[${ACTIVE_DOT_ATTR}]`)).not.toBeNull()

    active = false
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    expect(chatButton!.querySelector(`[${ACTIVE_DOT_ATTR}]`)).toBeNull()
  })

  it('宿主重渲染把圆点抹掉后，同步会补回去', () => {
    const { content, hostTab } = buildSession('dot-3')
    const h = handlers(() => true)
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    expect(hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)).not.toBeNull()
    // 模拟宿主重渲染：圆点被抹掉。
    hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)!.remove()
    expect(hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)).toBeNull()
    // 再同步一次（宿主行重渲染会触发页面的同步）：圆点补回来。
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    expect(hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)).not.toBeNull()
  })

  it('活跃翻转不重建标签组：标签按钮是同一个节点（焦点/悬停不丢）', () => {
    const { content, hostRow } = buildSession('dot-4b')
    let active = false
    const h = handlers(() => active)
    const row = syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})!
    const group = row.querySelector(`[${GROUP_ATTR}]`)!
    const firstTab = group.querySelector('button')!
    active = true
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    active = false
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    // 标签组与组里的标签按钮都没被换掉。
    expect(row.querySelector(`[${GROUP_ATTR}]`)).toBe(group)
    expect(group.querySelector('button')).toBe(firstTab)
    expect(hostRow!.querySelector(`[${GROUP_ATTR}]`)).toBe(group)
  })

  it('读屏用户能听到运行状态：live region 播报运行中/已结束', () => {
    const { content } = buildSession('dot-4c')
    let active = true
    const h = handlers(() => active)
    const row = syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})!
    const status = row.querySelector(`[${ACTIVE_STATUS_ATTR}]`)
    expect(status).not.toBeNull()
    expect(status!.getAttribute('role')).toBe('status')
    expect(status!.getAttribute('aria-live')).toBe('polite')
    expect(status!.textContent).toBe('会话运行中')

    active = false
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    expect(row.querySelector(`[${ACTIVE_STATUS_ATTR}]`)!.textContent).toBe('会话已结束')
  })

  it('手动点会话标签仍然切回会话（小圆点是装饰，不接管点击）', () => {
    const { content, hostTab } = buildSession('dot-4')
    const actions: string[] = []
    const h = handlers(() => true, actions)
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    const dot = hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)!
    const handled = handleToolsRowClick(
      { target: dot, preventDefault: () => {}, stopPropagation: () => {} },
      h,
    )
    expect(handled).toBe(false)
    expect(actions).toEqual(['chat:dot-4'])
  })

  it('标签组照旧挂在宿主行里（本次改动没动标签结构）', () => {
    const { content, hostRow } = buildSession('dot-5')
    const h = handlers(() => true)
    const row = syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    expect(row).toBe(hostRow)
    expect(hostRow!.querySelector(`[${GROUP_ATTR}]`)).not.toBeNull()
    expect(content.querySelector(`[${ROW_ATTR}]`)).toBeNull()
  })
})
