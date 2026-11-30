# 多标签文件编辑设计

## 这份图回答什么

一句话：把「每会话同时只能编辑一个文件」的单事务模型，改成「每会话多标签、每个文件一个独立编辑草稿」；文件编辑标签落在顶部标签条（toolsState 标签条），活动标签接管宿主输入框，非活动标签用自己独立文本域维持草稿；右侧栏树、会话区树点文件时新开或聚焦一个 file-edit 标签，不再被「请先完成当前编辑」挡住；仅保存 / 发送到会话 / 发送到新会话按标签独立。

设计做到「下游前端能照着拆任务、不必重新发明设计」的程度，并区分三档证据：

- **【契约】** — 宿主官方文档明确支持，照着接即可。
- **【复用】** — chat-power 现状里已有、本方案直接调用或薄包装。
- **【需设计】** — 现有代码没有、要新增的接线；下面写到函数与生命周期级别。

核对时间：2026-11-27，对照 `dsh-v0.2.2-rc.1` 文档与当前源码。

---

## 三档证据速览

| 设计点 | 档位 | 依据 |
| --- | --- | --- |
| toolsState 已是多标签系统（每会话多 tab、每 tab 独立 kind/contentId/title/draft） | 【复用】 | tools-state.ts 现状，文件编辑标签用 kind='file-edit'、contentId='edit://<路径>' 天然适配 |
| 标签条渲染 file-edit 标签（与 browser/terminal/text 标签并存、关闭、草稿记忆） | 【复用】 | tools-tabs.ts 的 `for (const tab of snapshot.tabs)` 循环对非 chat/files/browser/terminal 的标签已画 Chrome 式标签壳 |
| 按「会话 + contentId」存草稿的 docs Map 已部分具备 | 【复用】 | conversation-tools.tsx:149-168 `docs.get(docKey(id, tab.contentId))` + `onDraftChange` + `onSave` + `onClose` |
| 写回通道 saveWorkspaceText 已就绪、按路径写回 | 【复用】 | workspace-save.ts，与标签无关 |
| ComposerEditSurface 的挂载/卸载机制（header 挂卡 + actions 挂底栏 + BIG_CLASS + resize） | 【复用】 | composer-edit.tsx:52-110，整段可包一层 `active` 条件复用 |
| ComposeCard 外壳（标题/复制/退出/仅保存/发送/新建会话） | 【复用】 | compose-card.tsx，已是纯展示外壳 |
| 编辑卡与宿主输入框的绑定（attach/detach/backup/restore/订阅 nativePending/发送后 close） | 【需设计】 | 现状按 sessionId 单事务，要改成按 tabId 多事务 + 活动 tab 绑定 |
| 非活动标签维持草稿（独立文本域 vs 切换时交换草稿） | 【需设计】 | 宿主输入框只有一个，要新组件 TabbedDraftSurface 持有 per-tab 文本域 |
| 状态从「单事务」改「每会话多标签」 | 【需设计】 | composer-edit-state.ts 的 entries/bindings/currentEditingPath 全要改键 |
| 仅保存 / 发送 / 新建会话按标签独立 | 【需设计】 | performComposerEdit 现在按 sessionId，要改成按 tabId |
| currentEditingPath 如何随多标签变化 | 【需设计】 | 现在每会话一个 path，要改成每会话一组 path（按 tabId） |
| 兼容与回滚（现有单文件编辑路径平滑过渡、不破坏既有测试） | 【需设计】 | 见「兼容与回滚」 |

---

## 模块边界

新增一个职责单元，专门管「多标签文件编辑」：

- `src/tabbed-edit-surface.tsx`（新增）—— 导出 `TabbedEditSurface` 组件。
  它做三件事：
  1. 订阅 toolsState，找出该会话所有 `kind === 'file-edit'` 的标签；
  2. 活动标签渲染现有的 `ComposerEditSurface`（复用其挂载/卸载机制，绑宿主输入框）；
  3. 非活动标签渲染独立的 `TabbedDraftSurface`（持有 per-tab 文本域，不碰宿主输入框）。

这条通道**不新起服务、不新起路由**：标签状态、标签条、草稿 Map、写回通道全部复用现有模块。

---

## 状态模型

### 现状（单事务）

