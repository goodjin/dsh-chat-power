# task-5bff07e6 交付报告 · dsh-chat-power「网页链接打开方式」迁设置段

状态：**success**（图内两节点全部结算：implement `audit-and-fixes` success → 独立验收 `acceptance` success 7/7）
父任务：task-e90922b6 · 节点：chat-power-link-setting · 尝试：att-0b00b51f / att-135d5827
仓库：/Users/good/github/dsh-plugins/dsh-chat-power（独立 git 仓；未 push）
交付提交：**main @ 252aa9c**「fix: restore the session id bar and clean up the link-preference migration」

## 一、原始需求的落地与审计

用户裁定 2026-11-12 12:10 第 5 项：「网页链接打开方式」设置没必要放会话头部下拉里，迁到设置界面；
会话头部动作区的下拉位置腾给 agent-kernel 的会话列表。

### 1.1 审计已在 main 的落地（提交 34c80a9，勿重做）

| 需求项 | 状态 | 证据 |
| --- | --- | --- |
| 新增 settings.section 设置段，单选（右侧预览 / 外部浏览器） | ✅ 已有 | `src/link-settings.tsx`：`LinkSettingsSection` + `registerLinkSettings`；`slots.inject('settings.section', …)`，id `chat-power`、order 80、`label` thunk、`locale: chatPower`。注册形状与 acp-agent（`acp-visibility-panel.tsx`）、workbuddy（`workbuddy-account-section.tsx`）同款 |
| 复用现有 localStorage 读写函数与同一键 | ✅ 已有 | `src/link-settings.tsx:3` 复用 `readDefaultLinkOpenMode`/`writeDefaultLinkOpenMode`（`src/link-open.ts`），键 `threadharbor.markdown.defaultLinkOpen`（值 right/browser） |
| 改完立即生效 | ✅ 已有 | 两个消费者都在**动作发生那一刻现读偏好**，不缓存：会话区外链点击 `src/conversation-tools.tsx:478`、浏览器标签打开 `src/tools-adapter.tsx:43` |
| 移除会话头部 HeaderToolsEntry / 「更多」下拉 | ✅ 已有 | `src/conversation-tools.tsx` 已无 `HeaderToolsEntry`，仓内不再注册 `conversation.session.header.actions`；该槽位现由 agent-kernel `lib/client.js` 注册（会话列表） |
| locales 同步 | ⚠️ 部分 | 新增 `settings.title/linkOpenDefault/linkOpenRight/linkOpenBrowser` 中英齐全；但遗留三个**死键** `markdownTurn.defaultOpenLink/linkOpenRight/linkOpenBrowser`（src 内 0 引用）→ 本轮清掉 |
| ui-unification.spec 两条断言改写 | ✅ 已有 | 「链接偏好迁到设置段，会话头部不再挂更多入口」+「链接偏好只在设置段写入，文件打开菜单不写全局偏好」 |
| 新增设置段渲染测试 | ✅ 已有 | `tests/link-settings.dom.spec.ts`：注册形状、四态键值恢复、单选双向切换且读取即时生效、英文渲染 |

### 1.2 越权改动 0a84941 + 0233950 的处置：**回退**

这两笔提交夹带在本任务之外，删掉了 chat-power 的既有功能「短会话 ID + 复制」（`src/session-id-bar/**`）。
判定为无依据、应回退，三条理由均已核对：

1. **越界**：用户裁定只要求腾出**头部动作区**的下拉位（`conversation.session.header.actions`，给 agent-kernel 会话列表用）；
   会话 ID 条占的是**另一个槽** `conversation.session.header.utilities`，两者不冲突，回退不挡裁定。
2. **删除理由不成立**：提交说明称「会话列表右键可查」。实际：宿主 `sidebar.workspaces.session.menu.item`
   槽位的官方发货组只有 Pin / Rename / Fork / Archive（无复制会话 ID）；agent-kernel 的会话列表也只有标题与
   taskId，无复制动作。删掉之后，用户在 chat-power 里再也拿不到会话 ID。
3. **删除留下破损**：`package.json` 的 `exports["./session-id-bar"]` 指向已删文件
   （从 GitHub 安装或 npm 发布后该子路径坏掉）；README 与 `cordis.patch.yml` 的注释仍描述该功能。

## 二、本轮实际改动（提交 252aa9c，10 个文件）

1. 回退 0a84941 + 0233950：恢复 `src/session-id-bar/index.ts`、`src/session-id-bar/session-id-bar.module.css`、
   `src/index.ts` 里 `registerSessionIdBar` 的 import 与 `apply` 中的注册段、
   `tests/session-id-bar.spec.ts`、`tests/bundle.spec.ts` 的 `PANEL_ID`/`SLOT` 断言、
   `tests/ui-unification.spec.ts` 的「复制按钮 32px 点击区…」断言。
2. 删除三个死 locale 键 `markdownTurn.defaultOpenLink` / `markdownTurn.linkOpenRight` /
   `markdownTurn.linkOpenBrowser`（`ChatPowerLocaleKey` 联合类型、`zh`、`en` 三处同步；实测中英各 118 键、差集为空）。
   仍在用的 `markdownTurn.openMore/openDefault/openTitle/openAppsError`（`src/markdown-turn-open.tsx`）保留。
3. README「注册位置」表补一行：`设置段（网页链接默认打开方式） | settings.section（id chat-power，设置对话框里的一页）`。
4. 重建 `lib/client.js` + `lib/client.js.map` 并入库（仓库纪律：浏览器产物入库）。

