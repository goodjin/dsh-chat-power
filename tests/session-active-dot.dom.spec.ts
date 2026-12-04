// @vitest-environment jsdom
/**
 * 会话活跃小圆点（2026-12-04）：会话在跑时，会话标签文字前挂一枚轻微呼吸的
 * 小圆点，跑完即摘掉。
 *
 * 钉住四件事：
 * 1. 宿主行（标题栏里那一行）：活跃时圆点挂在宿主的「对话」标签按钮里、排在
 *    文字之前；不活跃时摘掉；
 * 2. 自建行（宿主行缺席）：圆点挂在我们自己画的「会话」标签上；
 * 3. 宿主重渲染把圆点抹掉后，同步会把它补回去（护栏不能只看签名）；
 * 4. 手动点会话标签仍然切回会话（小圆点是装饰，不接管点击）。
 */
import { describe, expect, it } from 'vitest'

import {
  ACTIVE_DOT_ATTR,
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
}

/** 按 app.asar 里 dsh-client-ui-conversation 的真实嵌套搭一棵会话 DOM。 */
function buildSession(sessionId: string, withHostRow = true): Built {
  const panel = document.createElement('div')
  const header = document.createElement('header')
  let hostRow: HTMLElement | null = null
  let hostTab: HTMLElement | null = null
  if (withHostRow) {
    hostRow = document.createElement('div')
    hostRow.setAttribute('data-conversation-tabs', '')
    hostRow.setAttribute('role', 'tablist')
    hostTab = document.createElement('button')
    hostTab.setAttribute('role', 'tab')
    const label = document.createElement('span')
    label.textContent = '对话'
    hostTab.appendChild(label)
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
  return { content, hostRow, hostTab }
}

const handlers = (active: () => boolean, actions: string[] = []): ToolsRowHandlers => ({
  snapshot: () => ({ active: 't1', tabs: [{ id: 't1', kind: 'local', title: 'a.md' }] }),
  activateChat: sessionId => { actions.push(`chat:${sessionId}`) },
  selectTab: () => {},
  openKind: () => {},
  closeTab: () => {},
  subscribe: () => () => {},
  openFilesTab: () => {},
  labels: { chat: '会话', kinds: { browser: '浏览器', terminal: '终端' }, openFiles: '文件树' },
  isActive: () => active(),
  conversationLabel: () => '对话',
})

describe('会话活跃小圆点', () => {
  it('宿主行：活跃时圆点挂在「对话」标签里、排在文字之前；结束即摘掉', () => {
    const { content, hostTab } = buildSession('dot-1')
    let active = true
    const h = handlers(() => active)
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    const dot = hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)
    expect(dot).not.toBeNull()
    // 圆点在文字之前。
    expect(hostTab!.firstElementChild).toBe(dot)
    expect(hostTab!.textContent).toContain('对话')

    active = false
    syncSessionToolsRow(content as unknown as RowElementLike, doc(), h, {})
    expect(hostTab!.querySelector(`[${ACTIVE_DOT_ATTR}]`)).toBeNull()
    expect(hostTab!.textContent).toContain('对话')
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
