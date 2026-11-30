/**
 * 输入框上的模型名：provider 名 + 模型名，原样拼出来。
 *
 * 来历（2026-11-30 从 `@goodjin2/dsh-acp-agent` 搬来）：那个插件从桌面版 profile
 * 里退役之后，占着官方标签子座位的人没了，输入框与模型菜单回落到「裸模型名」，
 * 分不清是哪个 agent 的模型。这枚标签本来就跟具体 agent 无关（谁家的模型都加
 * 前缀），按归属应当留在会话区增强里，所以整套搬到本包。
 *
 * 座位契约（DSH 0.2.1-rc.2 起）：
 * - 官方在 `conversation.input.model` 座位里声明子座位
 *   `conversation.input.model.label`，可见的模型名由这个子座位渲染；没有占用者
 *   时回退成裸模型名。
 * - `slots.inject` 等它出现，顺序无关；props 里直接带着 provider（{id,name}）与
 *   model，不需要模型目录服务（那一处「读不到就静默」的风险随之消失）。
 * - 座位本身仍由官方渲染（两段式菜单、搜索、强度选择、提示都是官方的），本组件
 *   只占标签，不替换座位。
 *
 * 代价与取舍：
 * - 官方那个 1017 角标（只对官方 Flash 的某一个固定版本）由本组件复刻——我们
 *   接管了这个座位，就不把它弄丢；复刻的那几行条件写在下面，官方改了这里会漂，
 *   但只影响一个模型的一个角标。
 * - 菜单排序用官方的顺序，本组件不干预。
 */

import { Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactElement } from 'react'
import { NAMESPACE } from './locales.ts'

/** 官方在 0.2.1-rc.2 声明的模型标签子座位。 */
export const MODEL_LABEL_SLOT = 'conversation.input.model.label'

/** 官方那个标签占用者的优先级（0）；我们用更低的盖住它。 */
const UPSTREAM_PRIORITY = 0

/** 座位按优先级从小到大渲染，所以 -10 才是「我们赢」。 */
const SHADOW_PRIORITY = -10

/**
 * 官方 1017 角标的三个条件（复刻自 dsh-client-ui-deepseek-model-label-1017）。
 *
 * 只有「官方 provider + 那个固定版本的 Flash」才挂角标；其余一律是裸前缀 + 模型名。
 */
const BADGE_PROVIDERS = ['deepseek-account', 'deepseek-official']
const BADGE_MODEL_ID = 'deepseek-flash'
const BADGE_MODEL_NAME = 'DeepSeek-V4.1-Flash'

/** The provider group one model belongs to, as the label slot hands it over. */
export type LabelProvider = {
  readonly id: string
  readonly name: string
}

/** The model the label slot hands over. */
export type LabelModel = {
  readonly id: string
  readonly name: string
}

/** Where the label is rendered: the composer seat or a menu row. */
export type LabelPlacement = 'composer' | 'menu' | string

/** The props the label slot passes to its occupant (上游 ModelLabelOwner 的形状）。 */
export type ModelLabelProps = {
  readonly provider: LabelProvider
  readonly model: LabelModel
  readonly placement: LabelPlacement
  readonly selected: boolean
  readonly t: (key: string) => string
}

/**
 * 给模型名加的 provider 前缀，或空串。
 *
 * **一律加**：DSH 上配置的 provider 与外部 agent 一视同仁，界面上永远能一眼看出
 * 这是哪个 provider 的模型。
 *
 * **不去重**：模型名里碰巧出现 provider 名（IQuest 的模型叫 iquest-q1、Grok 的
 * 模型叫 Grok 4.7）不是「已经带了前缀」的信号。去重会让前缀规则随命名漂移。
 *
 * provider 名为空时没有前缀可言（那会拼出「· 模型名」）。
 *
 * @param provider - 标签座位给的那个 provider 组。
 * @param model - 标签座位给的那个模型；**故意不拿它做判断**（见上）。
 * @returns 带分隔符的前缀，或空串。
 */