```
composer-edit-state.ts
├── entries: Map<sessionId, ComposerEdit>          // 每会话一个编辑事务
├── bindings: Map<sessionId, Binding>              // 每会话一个宿主输入框绑定
└── currentEditingPath: Map<sessionId, path>       // 每会话一个当前编辑路径
```

`openComposerEdit(request)` 第 42 行：`if (entries.has(request.sessionId)) return false` —— 这就是「请先完成当前编辑」红字的来源。

### 目标（每会话多标签）

```
composer-edit-state.ts（改造）
├── entries: Map<tabId, ComposerEdit>              // 每标签一个编辑事务
├── bindings: Map<tabId, Binding>                  // 每标签一个宿主输入框绑定（仅活动标签有）
├── tabPaths: Map<sessionId, Map<tabId, path>>     // 每会话一组当前编辑路径（按 tabId）
└── activeTabId: Map<sessionId, tabId | undefined> // 每会话当前活动编辑标签 id
```

**关键变化**：

1. **`openComposerEdit` 改成按 tabId 去重**：不再用 sessionId 判断「是否已有编辑」，而是用 tabId。调用方（workspace-open.ts / selection-edit-card.tsx）负责先 `toolsState.open(sessionId, 'file-edit', title, 'edit://<path>', params)` 拿到 tabId，再 `openComposerEdit({ tabId, ... })`。
2. **`currentEditingPath` 改成按 tabId 存**：每会话可以有多条「当前编辑路径」（每个 file-edit 标签一条），树的 `currentPath` 高亮改为「取活动标签的 path」。
3. **`activeTabId` 记录当前活动编辑标签**：`openComposerEdit` 时写入，`closeComposerEdit` 时清除（如果关的是活动标签）。

### toolsState 的角色

toolsState 继续管「标签的存在、顺序、激活态」；composer-edit-state 管「标签内的编辑事务、草稿、绑定」。两者职责分离：

- **toolsState**：`tab.id` / `tab.kind` / `tab.contentId` / `tab.title` / `tab.draft` 标记 / `tab.controller`（AbortController）。
- **composer-edit-state**：`entry.request` / `entry.text` / `entry.pending` / `entry.nativePending` / `entry.notice` / `binding.shell` / `binding.backup`。

两者通过 `tab.id` 关联：toolsState 开标签时生成 tabId，composer-edit-state 用 tabId 存编辑事务。

---

## 编辑卡与宿主输入框的绑定

### 现状（单事务绑定）

`ComposerEditSurface` 挂载时调 `attachComposerEdit(sessionId, shell)`，卸载时调 `detachComposerEdit(sessionId)`。整个会话期间只有一个编辑事务，所以绑定关系是「会话 ↔ 宿主输入框」。

### 目标（活动标签绑定，非活动标签独立文本域）

**核心约束**：宿主输入框只有一个（contenteditable），编辑草稿直接灌进去。多个文件不能同时「灌进」宿主输入框。

**方案**：活动标签接管宿主输入框，非活动标签用自己独立文本域维持草稿。

#### 活动标签（`ComposerEditSurface` 复用）

- 挂载时调 `attachComposerEdit(tabId, shell)`（注意：参数是 tabId 不是 sessionId）。
- 卸载时调 `detachComposerEdit(tabId)`。
- 绑定关系是「tabId ↔ 宿主输入框」，同一时刻只有一个 tabId 有 binding。

#### 非活动标签（`TabbedDraftSurface` 新增）

- 每个非活动标签渲染一个独立的 `<textarea>`（或 contenteditable div），持有该标签的草稿。
- 不碰宿主输入框，不调 `attachComposerEdit`。
- 草稿存在组件内部 state，或提到 composer-edit-state 的 `entries.get(tabId).text`（推荐后者，统一状态）。

#### 切换活动标签时的交换

用户点击另一个 file-edit 标签时：

1. **旧活动标签**：`ComposerEditSurface` 卸载 → `detachComposerEdit(oldTabId)` 把宿主输入框的草稿还原成 backup（宿主原草稿）→ 旧标签变成非活动标签。
2. **新活动标签**：`ComposerEditSurface` 挂载 → `attachComposerEdit(newTabId, shell)` 把新标签的草稿灌进宿主输入框 → 新标签接管宿主输入框。
3. **中间状态**：在旧标签卸载、新标签挂载之间，宿主输入框短暂回到「原草稿」状态（或空），然后被新标签的草稿覆盖。这个瞬间用户看不见（React 协调在同一帧完成）。

