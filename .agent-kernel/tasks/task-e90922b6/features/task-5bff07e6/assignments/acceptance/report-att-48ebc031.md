# 独立验收报告 · chat-power-link-setting（task-64c69a19）

验收对象：task-5bff07e6（节点 chat-power-link-setting）交付，在当前 HEAD **d6ba74b** 上亲测。
（feature 自报交付基线为 252aa9c，其后另有 8403ab6/89bab00/d6ba74b 三笔「工具标签并入宿主行」提交，与本验收项正交，未破坏下列任何断言。）
方法：不采信转述，门禁五项全部由本会话亲自执行；代码级断言直接核对 src 与入库产物 lib/client.js。

## 逐项结论

### 1) 仓内门禁证据全绿 —— ✅ 通过（亲跑）
- `npm run typecheck`：exit 0。
- `npm test`（node）：35 文件 / 334 测试全部通过。
- `npm test`（dom，`*.dom.spec.ts`）：9 文件 / 54 测试全部通过。
- `npm run build`：exit 0，`lib/client.js` 193.85 kB / map 587.92 kB。
- 产物一致性：build 后 `git status -s lib src` 为空 → 入库产物可复现，与源一致。

### 2) settings.section 新设置段存在且改默认打开方式立即生效（同 localStorage 键） —— ✅ 通过
- `src/link-settings.tsx`：`LinkSettingsSection` 单选（right/browser），`registerLinkSettings` 经 `slots.inject('settings.section', …)` 注册（id `chat-power`、order 80、locale chatPower）。
- 同一键：`src/link-open.ts:10` `DEFAULT_LINK_OPEN_KEY = 'threadharbor.markdown.defaultLinkOpen'`，设置段复用 `readDefaultLinkOpenMode`/`writeDefaultLinkOpenMode`。
- 立即生效：两消费者均在动作发生时刻现读该键、不缓存——`src/conversation-tools.tsx:478`（外链点击）、`src/tools-adapter.tsx:43`（浏览器标签打开）。
- 产物核对：`lib/client.js` 含 `settings.section` 注册与同键字符串。
- 新 DOM 测试 `tests/link-settings.dom.spec.ts` 覆盖注册形状、四态键值恢复并「立即改变链接消费者读取的偏好」、英文渲染。

### 3) 会话头部不再有 chat-power 下拉（HeaderToolsEntry 移除） —— ✅ 通过
- `grep -r "HeaderToolsEntry\|conversation.session.header.actions" src lib`：0 命中（仅 `tests/ui-unification.spec.ts` 的反向断言出现该槽名）。
- `lib/client.js` 中亦无该注册；`conversation.session.header.utilities` 仅由 session-id-bar（合法保留，属另一槽位）使用。

### 4) ui-unification 断言改写与新增测试 —— ✅ 通过
- 改写一（:179）「链接偏好迁到设置段，会话头部不再挂更多入口」：断言 conversation-tools 不含 header.actions、link-settings 含 `name: 'settings.section'`、index 含 `registerLinkSettings(ctx.slots)`。
- 改写二（:219）「链接偏好只在设置段写入，文件打开菜单不写全局偏好」：write 只在 link-settings、conversation-tools 与 markdown-turn-open 不写。
- 新增：`tests/link-settings.dom.spec.ts`（见第 2 项）。遗留死键 `markdownTurn.defaultOpenLink/linkOpenRight/linkOpenBrowser` 在 src/locales.ts 与 lib/client.js 中均已为 0。

### 5) 浏览器激活预检绿 —— ✅ 通过（亲跑）
- `node scripts/check-client-activation.mjs dsh-chat-power`（dsh-plugins 根目录）：`✓ PASS dsh-chat-power — inject 7 项；故障注入下激活面存活`，FAIL 0，exit 0。

## 汇总

5/5 通过。验收对象为 reviewer#v2 节点 attempt att-48ebc031；本报告只验收该次交付，未代改任何代码。

备注（不阻断）：feature 报告披露的跨仓键竞争（acp-agent 迁移会删本键）属 dsh-acp-agent 侧范围，已由其向父会话另发裁决请求；本仓验收项均通过。