export function providerPrefix(provider: LabelProvider, _model: LabelModel): string {
  if (provider.name === '') return ''
  return `${provider.name} · `
}

/**
 * 我们占用的模型标签：provider 前缀 + 模型名，官方那个 1017 角标一并复刻。
 *
 * @param props - 标签座位的 props（provider、model、字典读法）。
 * @returns 标签节点。
 */
export function ModelLabelWithProvider(props: ModelLabelProps): ReactElement {
  const { provider, model, t } = props
  const prefix = providerPrefix(provider, model)
  if (BADGE_PROVIDERS.includes(provider.id) === false) {
    // 非官方 provider：只有前缀。
    return <>{`${prefix}${model.name}`}</>
  }
  if (model.id !== BADGE_MODEL_ID || model.name !== BADGE_MODEL_NAME) {
    return <>{`${prefix}${model.name}`}</>
  }
  return (
    <span className={labelClassName}>
      <span>{`${prefix}${model.name}`}</span>
      {' '}
      <Tag tone="info">{t('modelLabel.badge1017')}</Tag>
    </span>
  )
}

/** 我们自己的类名（官方那份的 CSS 模块不归我们管）。 */
const labelClassName = 'chat-power-model-label'

/** The slot host this module registers into. */
export type ModelLabelSlotHost = {
  inject(slot: string, callback: () => () => void): () => void
  // The real register takes the full options table; this module only ever
  // passes name+priority+locale, and the return is a disposer.
  register(options: { name: string; priority?: number; locale?: string }, component: unknown): () => void
}

/** The kill switch: `off` leaves the official label in place. */
export const MODEL_LABEL_STORAGE_KEY = 'acp-agent.modelSeat'

/** 改名前的旧键；只为一次性迁移保留（旧值搬新键后即删）。 */
const LEGACY_MODEL_LABEL_STORAGE_KEY = 'threadharbor.modelSeat'

/**
 * Whether the kill switch is set to `off`.
 *
 * Absent localStorage (a server render, a locked-down browser) counts as on:
 * only an explicit `off` retreats.
 *
 * @returns true when this browser asked for the official label.
 */
export function modelLabelShadowedOff(): boolean {
  try {
    const storage = globalThis.localStorage
    let stored = storage?.getItem(MODEL_LABEL_STORAGE_KEY) ?? null
    if (stored === null) {
      // 键名一代迁移：旧键在场就搬过来，之后只认新键。
      stored = storage?.getItem(LEGACY_MODEL_LABEL_STORAGE_KEY) ?? null
      if (stored !== null) {
        storage?.setItem(MODEL_LABEL_STORAGE_KEY, stored)
        storage?.removeItem(LEGACY_MODEL_LABEL_STORAGE_KEY)
      }
    }
    return stored === 'off'
  } catch {
    return false
  }
}

/**
 * Register our label over the official one.
 *
 * @param slots - the slot host, to register into once the official seat
 * declares the label slot.
 * @returns the disposer that hands the label back to the official occupant; a
 * no-op when the kill switch asked for the official label.
 */
export function registerModelLabel(slots: ModelLabelSlotHost): () => void {
  if (modelLabelShadowedOff()) return () => {}
  return slots.inject(MODEL_LABEL_SLOT, () => slots.register(
    {
      name: MODEL_LABEL_SLOT,
      priority: SHADOW_PRIORITY,
      // 座位按这个命名空间把字典读法交给占用者（官方那个占用者就是这么拿角标
      // 文案的）；我们的命名空间是本包自己的，键在 locales.ts 里。
      locale: NAMESPACE,
    },
    ModelLabelWithProvider,
  ))
}

/** The priority the official occupant registers at, for tests and docs. */
export const OFFICIAL_LABEL_PRIORITY = UPSTREAM_PRIORITY