**实现细节**：

- `TabbedEditSurface` 订阅 toolsState，找出该会话所有 `kind === 'file-edit'` 的标签。
- 活动标签（`tab.id === activeTabId`）渲染 `<ComposerEditSurface tabId={tab.id} ... />`。
- 非活动标签渲染 `<TabbedDraftSurface tabId={tab.id} text={entry.text} onChange={...} />`。
- 切换活动标签时，toolsState 的 `active` 变化触发 `TabbedEditSurface` 重渲染：旧活动标签的 `ComposerEditSurface` 卸载（cleanup 调 `detachComposerEdit`），新活动标签的 `ComposerEditSurface` 挂载（effect 调 `attachComposerEdit`）。

---

## toolsState 标签条如何渲染文件编辑标签

### 现状（tools-tabs.ts 的标签条）

`tools-tabs.ts` 的 `syncSessionToolsRow` 函数已经能渲染任意非 chat/files/browser/terminal 的标签：

```typescript
for (const tab of snapshot.tabs) {
  if (tab.kind === 'chat' || tab.kind === 'files' || tab.kind === 'browser' || tab.kind === 'terminal') continue
  // 打开的文件 = 一枚 Chrome 式标签：外壳本身就是框，标题钮与关闭钮都在框内
  const wrap = doc.createElement('span')
  wrap.setAttribute(DOC_ATTR, '')
  wrap.setAttribute(TAB_ATTR, '')
  wrap.setAttribute(TAB_ID_ATTR, tab.id)
  wrap.setAttribute('title', tab.title)
  // ...
  render(wrap)
}
```

**结论**：`kind === 'file-edit'` 的标签已经能渲染，不需要改 tools-tabs.ts。

### 关闭标签时的草稿记忆

`toolsState.close(id, tabId)` 第 115 行：

```typescript
if (tab?.draft === true) this.closedDrafts.set(id, tab)
```

`tab.draft` 标记由 `conversation-tools.tsx:159` 的 `onDraftChange` 写入：

```typescript
onDraftChange={text => {
  docs.set(docKey(id, tab.contentId), { ...doc, text, seq: Date.now() })
  toolsState.markDraft(id, tab.id, true)
}}
```

**结论**：关闭 file-edit 标签时，如果 `tab.draft === true`，草稿会记进 `closedDrafts`；同 contentId 重开时恢复草稿标记（`toolsState.open` 第 103-105 行）。草稿文本由 UI 层按 contentId 找回（`docs.get(docKey(id, tab.contentId))`）。

**注意**：`docs` Map 是 `conversation-tools.tsx` 的闭包变量，file-edit 标签要复用它，得把 `docs` 提出来提到共享模块（或提到 composer-edit-state）。

---

## 右侧栏树、会话区树点文件 → 新开或聚焦一个 file-edit 标签

### 现状（单事务，被挡住）

`workspace-open.ts` 的 `openWorkspaceFileForEdit`：

```typescript
if (!openComposerEdit({ sessionId, title: name, text, path, ... })) {
  toolsNotice.set(sessionId, '请先完成当前编辑')
  return
}
```

`openComposerEdit` 第 42 行：`if (entries.has(request.sessionId)) return false` —— 这就是 bug 的来源。

### 目标（多标签，不被挡住）

`openWorkspaceFileForEdit` 改成：

1. 先 `toolsState.open(sessionId, 'file-edit', name, 'edit://' + encodeURIComponent(path), { path })` 拿到 tabId（如果已开则聚焦，返回现有 tabId）。
2. 再 `openComposerEdit({ tabId, title: name, text, path, ... })`（不再被 sessionId 挡住）。
3. 如果 `openComposerEdit` 返回 false（比如 tabId 已有编辑事务），说明正在读文件或初始化，不打扰用户。

**代码示例**：

