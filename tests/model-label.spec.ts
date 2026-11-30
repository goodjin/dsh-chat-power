/**
 * 输入框模型名标签：provider 前缀 + 模型名。
 *
 * 钉住三条：
 * - 前缀一律加、不去重（模型名里碰巧有 provider 名也照加）；provider 名为空才不加；
 * - 注册进官方标签子座位，优先级低于官方（-10 才盖得住 0）；
 * - 存储里的 off 是唯一的退路（坏了/没有都算开着）。
 */

import { describe, expect, it, vi } from 'vitest'
import {
  MODEL_LABEL_SLOT,
  MODEL_LABEL_STORAGE_KEY,
  OFFICIAL_LABEL_PRIORITY,
  providerPrefix,
  registerModelLabel,
} from '../src/model-label.tsx'

const GLM = { id: 'GLM-5.3', name: 'GLM 5.3' }

describe('providerPrefix', () => {
  it('provider 名 + 分隔符 + 模型名', () => {
    expect(providerPrefix({ id: 'acp:acp-zcode', name: 'ZCode' }, GLM)).toBe('ZCode · ')
  })

  it('provider 名为空时没有前缀', () => {
    expect(providerPrefix({ id: 'x', name: '' }, GLM)).toBe('')
  })

  it('模型名里带 provider 名也照加前缀（不去重）', () => {
    expect(providerPrefix({ id: 'iquest', name: 'IQuest' }, { id: 'IQuest-Q1', name: 'IQuest-Q1' })).toBe('IQuest · ')
  })
})

describe('registerModelLabel', () => {
  it('注册进标签子座位，优先级比官方低、带本包词典命名空间', () => {
    const register = vi.fn(() => () => {})
    const slots = { inject: vi.fn((_slot: string, cb: () => () => void) => cb()), register }
    registerModelLabel(slots as never)
    expect(slots.inject).toHaveBeenCalledWith(MODEL_LABEL_SLOT, expect.any(Function))
    const [options] = register.mock.calls[0] as unknown as [{ name: string; priority: number; locale: string }]
    expect(options.name).toBe(MODEL_LABEL_SLOT)
    expect(options.priority).toBeLessThan(OFFICIAL_LABEL_PRIORITY)
    expect(options.locale).toBe('chatPower')
  })

  it('存储里是 off 时退回官方标签，不注册', () => {
    const storage = new Map<string, string>([[MODEL_LABEL_STORAGE_KEY, 'off']])
    ;(globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value) },
      removeItem: (key: string) => { storage.delete(key) },
    }
    const slots = { inject: vi.fn(), register: vi.fn() }
    const dispose = registerModelLabel(slots as never)
    expect(slots.inject).not.toHaveBeenCalled()
    expect(typeof dispose).toBe('function')
    delete (globalThis as { localStorage?: unknown }).localStorage
  })
})
