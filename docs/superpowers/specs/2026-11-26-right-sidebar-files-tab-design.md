# 右侧栏 files tab 与会话区编辑打通（设计）

## 这份图回答什么

一句话：把会话区里那棵「工作区文件树」从会话区搬进宿主右侧栏，做成一个正式的
files tab 类型；点文件不再是开会话区里那张文本预览标签，而是在会话区打开现有的
编辑卡（编辑 / 复制 / 仅保存 / 发送到会话 / 发送到新会话 / 打开所在文件夹）。

设计做到「下游前端能照着拆任务、不必重新发明」的程度，并区分三档证据：

- **【契约】** — 宿主官方文档明确支持，照着接即可。
- **【复用】** — chat-power 现状里已有、本方案直接调用或薄包装。
- **【需设计】** — 现有代码没有、要新增的接线；下面写到函数与生命周期级别。

核对时间：2026-11-26，对照 `dsh-v0.2.2-rc.1` 文档与当前源码。

---

## 三档证据速览

| 设计点 | 档位 | 依据 |
| --- | --- | --- |
| 注册一个 `files` tab 类型（`ctx.sidebarRightTabs.register`）+ keyed 正文 slot | 【契约】 | sidebar-right.md「Tab 类型注册」「Slot 与 owner props」 |
| 用 `extension` 优先级接管内置 `files` kind（不另起 kind） | 【契约】 | sidebar-right.md 第 51 行：extension 接管 builtin；注销后 builtin 恢复 |
| 树用宿主 `file` 资源（`workspaceFiles.list`/`changes`）懒加载、点行 `tab.actions.openResource` | 【契约】 | sidebar-right.md 内置类型 `files` 一节 |
| 复用会话区 `LazyFileTree`（`file-tree-lazy.tsx`）画树 | 【复用】 | 现有组件，props 已含 sessionId/remote/currentPath/rootPath/onOpenFile/onContextMenu |
| 点文件 → 会话区编辑卡（ComposeCard 外壳 + LocalFileComposerCard 逻辑 + 仅保存写回） | 【复用】 | compose-card.tsx / local-file.tsx / composer-edit-state.ts / workspace-write.ts 现状齐备 |
| 读整篇文本走 `readEntireWorkspaceText`（5MB/20000 行上限） | 【复用】 | conversation-tools.tsx `openWorkspaceEditor` 已有 |
| 右侧 tab 打开文件的落点路由（不走 `openResource(replaceTab:true)`） | 【需设计】 | 现在 `openResource` 只会开会话区文本预览标签，需新增一条「开编辑卡」的通道 |
| 旧会话区 `files` 工具标签（`LazyFileTree` 在工具区的那份）的处置 | 【需设计】 | 现状它承担「会话区树」，本方案要把它从会话区撤掉、入口并入右侧栏 |
| 右侧树与会话区「当前编辑文件」的同步 | 【需设计】 | 两侧各自持有状态，需要单一真相源或回同步 |
| 接线（右侧 tab 注册走浏览器半边、复用 `registerConversationTools` 的 ctx） | 【需设计】 | 右侧栏正文是会话作用域 slot，须从 `index.ts` 的浏览器半边注册 |

---

## 模块边界

新增一个职责单元，专门管「右侧栏 files tab」：

- `src/sidebar-files-tab.tsx`（新增）—— 导出 `registerSidebarFilesTab(ctx)`。
  它做三件事：
  1. `ctx.sidebarRightTabs.register({ id, kind: 'files', priority: 'extension', patterns, title, keepMounted })`；
  2. `ctx.slots.inject('sidebar.right.pane.tab', …)` 注册正文组件 `SidebarFilesBody`；
  3. 把「点文件 → 开编辑卡」这条落点通道，接到现有 `registerConversationTools` 已经创建的
     那套读写器（`readers`、发送、`openComposerEdit`）上，而不是自己再造一套。

