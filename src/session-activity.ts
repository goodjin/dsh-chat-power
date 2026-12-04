/**
 * 会话「正在跑」的状态。
 *
 * 真相源是宿主客户端的会话投影：`ctx.sessions.binding(sessionId).session` 的
 * 快照里 `running` 为真即这个会话正在处理（app.asar 里 ui-chat 的 ChatFlow
 * 与 dsh-client-ui-conversation 的会话快捷键读的是同一份判据：
 * `binding.session.getSnapshot().running`）。
 *
 * 本模块只做两件事：按会话记住这一位 + 变化时通知订阅者。判据不在这里另造
 * 一套、也不从 DOM 猜——「发送后一直闪」的根因正是开始信号与结束信号来自
 * 不同地方，所以两者必须同源、同一次订阅里翻转。
 */

/** 宿主会话投影里我们要的那一位（其余字段用不到）。 */
export interface SessionRunningSnapshot {
  readonly running?: boolean
}

/** 宿主会话投影的可观察面（快照 + 订阅）。 */
export interface SessionRunningFace {
  getSnapshot(): SessionRunningSnapshot | undefined
  subscribe(listener: () => void): () => void
}

/** 宿主会话绑定面。 */
export interface SessionBindingFace {
  readonly session?: SessionRunningFace
}

/** 宿主会话服务面（浏览器那一半）。 */
export interface SessionsFace {
  binding(sessionId: string): SessionBindingFace | undefined
}

/** 按会话记住「正在跑」并广播变化。 */
export class SessionActivity {
  private running = new Map<string, boolean>()
  private listeners = new Set<() => void>()
  /** 订阅活跃状态变化；退订函数照 useSyncExternalStore 的约定返回。 */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  /** 这个会话是否正在跑。 */
  isActive = (sessionId: string): boolean => this.running.get(sessionId) === true
  /** 记一次活跃状态；值没变不通知（免得标签行白重画）。 */
  setRunning(sessionId: string, running: boolean): void {
    const next = running === true
    if ((this.running.get(sessionId) === true) === next) return
    if (next) this.running.set(sessionId, true)
    else this.running.delete(sessionId)
    for (const listener of this.listeners) listener()
  }
  dispose(): void { this.running.clear(); this.listeners.clear() }
}

/** 全局单例：标签行与输入框共用这一份活跃状态。 */
export const sessionActivity = new SessionActivity()

/** 轮询间隔（毫秒）：binding 还没挂上、或订阅漏了事件时靠它收敛。 */
export const RUNNING_POLL_MS = 500

/**
 * 盯住某个会话的 running 字段。
 *
 * 开始与结束都来自**同一份快照**：跑起来时宿主把 `running` 置真，跑完置假，
 * 两者在同一个快照里翻转——不会出现「开始了却收不到结束」的常亮。
 *
 * 另有一层保险：会话绑定是**活的**（切会话、宿主重建绑定都会换一个新的绑定
 * 对象），订阅只挂在当时那一个上。所以这里定期重新解析绑定：绑定换了就换订
 * 阅，绑定还没挂上就继续等——「初次挂载拿不到」不再是一次性的失联，running
 * 也不会停在 true（2026-12-04 复核 S3）。
 *
 * @param sessions - 宿主会话服务面。
 * @param sessionId - 会话 id。
 * @param activity - 活跃状态存储。
 * @param options - 轮询间隔（默认 {@link RUNNING_POLL_MS}）。
 * @returns 退订函数（退订即清掉该会话的活跃标记）。
 */
export function watchSessionRunning(
  sessions: SessionsFace,
  sessionId: string,
  activity: SessionActivity,
  options?: { readonly pollMs?: number },
): () => void {
  const pollMs = options?.pollMs ?? RUNNING_POLL_MS
  let binding: SessionBindingFace | undefined
  let off: (() => void) | undefined
  const read = (): void => {
    let running = false
    try { running = binding?.session?.getSnapshot()?.running === true } catch { running = false }
    activity.setRunning(sessionId, running)
  }
  const resolve = (): void => {
    let next: SessionBindingFace | undefined
    try { next = sessions.binding(sessionId) } catch { next = undefined }
    if (next !== binding) {
      off?.()
      off = undefined
      binding = next
      const face = binding?.session
      if (face !== undefined) {
        try { off = face.subscribe(read) } catch { off = undefined }
      }
    }
    read()
  }
  resolve()
  const timer = setInterval(resolve, pollMs)
  return () => {
    clearInterval(timer)
    off?.()
    activity.setRunning(sessionId, false)
  }
}