## 三、门禁（implement 与独立验收各自亲跑，均绿）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm test`（node 环境） | 35 文件 / 330 测试通过 |
| `npm test`（dom 环境 `*.dom.spec.ts`） | 8 文件 / 49 测试通过 |
| `npm run build` | exit 0；`lib/client.js` 192.55 kB、`lib/client.js.map` 584.74 kB |
| `node scripts/check-host-rows.mjs dsh-chat-power` | exit 0；桌面 0.2.2-rc.1 与 CLI 0.2.1-rc.2 各「✓ 4 行」，「全部通过」 |
| `node scripts/check-client-activation.mjs dsh-chat-power` | `✓ PASS dsh-chat-power — inject 7 项；故障注入下激活面存活`，FAIL 0 |

产物一致性：`grep -c 'settings.section' lib/client.js` = 1；`grep -c 'conversation.session.header.utilities' lib/client.js` = 1；
`package.json` 全部 exports 目标经遍历核对均存在（`./session-id-bar` → `src/session-id-bar/index.ts` OK）。
验收会话重跑 build 后 `git status` 无 lib 差异 → 产物入库且可复现。

## 四、独立验收（节点 acceptance，reviewer v2，task-b4fca521）

7 项全部通过，门禁五项由验收会话亲自执行不采信转述；逐项证据见
`assignments/acceptance/report.md`。要点：设置段注册形状与同键即时生效 ✓；仓内无 chat-power「更多」下拉、
该槽位由 agent-kernel 占用 ✓；locales 中英齐备、死键已清、键集合 parity ✓；测试改写与设置段 DOM 测试 ✓；
会话 ID 条回退完整且发布面不破 ✓；改动范围未越界、`.worktrees/merge-check` 在途 diff 未被踩踏 ✓。

## 五、跨仓观察项（不阻断本节点，已另发父会话裁决）

**acp-agent 的一次性键迁移会删掉 chat-power 正在用的键，用户在设置页选的值会被静默丢弃。**

事实链（均已实测）：
- chat-power 用键 `threadharbor.markdown.defaultLinkOpen`（`dsh-chat-power/src/link-open.ts:10`），写入方 = 新设置段。
- `dsh-acp-agent/src/client/link-open.ts` 另有一份实现：主键 `acp-agent.markdown.defaultLinkOpen`，
  把前者当**旧键**做一次性迁移，动作是 `setItem(新键, 旧值)` **加 `removeItem(旧键)`**。
- 该迁移已随 acp-agent 产物发布（`dsh-acp-agent/lib/client.js` 内可见 `removeItem(nn)`）。
- 桌面 profile 两个插件同装（`~/.dsh/profiles/desktop/package.json` 同时链入两者）。

我独立复现了该交互（照抄两仓实现，localStorage 缺键返回 null 的语义；第一次模拟误用 Map 的 undefined 语义、
迁移分支未触发，已纠正后重测）：用户在 chat-power 设置页选「外部浏览器」→ 写入旧键 → acp-agent 首次读偏好
（用户在 ACP 进程段里点链接）→ 旧值搬到新键且**旧键被删** → chat-power 再读回落默认「右侧预览」。用户的选择被静默丢弃。

边界：
- **不是本仓缺陷**：本仓验收项全通过；该键自 2026-11-02 起就在 chat-power，acp-agent 2026-11-04 改名时
  留了删除旧键的迁移，本次迁移既未改键也未改消费者行为。
- **更早一步的分叉**：acp-agent 改名后两者其实**已不共享**偏好（acp-agent 只读自己的键），
  所以 brief 里「设置页与悬停工具条行为一致」在两插件同装时本来就不成立。
- **是跨仓协调问题**：修复须决定「谁是偏好真源」（acp-agent 改读 chat-power 的键并停止删旧键 /
  acp-agent 去掉自己的迁移逻辑 / 两边统一到一把键）。

处置：按仓库纪律「子目录之间互不依赖」，**未**单方面改 acp-agent，也**未**改 chat-power 的键名
（brief 要求复用现有读写函数与同一键；改键牵动用户存量偏好与 acp-agent 侧行为，属产品决策）。
已发父会话（msg-c731fe99）建议在父图另立跨仓节点裁决；在那之前 chat-power 设置页在其自身消费者范围内功能正常。

## 六、据实声明（未做的事，不算通过项）

- **未 push**：提交留在本地 main（252aa9c），远端推送由人决定。
- **未做实机验收**：未做「GitHub 安装 → web 界面人工确认」，未重启桌面版 DeepSeek Harness
  （按约束不做；桌面版要加载新 `lib/client.js`，需用户自行退出并重开）。DOM 测试与激活预检不能替代实机确认。
- **跨仓键竞争未修**（见第五节），属 acp-agent 侧范围。
- 本仓与其它插件仓的改动只落在 dsh-chat-power；`.worktrees/merge-check` 的在途改动（另一会话的
  大文件拦截等）全程未触碰。

## 七、文档

- 任务与计划：`.agent-kernel/tasks/task-e90922b6/features/task-5bff07e6/{task.md,plan.md}`
- 实施记录：`.../assignments/audit-and-fixes/notes.md`
- 独立验收报告：`.../assignments/acceptance/report.md`
- 仓库内镜像：`dsh-chat-power/.agent-kernel/tasks/task-e90922b6/features/task-5bff07e6/`（未入库）