这条通道**不新起服务、不新起路由**：右侧栏正文是会话作用域 slot，它本身就在
`index.ts` 那个浏览器半边里跑，能直接拿到 `registerConversationTools` 用的同一个
`ctx`。所以 `registerSidebarFilesTab` 与 `registerConversationTools` 共享同一份
`MarkdownTurnReaders` 与同一份「开编辑卡」函数——这是「两份树不并存、行为一致」的关键：
两个入口最终调的是同一个 `openWorkspaceEditor(sessionId, path)`。

宿主能力（`@deepseek-ai/dsh-client-ui-sidebar-files`）由 `tools-adapter.tsx` 装配给
私有座位，**不进** `features` 数组（features 里只跑 browser / terminal / documentPreview）。
本方案让宿主 `files` 能力照旧给私有座位用，右侧栏另立一份 extension 注册，两者互不影响
宿主右侧栏的其余部分。

---

## 右侧 tab 注册接线

### 注册定义

```
ctx.sidebarRightTabs.register({
  id: '@goodjin2/dsh-chat-power-files',
  kind: 'files',                 // 接管内置 files kind（【契约】extension 覆盖 builtin）
  priority: 'extension',
  patterns: ['dsh-resource://file/**'],
  canOpen: address => address.startsWith('dsh-resource://file/session/'),
  title: address => basename(address),
  keepMounted: true,             // 切走/切会话保留展开状态
}, disposer)
```

- **kind 用 `files` 而非新造 `chatpower-files`**：内置 `files` 本就是「工作区目录树」，
  接管它，宿主「新增 tab → 打开 files」入口、引导页等既有语义自动指向我们（【契约】）。
  新造 kind 则这些入口仍走内置树，又回到两份树。
- **正文 slot**（【契约】keyed，按定义 id）：

```
ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
  { name: 'sidebar.right.pane.tab', key: '@goodjin2/dsh-chat-power-files' },
  SidebarFilesBody,
))
```

`SidebarFilesBody` 是会话作用域组件，从框架注入的 `useTabInfo()` 拿 `tab`：
`tab.navigation.address` 给出当前 tab 的文件地址（含会话与路径），`tab.actions` 给出
绑定本会话的 `openResource/openTab/close`。

### 正文组件 `SidebarFilesBody` 结构

它复用 `LazyFileTree`，但把 `LazyFileTree` 现有的「点文件回调」换成「开编辑卡」：

```
function SidebarFilesBody({ useTabInfo }) {
  const { tab, sessionId } = useTabInfo()
  const address = tab.navigation.address          // dsh-resource://file/session/<sid>/<path>
  const path = pathFromAddress(address)           // 复用 file-tree-current.ts 的拆法
  const readers = useSharedReaders()              // 与会话区同一份（见下）
  return <LazyFileTree
    sessionId={sessionId}
    remote={() => ctx.get('remote')}
    t={fallbackT}
    currentPath={path}                            // 右侧树也高亮当前文件
    rootPath={sessionRootPath(sessionId)}
    onOpenFile={p => openWorkspaceEditor(sessionId, p)}   // 关键：开编辑卡，不是开预览
    onContextMenu={(target, point) => openFileMenu(target, point)}
  />
}
```

- `openWorkspaceEditor` 直接复用 `conversation-tools.tsx` 里那个：它读整篇（上限内）
  后调 `openComposerEdit`，编辑卡挂在输入框上方，含仅保存（写回工作区）、发送、新建会话、
  打开文件夹——正是需求列的那套动作。
- 右侧树的「当前文件高亮」由编辑卡状态驱动（见「状态与生命周期」）。

### 与 `registerConversationTools` 的共享

现状 `registerConversationTools` 把 `openWorkspaceEditor`、`readers`、`sessionRootPath`、
`openFileMenu` 都收在自己闭包里。为让右侧树与会话区树共用同一份逻辑，本方案的最小改动是：

- 把这些纯函数（不依赖具体 tab 实例的）抽到一个共享模块（如 `src/workspace-open.ts`），
  导出 `openWorkspaceFileForEdit(ctx, sessionId, path)` 等；
- `conversation-tools.tsx` 与 `sidebar-files-tab.tsx` 都 import 同一份，各自再用自己的
  `readers` 工厂（`readers` 本就由 `ctx.get('remote')` 现造，幂等）。