```typescript
export function openWorkspaceFileForEdit(face: WorkspaceOpenFace, sessionId: string, path: string): void {
  const controller = new AbortController()
  void readEntireWorkspaceText(sessionId, path,
    offset => face.readers.readPage(sessionId, path, offset, controller.signal),
    controller.signal,
  ).then(text => {
    const name = path.split('/').at(-1) ?? path
    // 先开标签（如果已开则聚焦）
    const tab = toolsState.open(sessionId, 'file-edit', name, 'edit://' + encodeURIComponent(path), { path })
    // 再开编辑事务（按 tabId 去重，不被 sessionId 挡住）
    if (!openComposerEdit({ tabId: tab.id, title: name, text, path, ... })) {
      toolsNotice.set(sessionId, '该标签正在初始化，请稍后')
      return
    }
    toolsNotice.clear(sessionId)
  }).catch(error => {
    toolsNotice.set(sessionId, `读取失败：${String(error)}`)
  })
}
```

**结论**：点文件时不再被「请先完成当前编辑」挡住，而是新开一个标签（或聚焦已有标签）。

---

## 仅保存 / 发送到会话 / 发送到新会话 按标签独立

### 现状（按 sessionId）

`performComposerEdit(id, action)` 第 123-143 行：

```typescript
export async function performComposerEdit(id: string, action: 'current' | 'new' | 'save' | 'reveal'): Promise<void> {
  const entry = entries.get(id)
  if (!entry || entry.pending || entry.nativePending || !bindings.has(id)) return
  // ...
}
```

参数 `id` 是 sessionId，整个函数按 sessionId 查 entry、binding。

### 目标（按 tabId）

`performComposerEdit` 改成按 tabId：

```typescript
export async function performComposerEdit(tabId: string, action: 'current' | 'new' | 'save' | 'reveal'): Promise<void> {
  const entry = entries.get(tabId)
  if (!entry || entry.pending || entry.nativePending || !bindings.has(tabId)) return
  // ...
}
```

**调用方改动**：

- `ComposerEditSurface` 的按钮 onClick 改成 `() => { void performComposerEdit(tabId, 'save') }`（现在是 `sessionId`）。
- `ComposerEditNewSession` 的按钮 onClick 改成 `() => { void performComposerEdit(tabId, 'new') }`（现在是 `sessionId`）。

**结论**：每个标签独立执行仅保存 / 发送 / 新建会话，互不干扰。

---

## currentEditingPath 如何随多标签变化

### 现状（每会话一个 path）

`current-editing-path.ts`：

```typescript
function createStore(): CurrentFilePathStore {
  const paths = new Map<string, string>()
  // ...
  return {
    get(sessionId) { return paths.get(sessionId) },
    set(sessionId, path) {
      if (path === undefined) paths.delete(sessionId)
      else paths.set(sessionId, path)
      notify()
    },
  }
}
```

`openComposerEdit` 第 49 行：`currentEditingPath.set(request.sessionId, request.path)`。

`closeComposerEdit` 第 113 行：`currentEditingPath.set(id, undefined)`。

### 目标（每会话一组 path，按 tabId）

`current-editing-path.ts` 改成：

```typescript
function createStore(): CurrentFilePathStore {
  const paths = new Map<string, Map<string, string>>()  // sessionId → tabId → path
  // ...
  return {
    get(sessionId, tabId) { return paths.get(sessionId)?.get(tabId) },
    set(sessionId, tabId, path) {
      if (!paths.has(sessionId)) paths.set(sessionId, new Map())
      const sessionPaths = paths.get(sessionId)!
      if (path === undefined) sessionPaths.delete(tabId)
      else sessionPaths.set(tabId, path)
      notify()
    },
  }
}
```

**调用方改动**：

- `openComposerEdit`：`currentEditingPath.set(request.sessionId, request.tabId, request.path)`。
- `closeComposerEdit`：`currentEditingPath.set(sessionId, tabId, undefined)`。
- 树的 `currentPath` 高亮：改成「取活动标签的 path」，即 `currentEditingPath.get(sessionId, activeTabId)`。

**结论**：每会话可以有多条「当前编辑路径」（每个 file-edit 标签一条），树的高亮随活动标签变化。

---

## 兼容与回滚

### 现有单文件编辑路径怎么平滑过渡

**现状**：`ComposerEditSurface` 按 sessionId 单事务，`openComposerEdit` 用 sessionId 去重。

**目标**：`ComposerEditSurface` 按 tabId 单事务，`openComposerEdit` 用 tabId 去重。

**兼容策略**：

