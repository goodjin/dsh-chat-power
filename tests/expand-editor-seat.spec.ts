/**
 * 展开大编辑区的座位注册：进 composer 的 overlay 列座位，与本机文件卡共存。
 *
 * 与本机文件卡同一条座位（`conversation.input.overlay`），但用**自己的 id**、
 * 不占别人的格子；注册失败也不拖垮其它表面。
 */
import { describe, expect, it } from 'vitest'
import { EXPAND_EDITOR_ID, registerExpandEditor } from '../src/expand-editor.tsx'
import { registerConversationSurfaces } from '../src/conversation-surfaces.tsx'

const t = ((k: string) => k) as never

function fakeSlots() {
  const registered: { name: string; options: Record<string, unknown> }[] = []
  const slots = {
    entries: (key: string) => key === 'conversation.chat.node'
      ? [
          { options: { key: 'assistant-step', priority: 0 }, component: () => null },
          { options: { key: 'turn-error', priority: 0 }, component: () => null },
        ]
      : [],
    subscribe: (_key: string, fn: () => void) => { fn(); return () => {} },
    inject: (key: string, callback: () => unknown) => { callback(); return () => {} },
    register: (options: Record<string, unknown>, _component: unknown) => {
      registered.push({ name: options.name as string, options })
      return () => {}
    },
  }
  return { slots, registered }
}

function makeCtx(slots: unknown) {
  return {
    slots,
    get: () => undefined,
    effect: (cb: () => unknown) => { cb(); return () => {} },
  }
}

describe('展开大编辑区座位注册', () => {
  it('注册进 overlay 列座位，用自己的 id', () => {
    const { slots, registered } = fakeSlots()
    const dispose = registerExpandEditor(slots as Parameters<typeof registerExpandEditor>[0], { t })
    const entry = registered.find(r => r.name === 'conversation.input.overlay')
    expect(entry?.options.id).toBe(EXPAND_EDITOR_ID)
    expect(typeof dispose).toBe('function')
  })

  it('本机文件卡与展开区可同注册进 overlay（list 列座位不冲突）', () => {
    const { slots, registered } = fakeSlots()
    registerExpandEditor(slots as Parameters<typeof registerExpandEditor>[0], { t })
    const overlayEntries = registered.filter(r => r.name === 'conversation.input.overlay')
    expect(overlayEntries.length).toBe(1)
    expect(overlayEntries[0]?.options.id).toBe(EXPAND_EDITOR_ID)
    // 另一个表面的注册不受本座位影响。
    registerConversationSurfaces(makeCtx(slots) as Parameters<typeof registerConversationSurfaces>[0])
        const frames = registered.filter(r => r.name === 'conversation.chat.node')
    expect(frames.length, 'EXTRA_FRAMES 节点帧照常注册').toBeGreaterThan(0)
    expect(frames.every(r => r.options.key !== 'assistant-step'), 'assistant-step 不接管').toBe(true)
  })

  // 多标签文件编辑（2026-11-27 起，2026-11-27 修复渲染位置）：TabbedEditSurface 必须
  // 注册进 composer 的 overlay 座位，不在工具区 ToolArea 里另起一块。原因：
  // ComposerEditSurface 的 resizeEditor 靠 anchor.closest('[data-composer-card]') 拿
  // 宿主输入框卡片算高度——只有渲染在 overlay 座位（宿主把 overlay 渲染进
  // [data-composer-card] 内部）才拿得到；在 ToolArea 里渲染 closest 找不到
  // composer-card，编辑卡塌成小框（2026-11-27 线上回归）。
  it('多标签文件编辑注册进 overlay 座位（不在 ToolArea 里另起一块）', () => {
    const { slots, registered } = fakeSlots()
    registerConversationSurfaces(makeCtx(slots) as Parameters<typeof registerConversationSurfaces>[0])
    const overlayEntries = registered.filter(r => r.name === 'conversation.input.overlay')
    const tabbedEdit = overlayEntries.find(r => r.options.id === 'chat-power-tabbed-edit')
    expect(tabbedEdit, 'TabbedEditSurface 应注册进 overlay 座位').toBeDefined()
    expect(tabbedEdit?.options.order).toBe(24)
  })
})