**不共享会怎样**：两份树各开各的编辑卡、各自的草稿真相源，右侧树点文件开出来的卡
和会话区树点文件开出来的卡行为不一致——违背「复用同一编辑卡」的需求。所以共享是硬要求。

---

## 单击打开文件的复用路径（代表性一条）

需求点名「走会话区现有编辑卡，不走右侧栏 `openResource(replaceTab:true)`」。这里把那条
代表性路径写死，供实现对照：

1. 用户在**右侧栏 files tab** 里点一个文件行。
2. `LazyFileTree` 的 `onClick` → `props.onOpenFile(entryPath)`。
3. `onOpenFile` = `openWorkspaceEditor(sessionId, entryPath)`（【复用】conversation-tools.tsx:84）。
4. `openWorkspaceEditor` 用 `readEntireWorkspaceText`（经 `readers.readPage`，受 5MB/20000 行
   上限约束）读整篇 → 调 `openComposerEdit({ sessionId, title, text, send, save, reveal })`
   （【复用】 composer-edit-state.ts）。
5. `openComposerEdit` 记编辑前工具区落点、派发 `chat-power:selection-edit-open`；
   `registerConversationTools` 监听到这个事件，把工具区切回「对话」格（编辑卡要挂在输入框上方，
   输入框在对话格里才可见）（【复用】 conversation-tools.tsx:477）。
6. 输入框上方的宿主 composer 把草稿绑上（`attachComposerEdit`），编辑卡以 `ComposeCard` 外壳
   渲染（【复用】 compose-card.tsx / local-file.tsx 的 `LocalFileComposerCard variant="tab"`）。
7. 「仅保存」→ `performComposerEdit(id,'save')` → `entry.request.save(fileText)` →
   `saveWorkspaceText` → `/chat-power/workspace-file` 路由 → 写回工作区文件
   （【复用】 workspace-save.ts / workspace-write.ts，5MB、connection.admit、路径限根内）。

**观察结果**：编辑卡出现在会话区输入框上方，标题是文件名，底部有仅保存/新建会话并发送/
发送钮。「打开文件所在文件夹」走 `readers.revealFile`。

**失败与清理**：读文件失败 → `toolsNotice.set(sessionId, '读取失败：…')`，不打开卡；
编辑事务未结束时再次点同一文件 → `openComposerEdit` 返回 false（每会话一次编辑事务），
已有「请先完成当前编辑」提示。关闭编辑（退出/发送成功）→ `closeComposerEdit(id, reason)`
按 `editingView` 还原工具区落点（【复用】 editing-view.ts）。

这条路径全程不碰 `ctx.sidebarRight.openResource`，也不 `replaceTab`——右侧栏那个 tab 始终
是「树」，不会被替换成预览。

---

## 旧会话区 `files` 标签处置

会话区现状（conversation-tools.tsx）：

- `toolsState` 有 `'files'` kind；`ToolArea` 在 `tab.kind === 'files'` 时渲染 `LazyFileTree`，
  `onOpenFile => openWorkspaceEditor`（conversation-tools.tsx:194-205）。
- 工具标签条 `tools-tabs.ts` 给 `files/browser/terminal` 各画一枚入口（tools-tabs.ts:289-309）。
- `attachToolsRow` 的 labels/icons 里有 `files`。

需求要求「两份树不并存」。三种形态，按推荐排序：

### 方案 A（推荐）：右侧栏接管 files kind，会话区移除 files 工具标签

- 注册 extension `files`（见上）。宿主右侧栏的「文件」入口现在指向我们的树。
- 会话区 `tools-tabs.ts` 的 `ToolRowKind` 去掉 `'files'`，标签条只留 browser/terminal；
  `ToolArea` 不再处理 `tab.kind === 'files'` 分支；`TOOL_ENTRY_ICONS.files` 保留给右侧栏
  chip 标题用（或移到 sidebar-files-tab）。
- 入口从「会话区工具条的文件按钮」迁到「右侧栏」：用户开右侧栏 files tab 即看树。
  - **代价**：右侧栏若被用户折叠 / 在窄屏不可用，会话区就没有文件树入口了。需用引导页或
    会话区另留一个轻量「打开右侧文件树」入口补位（见方案 A+）。
