/**
 * 「当前正在编辑的工作区文件路径」——按会话隔离的单一真相源。
 *
 * 会话区那棵树原先从工具标签的 contentId（`edit://…`）推导当前文件；右侧栏的
 * 树不在 `toolsState` 里，拿不到那个推导。于是把「正在编辑哪个文件」提到编辑
 * 事务这一层（`composer-edit-state` 本就按 sessionId 持有编辑事务），两侧树
 * 都订阅它——改一边另一边跟着变，切会话也各认各的。
 *
 * 打开成功写入、编辑事务结束时清除；与 `composer-edit-state` 的 entries 同寿。
 */
export interface CurrentFilePathStore {
  subscribe(listener: () => void): () => void
  /** 该会话当前编辑中的工作区相对路径；没有为 undefined。 */
  get(sessionId: string): string | undefined
  /** 写入/清除（`undefined` 即清除）。 */
  set(sessionId: string, path: string | undefined): void
}

function createStore(): CurrentFilePathStore {
  const paths = new Map<string, string>()
  const listeners = new Set<() => void>()
  const notify = (): void => { for (const listener of listeners) listener() }
  return {
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    get(sessionId) { return paths.get(sessionId) },
    set(sessionId, path) {
      if (path === undefined) paths.delete(sessionId)
      else paths.set(sessionId, path)
      notify()
    },
  }
}

export const currentEditingPath = createStore()
