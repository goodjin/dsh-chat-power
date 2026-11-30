# task-5bff07e6 · dsh-chat-power「网页链接打开方式」迁设置段（审计 + 补齐 + 结算）

父任务：task-e90922b6（用户裁定 2026-11-12 12:10，第 5 项）
协议：dsh-agent-kernel/0.2；角色：feature 主管（feature#v2）
仓库：/Users/good/github/dsh-plugins/dsh-chat-power（独立 git 仓；不跨插件改码）

## 目标

把「网页链接默认打开方式」从会话头部「更多」下拉迁到设置页 `settings.section`，
设置页改完立即影响链接点击；会话头部不再有 chat-power 的「更多」下拉，
该位置腾给 agent-kernel 的会话列表。

## 现状（已落地部分，main 7e4217b）

- `34c80a9 feat: move default link opening preference into settings`
  - 新增 `src/link-settings.tsx`：`LinkSettingsSection`（单选 right/browser）+
    `registerLinkSettings`（`slots.inject('settings.section', …)`，id `chat-power`，order 80，label thunk，locale `chatPower`）。
  - `src/index.ts` 的 `apply` 里 `registerLinkSettings(ctx.slots)`（try/catch 包住）。
  - 删除 `src/conversation-tools.tsx` 的 `HeaderToolsEntry` 与 `conversation.session.header.actions` 注册。
  - 复用 `src/link-open.ts` 的 `readDefaultLinkOpenMode`/`writeDefaultLinkOpenMode`，
    键 `threadharbor.markdown.defaultLinkOpen`（值 right/browser）。
  - locales 增 `settings.title/linkOpenDefault/linkOpenRight/linkOpenBrowser`，删 `tools.more/tools.linkOpenDefault`。
  - `tests/ui-unification.spec.ts` 两条断言改写；新增 `tests/link-settings.dom.spec.ts`。
- `0a84941 feat: drop the session id bar` + `0233950 test: drop …`：**超出本 brief 的越权改动**（见审计结论）。

## 审计结论（本轮）

1. 设置段：存在且行为正确（`settings.section` 注册形状与 acp-agent/workbuddy 同款；
   消费者 `conversation-tools.tsx` 文档级 click、`tools-adapter.tsx` openTab 都在**点击时**读偏好 → 立即生效）。
2. 头部入口：已移除，`conversation.session.header.actions` 不再被 chat-power 占用；
   agent-kernel 侧 `lib/client.js` 正注册该槽位（会话列表）。
3. locales：新增键齐全；**遗留三个死键** `markdownTurn.defaultOpenLink` /
   `markdownTurn.linkOpenRight` / `markdownTurn.linkOpenBrowser`（src 里 0 引用，菜单早已撤）→ 补齐删除。
4. 测试：ui-unification 两条断言已改写；`tests/link-settings.dom.spec.ts`（4 组渲染/生效断言）已新增。
5. `0a84941`（删会话 ID 条）判定为**越权且无依据 → 回退**：
   - 该功能是 chat-power 既有功能（README「短会话 ID + 复制」+ 独立槽位 + 独立测试文件）。
   - 提交说明给的理由「会话列表右键可查」不成立：宿主 `sidebar.workspaces.session.menu.item`
     官方发货组只有 Pin / Rename / Fork / Archive（无复制会话 ID）；agent-kernel 会话列表只有标题与 taskId，无复制动作。
   - 删除后遗留破损：`package.json` 的 `exports["./session-id-bar"]` 指向已删文件（发布/安装会坏），
     README 仍写着该功能，cordis.patch.yml 注释亦然。
   - 用户裁定只要求腾出**头部动作区下拉位**（agent-kernel 会话列表用），
     而会话 ID 条占的是**另一个槽** `conversation.session.header.utilities`，无冲突，回退不挡裁定。
   - 回退 = 恢复文件 + 注册 + 测试 + README/导出一致性；不引入新功能。

## 交付物

- 仓库改动（一条收敛提交，含 lib 产物入库）：
  1. 回退 `0233950` + `0a84941`：恢复 `src/session-id-bar/**`、`src/index.ts` 注册、
     `tests/session-id-bar.spec.ts`、`tests/bundle.spec.ts` 与 `tests/ui-unification.spec.ts` 断言。
  2. 删除三个死 locale 键（type union + zh + en）。
  3. README 注册位置表补一行 `settings.section`（设置段 id `chat-power`）。
  4. `npm run build` 重建 `lib/client.js`（+ map）并入库。
- 门禁证据：`npm run typecheck`、`npm test`、`npm run build` 全绿；
  `node /Users/good/github/dsh-plugins/scripts/check-host-rows.mjs dsh-chat-power` 绿；
  `node /Users/good/github/dsh-plugins/scripts/check-client-activation.mjs dsh-chat-power` PASS。
- 报告：本目录 `report.md`（含审计结论、门禁证据、跨仓观察项）。

## 范围约束

- 只改 dsh-chat-power 仓；不碰 agent-kernel / acp-agent / threadharbor。
- 不动 `lib/` 之外的构建中间物（`lib/src/`、`lib/tests/` 已被 .gitignore 排除）。
- 不重启桌面版 DeepSeek Harness（需用户自行操作）。
- 主干只收验证过的结果：改动先在 `.worktrees/task-5bff07e6` 分支做，门禁绿后合入 main。

## 文档位置

- 本 feature 主管文档：`.agent-kernel/tasks/task-e90922b6/features/task-5bff07e6/`
  （仓库内镜像：dsh-chat-power/.agent-kernel/tasks/task-e90922b6/features/task-5bff07e6/）
- 执行者文档（implement 节点，self 执行）：同上目录 `assignments/audit-and-fixes/`
- 验收者文档（verify 节点）：同上目录 `assignments/acceptance/`