- **A+ 补位**：会话区 `document-actions.tsx`（文档预览那排的编辑/打开按钮）已有
  「在会话区打开文件」的能力；可在工具条或会话头补一枚「打开右侧文件树」按钮，调
  `ctx.sidebarRight.openTab('files')`，把用户导回右侧栏。这样两份树仍然只有右侧一份，
  会话区只留一个跳转入口。

**为什么推荐 A**：右侧栏是文件树的天然归宿（宿主就这么设计的，内置 files 类型 + 引导页
+ 懒加载 + 按展开监听都已就绪）；会话区那棵树本是为「不改宿主右侧栏」的历史约束而生
（见 AGENTS.md：2026-11-04 删 dsh-rightbar-overlay 后文件能力归 chat-power）。现在需求
明确要进右侧栏，会话区那份树的使命就到头了，留着只会有「点会话区文件按钮开一棵树、
点右侧栏又开一棵」的并存。

### 方案 B：会话区树保留为「窄屏 / 折叠态回退」，右侧栏为主

- 不注册 extension，而是右侧栏注册一个**新 kind**（如 `chatpower-files`），会话区树照旧。
- 两棵树并存，但用「右侧栏展开状态」联动：右侧栏展开时隐藏会话区文件入口，折叠时显示。
- **不推荐**：两份树两套状态（展开、当前文件高亮、勾选）要同步，正是需求要避免的并存；
  且宿主 `files` 内置类型仍在，右侧栏「新增 tab → 文件」会开内置树，又冲突。

### 处置结论

走 **方案 A（含 A+ 补位入口）**。移除要按 AGENTS.md「删之前查还有谁在用」逐处核对：

- `tools-tabs.ts` `ToolRowKind` 与入口循环、`labels.kinds.files`、`icons.files`；
- `conversation-tools.tsx` `TOOL_ENTRY_ICONS.files`、`openKind` 的 `'files'` 分支、
  `ToolArea` 的 `tab.kind === 'files'` 渲染分支、`augmentHandlers` 里给会话区树用的行控件；
- `file-tree-augment.tsx` 的 `attachFilesTreeAugment`：它只对带 `data-chat-tools-session`
  标记的容器补行控件（多选框 + 悬浮编辑）。会话区树移除后，这个补挂自然不会再命中
  会话区树（标记随 ToolArea 消失）；**但它当前就是为会话区树写的**，右侧栏树是否也要
  多选框/悬浮编辑，见下。

---

## 行控件（多选框 / 悬浮编辑 / 右键菜单）在右侧栏怎么来

需求说右侧树「复用现有文件树组件（含多选框、悬浮编辑按钮、右键菜单）」。这三样现状的
来源不同，右侧栏要分别处理：

| 控件 | 现状来源 | 右侧栏处置 |
| --- | --- | --- |
| 懒加载目录树 | `LazyFileTree`（React 组件） | **直接复用**，`SidebarFilesBody` 渲染它 |
| 多选框（勾选→输入框引用） | `file-tree-augment.tsx` 的 DOM 覆盖层，只对 `[data-chat-tools-session]` 容器补挂 | 右侧栏树不在该容器内，覆盖层不命中。**需设计**：要么把多选框做进 `LazyFileTree` 组件本身（勾选态走共享 `checkedFiles` store，现有 `compose`/引用逻辑可复用），要么右侧栏树另挂一份 augment。**推荐做进组件**——这样两份入口（若并存回退）也一致，且不再依赖 DOM 标记定位 |
| 悬浮编辑按钮 | 同上，DOM 覆盖层 | 同上，做进组件；点击 = `openWorkspaceEditor` |
| 右键菜单（复制路径 / 在本机显示） | `file-tree-menu.ts` + `openFileMenu`（`contextMenus` 服务） | **直接复用**：`LazyFileTree` 已暴露 `onContextMenu`，右侧栏树传同一个 `openFileMenu` 即可，菜单是宿主渲染的 |

