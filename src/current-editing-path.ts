/**
 * 「当前正在编辑的工作区文件路径」——按会话 + 标签隔离的单一真相源。
 *
 * 会话区那棵树原先从工具标签的 contentId（`edit://…`）推导当前文件；右侧栏的
 * 树不在 `toolsState` 里，拿不到那个推导。于是把「正在编辑哪个文件」提到编辑
 * 事务这一层（`composer-edit-state` 本就按标签持有编辑事务），两侧树
 * 都订阅它——改一边另一边跟着变，切会话也各认各的。
 *
 * 多标签编辑（2026-11-27 起）：一个会话可以同时有多个编辑标签（每个文件
 * 一条），所以路径按「会话 → 标签 id → 路径」两级存。树的 currentPath
 * 取**活动标签**那条路径（`activePathOf`），切标签高亮跟着变。
 *
 * 打开成功写入、编辑事务结束时清除；与 `composer-edit-state` 的 entries 同寿。
 */
export interface CurrentFilePathStore {
  subscribe(listener: () => void): () => void
  /**
   * 该会话某个编辑标签当前编辑中的工作区相对路径；没有为 undefined。
   * （旧签名 `get(sessionId)` 保留为「会话内任意一条」的兼容读法。）
   */
  get(sessionId: string, tabId?: string): string | undefined
  /** 写入/清除（`undefined` 即清除）某标签的路径。 */
  set(sessionId: string, tabId: string, path: string | undefined): void
  /**
   * 该会话**活动编辑标签**的路径：没有活动标签时退回最近写入的一条
   * （兼容「每会话一个路径」的旧读法，右侧栏树与会话区树都用它）。
   */
  activePathOf(sessionId: string): string | undefined
}

function createStore(): CurrentFilePathStore {
  // sessionId → tabId → path；tabId 顺序 = 写入先后，取「最近写入」作活动标签回退。
  const paths = new Map<string, Map<string, string>>()
  const order = new Map<string, string[]>()
  const listeners = new Set<() => void>()
  const notify = (): void => { for (const listener of listeners) listener() }
  const touch = (sessionId: string, tabId: string): void => {
    const seq = (order.get(sessionId) ?? []).filter(item => item !== tabId)
    seq.push(tabId)
    order.set(sessionId, seq)
  }
  return {
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    get(sessionId, tabId) {
      const sessionPaths = paths.get(sessionId)
      if (sessionPaths === undefined) return undefined
      if (tabId === undefined) return sessionPaths.values().next().value as string | undefined
      return sessionPaths.get(tabId)
    },
    set(sessionId, tabId, path) {
      let sessionPaths = paths.get(sessionId)
      if (sessionPaths === undefined) { sessionPaths = new Map(); paths.set(sessionId, sessionPaths) }
      if (path === undefined) {
        sessionPaths.delete(tabId)
        order.set(sessionId, (order.get(sessionId) ?? []).filter(item => item !== tabId))
        if (sessionPaths.size === 0) paths.delete(sessionId)
      } else {
        sessionPaths.set(tabId, path)
        touch(sessionId, tabId)
      }
      notify()
    },
    activePathOf(sessionId) {
      const sessionPaths = paths.get(sessionId)
      if (sessionPaths === undefined || sessionPaths.size === 0) return undefined
      const seq = order.get(sessionId) ?? []
      for (let index = seq.length - 1; index >= 0; index -= 1) {
        const path = sessionPaths.get(seq[index]!)
        if (path !== undefined) return path
      }
      return sessionPaths.values().next().value as string | undefined
    },
  }
}

export const currentEditingPath = createStore()