1. **`ComposerEditSurface` 的 props 改名**：`sessionId` → `tabId`。调用方（`selection-edit-card.tsx` / `conversation-tools.tsx`）负责先开标签、拿 tabId、再传给 `ComposerEditSurface`。
2. **`openComposerEdit` 的参数改名**：`request.sessionId` → `request.tabId`。调用方（`workspace-open.ts` / `selection-edit-card.tsx` / `answer-edit.ts`）负责先开标签、拿 tabId、再传给 `openComposerEdit`。
3. **`performComposerEdit` 的参数改名**：`id` → `tabId`。调用方（`ComposerEditSurface` / `ComposerEditNewSession`）负责传 tabId。

**改动范围**：

- `composer-edit-state.ts`：entries / bindings / currentEditingPath / activeTabId 全改键。
- `composer-edit.tsx`：ComposerEditSurface / ComposerEditNewSession 的 props 改名。
- `workspace-open.ts`：先开标签、拿 tabId、再调 openComposerEdit。
- `selection-edit-card.tsx`：先开标签、拿 tabId、再调 openComposerEdit。
- `answer-edit.ts`：先开标签、拿 tabId、再调 openComposerEdit。
- `conversation-tools.tsx`：ToolArea 的 file-edit 标签渲染分支，改成渲染 TabbedEditSurface。

### 不破坏既有测试

**现状测试**：`tests/composer-edit-state.spec.ts` 全部按 sessionId 测。

**目标测试**：改成按 tabId 测，但测试逻辑不变（只是把 sessionId 换成 tabId）。

**兼容策略**：

1. **保留旧 API 一段时间**：`openComposerEdit(request)` 内部先兼容旧参数（如果 request 有 sessionId 没 tabId，自动生成一个 tabId），再调新 API。等所有调用方改完，再删旧 API。
2. **测试分两批**：先测新 API（按 tabId），再测兼容层（按 sessionId 自动生成 tabId）。

**结论**：兼容期内，旧调用方（按 sessionId）仍能工作；新调用方（按 tabId）直接走新路径。等所有调用方改完，删兼容层。

---

## 替代方案与不用原因

### 非活动标签用「切换时交换草稿」而非「独立文本域」

**方案**：非活动标签不持有独立文本域，而是把草稿存在 composer-edit-state 的 `entries.get(tabId).text`。切换活动标签时，旧标签的草稿从宿主输入框读出来存进 `entries.get(oldTabId).text`，新标签的草稿从 `entries.get(newTabId).text` 灌进宿主输入框。

**不用原因**：这个方案需要「切换活动标签」时手动同步草稿，容易漏掉某个时机（比如用户在非活动标签里改了草稿，但没触发同步）。独立文本域方案更直观：非活动标签的草稿就在它自己的文本域里，切换时不用手动同步。

### 整个编辑卡用独立文本域，不依赖宿主输入框

**方案**：`ComposerEditSurface` 不挂宿主输入框，而是自己起一个 `<textarea>`。这样多标签可以并存，每个标签都有自己的文本域。

**不用原因**：宿主输入框有语义 chips（引用、引号、命令），`attachComposerEdit` 的 `backup` / `restore` 机制就是为了保存这些语义信息。独立文本域拿不到这些语义信息，只能存纯文本，发送时会丢失引用 / 引号 / 命令。所以活动标签还是要绑宿主输入框，只有非活动标签用独立文本域维持草稿。

---

## 待用户 / 评审拍板（产品行为与契约边界）

1. **非活动标签的草稿要不要持久化**：现状 `docs` Map 是内存的，关闭标签后草稿丢失（除非 `tab.draft === true` 记进 `closedDrafts`）。要不要把非活动标签的草稿也持久化（比如存 localStorage）？倾向不持久化（内存够用，持久化增加复杂度），但想确认。
2. **file-edit 标签的 title 要不要带文件名后缀**：现状 title 是文件名（如 `foo.ts`）。要不要改成 `编辑 - foo.ts` 或 `foo.ts (编辑中)`？倾向不改（文件名够清楚），但想确认。
3. **右侧栏树的高亮要不要随活动标签变化**：现状树的高亮是 `currentEditingPath`，每会话一个 path。多标签后，改成「取活动标签的 path」，树的高亮会随用户切换标签而变。这个行为符合预期吗？倾向符合（用户看的是当前活动的文件），但想确认。

这三点定下后即可拆实现分工（前端：状态改造 + 标签条复用 + 绑定交换；前端：右侧栏树点文件 + 树高亮；测试：兼容层 + 新 API）。