**需设计的点**：把多选框 + 悬浮编辑从「DOM 覆盖层」模式收进 `LazyFileTree` 组件内部，
勾选态读写共享 `checkedFiles` store。这是本方案唯一一处对现有复用组件的实质改动。
若评审认为「先不动组件、右侧栏暂不要多选框」也可接受（右侧栏树先只做「点行打开 +
右键菜单」），则降级为方案 A 最小版，多选框留作后续项——**这一点交用户/评审拍板**（见
末尾待决项）。

---

## 状态与生命周期

### 右侧栏 tab 的生命周期（【契约】）

- 注册：`ctx.sidebarRightTabs.register` 放在 `ctx.effect` 里，与插件同寿；同一 id 二次
  注册抛错（所以模块单例，别重复注册）。
- 正文 slot：`ctx.slots.inject('sidebar.right.pane.tab', …)`，会话作用域，宿主按 tab 的
  kind 生效定义 id 分发正文；`useTabInfo()` 给出 `tab`（含 `visible/navigation/signal/actions`）。
- 打开：宿主「新增 tab / 引导页 / `openTab('files')`」→ 认领（extension 接管）→ 落 tab →
  展开这一列。点文件**不**经 `openResource`（那会落预览），所以右侧 tab 永远是树。
- 卸载：`signal` 在记录消失或插件卸载时中止；`keepMounted: true` 让正文跨隐藏/切会话保留
  （展开状态不丢）。`LazyFileTree` 的 `useEffect` 清理（abort 监听）随正文卸载触发。

### 右侧树 ↔ 会话区「当前编辑文件」的同步（【需设计】）

现状「当前文件路径」的真相源：`currentFilePath(tabs, activeId)`（file-tree-current.ts），
从会话区工具标签的 contentId（`edit://…` / 资源地址）推导，喂给会话区树的 `currentPath`
高亮。右侧栏树不在 `toolsState` 里，拿不到这个推导。

设计：把「当前编辑文件路径」提升为一份**不依赖具体 UI 的共享状态**——编辑卡开关本就由
`composer-edit-state.ts` 的 `entries`（按 sessionId）持有。新增一个按 sessionId 的
「当前文件路径」observable：

- `openWorkspaceEditor` 打开成功时写入当前路径；`closeComposerEdit` 时清除；
- 会话区树与右侧栏树的 `currentPath` 都订阅它（取代直接互推）；
- 这样两侧高亮天然一致，且切会话时各自只认自己会话的路径（composer-edit-state 本就按
  sessionId 隔离）。

**为什么不用 tab contentId 推导覆盖右侧栏**：右侧栏 tab 是「树」不是「文件」，它的
contentId 是树的地址（甚至可能是 `sidebar://files` 引导页地址），推不出「正在编辑哪个
文件」。当前编辑文件的真相在编辑事务里，不在 tab 里，所以要提到编辑事务那一层。

### 勾选引用状态（若多选框进组件）

`checkedFiles`（checked-files.ts）已是按 sessionId 的 store，多选框做进 `LazyFileTree`
后直接复用它，无需新状态。

### 兼容与回滚

- **宿主右侧栏其余不受影响**：extension 只接管 `files` kind；`guide/text/browser` 等内置
  类型照旧。注销 extension 后内置 `files` 恢复（【契约】）——所以回滚 = 去掉这段注册。
- **宿主源码不改**：全部在 dsh-chat-power 内（AGENTS.md 约束满足）。
- **接线产物**：`sidebar-files-tab.tsx` 随 `index.ts` 一起进浏览器半边；`tsdown.config.ts`
  的 externals 已含 `@deepseek-ai/dsh-client-ui-sidebar-files`（树组件来自它），无需新增
  external。改完 `npm run build` 重建 `lib/client.js` 并提交（本包交付含产物）。
- **加载激活预检**：右侧 tab 注册走 `ctx.slots.inject` / `ctx.sidebarRightTabs`，与会话区
  工具同一条浏览器半边、同一套 inject 列表（`index.ts` 已声明 `sidebarRight`、`slots`、
  `remote` 等）。新增注册不读新服务，不引入「未声明服务」风险；但仍要跑
  `check-client-activation.mjs` 确认 apply 整体不被新代码拖挂（apply 里 `registerConversationTools`
  与 `registerSidebarFilesTab` 各自 try/catch，单个失败不拖垮整条 entry，沿用现有模式）。
- **桌面版验证**：右侧栏改动需重开桌面版才加载（按 AGENTS.md「桌面版进程」提示用户操作）。

---

## 测试点

1. **注册接线**（单元 / 装载测）：
   - `ctx.sidebarRightTabs.register` 被以 `kind:'files', priority:'extension'` 调用一次，
     `dispose` 解注；正文 slot 以 `@goodjin2/dsh-chat-power-files` 为 key 注册。
   - `cordis.patch.yml` / `package.json` dsh 段不变（右侧栏注册在浏览器半边，不需新宿主行）。
2. **点文件开编辑卡**（DOM 测，仿 vitest.dom）：
   - 右侧栏树点文件行 → `openWorkspaceEditor` 被调 → `openComposerEdit` 被调，落点会话区输入框上方；
   - **不**调用 `ctx.sidebarRight.openResource` / `replaceTab`（断言右侧 tab 仍是树）。
3. **旧标签移除**（单元）：`ToolRowKind` 不含 `'files'`；工具条不再渲染 files 入口；
   `ToolArea` 无 `tab.kind==='files'` 分支时其余 kind 正常。
4. **当前文件同步**：右侧树开编辑卡 → 右侧树与会话区树（若回退仍在）该行高亮；
   关闭编辑 → 两侧高亮都清。
5. **仅保存写回**（沿用现有 workspace-write 测）：编辑 → 仅保存 → 工作区文件更新；
   路径越界 / 超 5MB / 会话不存在分别 400/413/404。
6. **右键菜单复用**：右侧树右键文件行 → `contextMenus.open` 带 `WorkspaceFileTarget`，
   动作与会话区树一致。
7. **激活预检**：`check-client-activation.mjs` PASS（apply 不被新注册拖挂）。
8. **宿主右侧栏不受影响**：`check-host-rows.mjs` 双宿主 exit 0（无新宿主行，应自动绿）。

---

## 替代方案与不用原因

- **右侧栏新造 kind 而非接管 files**：宿主既有「文件」入口（新增 tab、引导页）仍指向
  内置树，无法只让「我们的树」被入口打开；且两套 kind 语义重叠。
- **点文件走 `openResource`（含 replaceTab）**：那是右侧栏的预览落点，会把树 tab 换成
  文档预览——违背「树常驻、点文件去会话区编辑」。需求明确不走这条。
- **右侧树自己重画一套目录树组件**：`LazyFileTree` 已解决大工作区卡顿（懒加载 + 每层分页 +
  按展开监听），重写等于重踩一遍性能坑。
- **多选框继续用 DOM 覆盖层**：右侧栏树不在会话区工具容器内，覆盖层按标记定位会落空；
  且覆盖层依赖宿主 DOM 结构（`button:first-of-type` 等），宿主一变就碎。做进组件更稳。

---

## 待用户 / 评审拍板（产品行为与契约边界）

1. **多选框 / 悬浮编辑是否本批就进右侧栏树**：做进 `LazyFileTree` 组件（改动稍大，两份入口
   一致）还是右侧栏先只上「点行打开 + 右键菜单」，多选框留后续（改动小，先满足主路径）。
   需求文字说「含多选框」，倾向做进组件，但想确认是否接受对复用组件的实质改动。
2. **会话区文件树入口的补位形态**（方案 A+）：右侧栏被折叠 / 窄屏不可用时，会话区留一枚
   「打开右侧文件树」按钮即可，还是另留会话区那棵树做回退（= 方案 B，状态同步成本）？
   倾向只留跳转按钮。
3. **右侧栏 files tab 默认是否随新会话自动展开**：宿主引导页机制（`guide` 入口）可让
   files 成为默认引导页之一，但是否设为新会话默认打开，属产品取舍。

这三点定下后即可拆实现分工（前端：右侧 tab 注册 + 树复用 + 落点通道；前端：旧标签移除
+ 当前文件共享状态；如需，前端：多选框进组件；测试：上述测试点）。
