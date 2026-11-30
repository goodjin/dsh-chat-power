# 独立验收报告 · dsh-chat-power「网页链接打开方式」迁设置段

验收任务：task-b4fca521（父 task-5bff07e6，节点 `acceptance`）
被验收交付：dsh-chat-power main @ **252aa9c** `fix: restore the session id bar and clean up the link-preference migration`（本地，未 push）
验收时间：2026-11-12 15:33–15:45（门禁全部由本验收会话亲自执行，不采信上游转述）
仓库：/Users/good/github/dsh-plugins/dsh-chat-power

## 总判：**通过（7/7 项全部通过）**，附 1 条跨仓观察项（不阻断本节点，见末节）

---

## 1) 门禁证据 —— 通过

全部亲自跑一遍，退出码与摘要如下：

| 门禁 | 命令 | 实测结果 |
| --- | --- | --- |
| 类型检查 | `npm run typecheck` | 退出码 0，无输出（`tsc --noEmit`） |
| 测试 | `npm test` | `Test Files 35 passed (35)` / `Tests 330 passed (330)`；DOM 段 `Test Files 8 passed (8)` / `Tests 49 passed (49)`；退出码 0 |
| 构建 | `npm run build` | `✔ Build complete`；`lib/client.js 192.55 kB`、`lib/client.js.map 584.74 kB` |
| 宿主声明行 | `node /Users/good/github/dsh-plugins/scripts/check-host-rows.mjs dsh-chat-power` | 桌面 `dsh 0.2.2-rc.1` 4 行 ✓、CLI `dsh 0.2.1-rc.2` 4 行 ✓，「全部通过」 |
| 浏览器激活预检 | `node /Users/good/github/dsh-plugins/scripts/check-client-activation.mjs dsh-chat-power` | `✓ PASS dsh-chat-power — inject 7 项；故障注入下激活面存活`；`1 个插件，FAIL 0 个` |

**lib 产物入库 + 可复现**（`git show --stat 252aa9c` 内含 `lib/client.js`（106 行改）与 `lib/client.js.map`）：
验收时重跑 `npm run build` 后 `git status --porcelain` 仅剩未跟踪的 `.agent-kernel/`，**无 lib 差异** → 产物与源码一致且可复现。

注：激活预检输出中的 `registration failed — …` 是故障注入的**预期**日志（各注册段 try/catch 兜底），
判据是末行 PASS。

## 2) 设置段：存在、同键、改完立即生效 —— 通过

- `src/link-settings.tsx:26-33`：`registerLinkSettings` → `slots.inject('settings.section', () => slots.register({ name: 'settings.section', id: 'chat-power', order: 80, label: () => fallbackT('settings.title'), locale: NAMESPACE }, LinkSettingsSection))`。
  注册形状与仓内两个现成样例同款（`dsh-acp-agent/src/client/acp-visibility-panel.tsx:75-88`、`dsh-workbuddy/src/client/workbuddy-account-section.tsx:672-682`）。
- `src/index.ts`：`import { registerLinkSettings } from './link-settings.tsx'`（第 15 行），
  `apply` 内 `registerLinkSettings(ctx.slots)`（第 74 行，try/catch 包住）。
- 单选：`src/link-settings.tsx:18-21`，`(['right','browser'] as const)` 映射为 radio，`name={group}` 同组互斥。
- **同键**：`src/link-settings.tsx:3` 复用 `src/link-open.ts` 的 `readDefaultLinkOpenMode`/`writeDefaultLinkOpenMode`；
  该模块 `DEFAULT_LINK_OPEN_KEY = 'threadharbor.markdown.defaultLinkOpen'`（`src/link-open.ts:10`）——
  设置页与两个消费者写读的是**同一个常量、同一把键**，未新增/改名/分叉。
- **改完立即生效**（消费者在动作发生时读偏好，不缓存旧值）：
  - `src/conversation-tools.tsx:478`：`if (readDefaultLinkOpenMode() === 'browser') { openInBrowser(url.href); return }` —— 在 click 处理器内现读。
  - `src/tools-adapter.tsx:43`：`if (kind === 'browser' && … && readDefaultLinkOpenMode() === 'browser')` —— 在 openTab 动作内现读。
  两处均在**动作发生的那一刻**调用读取函数，没有 useState/useMemo 缓存 → 设置页改完，下一次点击即生效。
- 构建产物同步：`lib/client.js` 内含 `settings.section`（grep 命中 1 处）与
  `conversation.session.header.utilities`（会话 ID 条恢复后的槽位）各 2 处 → 产物与源码相符。

## 3) 会话头部不再挂 chat-power 的「更多」下拉 —— 通过

- `src/conversation-tools.tsx` 内 `conversation.session.header.actions` **0 命中**；
  仓内 `grep -rn "conversation.session.header.actions" src/ tests/` 只剩一条**反向断言**
  （`tests/ui-unification.spec.ts:180`：`expect(read('../src/conversation-tools.tsx')).not.toContain("conversation.session.header.actions")`）。
- 仓内已无 chat-power 的「更多」下拉：`grep -rn "tools.more|'更多'" src/` 0 命中；
  `src/` 下残留的 `IconChevronDownOutlineRegular` 全部属于 Markdown 代码块折叠（`markdown-turn.tsx:186`）、
  本机文件卡（`local-file.tsx:230`）、文件打开菜单（`markdown-turn-open.tsx:215`）、编辑器展开（`expand-editor.tsx:218`），
  与会话头部动作区无关。
- 该槽位确实留给 agent-kernel：`dsh-agent-kernel/lib/client.js:820-822`
  `ctx.slots.inject('conversation.session.header.actions', () => { … name: 'conversation.session.header.actions' … })`。

## 4) locales 同步 —— 通过

- 现役四键中英齐全（`src/locales.ts`，实测取值）：
  - `settings.title`：会话增强 / Chat enhancements
  - `settings.linkOpenDefault`：网页链接默认打开方式 / Default web link opening
  - `settings.linkOpenRight`：右侧预览 / Preview on the right
  - `settings.linkOpenBrowser`：外部浏览器 / External browser
- 三个死键已清理：`markdownTurn.defaultOpenLink` / `markdownTurn.linkOpenRight` / `markdownTurn.linkOpenBrowser`
  在 `zh` 与 `en` 中**均已不存在**（实测 `dead keys still present: []`）。
- **zh/en 键集合一致**：实测 `zh keys: 118 / en keys: 118`，`missing in en: []`，`missing in zh: []`，`parity: true`。
- `tests/locale-registration.spec.ts` 单独跑：**3 tests passed**（含「中英都非空」「键集合等长」两条看守）。

## 5) 测试改写与设置段新测试 —— 通过

- `tests/ui-unification.spec.ts:179-183`（改写后的断言）：
  `it('链接偏好迁到设置段，会话头部不再挂更多入口', …)` —— 三条断言分别钉
  「头部不再注册 header.actions」「link-settings.tsx 含 `name: 'settings.section'`」「index.ts 调 `registerLinkSettings(ctx.slots)`」。
  另有 `it('链接偏好只在设置段写入，文件打开菜单不写全局偏好', …)`（第 219-222 行）钉
  「`conversation-tools.tsx` 不含 `writeDefaultLinkOpenMode`」「`link-settings.tsx` 含它」「`markdown-turn-open.tsx` 不含它」。
- `tests/link-settings.dom.spec.ts` 存在，单独跑：**6 tests passed**。覆盖：
  1) 设置段生命周期注册（`slots.inject('settings.section', …)` + `slots.register({ name:'settings.section', id:'chat-power', locale:'chatPower' }, LinkSettingsSection)`，且只注册 1 次）；
  2) `it.each([null,'invalid','right','browser'])` 四态恢复旧键值 + 单选双向切换 + **读取即时生效**（点完 radio 立刻 `expect(defaultLinkOpenMode()).toBe('browser')`）+ 落盘校验；
  3) 接受宿主翻译函数并渲染英文选项（`makeT(en)` → 出现 “Default web link opening” / “External browser”）。

## 6) 越权提交处置（会话 ID 条）—— 通过

- 文件恢复：`src/session-id-bar/index.ts`（150 行）、`src/session-id-bar/session-id-bar.module.css`（51 行）均在位。
- 注册恢复：`src/index.ts:17` import、`:158-159` apply 内 `registerSessionIdBar(slotHost)`（try/catch 包住）。
- 测试恢复：`tests/session-id-bar.spec.ts`（129 行）存在，**单独跑 11 tests passed**，且已进主套件（35 文件计数含它）。
- **发布面不破**：`package.json` 的 `exports["./session-id-bar"].default = "./src/session-id-bar/index.ts"`，
  实测该路径 `EXISTS`（0a84941 删除后曾指向已删文件）。
- 文档与代码一致：`README.md:29`「短会话 ID + 复制：仍位于会话标题栏右侧工具行。」、
  `README.md:84` 注册位置表 `短会话 ID + 复制 | conversation.session.header.utilities`、
  `cordis.patch.yml:5` 注释「短会话 ID + 复制」—— 三处描述与恢复后的代码重新对上。
- `tests/bundle.spec.ts` 已恢复 `PANEL_ID` 导入、`SLOT` 常量与两条断言；
  `tests/ui-unification.spec.ts` 已恢复「复制按钮 32px 点击区 / 16px 图标…」那条断言。

## 7) 范围 —— 通过

- 交付提交 252aa9c 的文件清单（`git show --name-only`）全部落在 dsh-chat-power 仓：
  `README.md`、`lib/client.js`、`lib/client.js.map`、`src/index.ts`、`src/locales.ts`、
  `src/session-id-bar/index.ts`、`src/session-id-bar/session-id-bar.module.css`、
  `tests/bundle.spec.ts`、`tests/session-id-bar.spec.ts`、`tests/ui-unification.spec.ts`。
  未触及其他插件仓（`dsh-acp-agent`/`dsh-agent-kernel`/`dsh-router` 工作树均干净）。
- `.worktrees/merge-check` 的在途改动**未被踩踏**：其 diff 仍为验收开始时的同一份
  （`lib/client.js`、`lib/client.js.map`、`src/conversation-tools.tsx`、`src/file-tree-augment.tsx`、
  `src/markdown-turn-sources.ts`、`src/markdown-turn.tsx`，6 files / 107 insertions / 38 deletions），
  与本次验收开始时逐字一致，且其分支头仍是 `4917648`。
- 未 push、未重启桌面版，符合约束。

---

## 跨仓观察项（不阻断本节点，提交父会话裁决）

**acp-agent 的一次性键迁移会删掉 chat-power 正在用的键，用户在设置页选的值可能丢失。**

事实链（均已实测）：

1. chat-power 用键 `threadharbor.markdown.defaultLinkOpen`（`dsh-chat-power/src/link-open.ts:10`），
   写入方 = 新增的设置段（`src/link-settings.tsx:11`）。
2. `dsh-acp-agent/src/client/link-open.ts` 另有一份实现：主键 `acp-agent.markdown.defaultLinkOpen`，
   并把 `threadharbor.markdown.defaultLinkOpen` 当作**旧键**做一次性迁移；
   迁移动作是 `setItem(新键, 旧值)` **加 `removeItem(旧键)`**。
3. 该迁移**已随 acp-agent 产物发布**：`dsh-acp-agent/lib/client.js` 内可见
   `tn='acp-agent.markdown.defaultLinkOpen', nn='threadharbor.markdown.defaultLinkOpen'` 与
   `localStorage.setItem(tn,e),localStorage.removeItem(nn)`。
4. 桌面 profile **两个插件都装着**（`~/.dsh/profiles/desktop/package.json` 同时链入
   `@goodjin2/dsh-acp-agent` 与 `@goodjin2/dsh-chat-power`）。
5. 模拟两段代码的真实交互（`/tmp/keysim.mjs`，照抄 acp-agent 的迁移逻辑）：
   用户在 chat-power 设置页选「外部浏览器」→ chat-power 写入旧键 →
   acp-agent 首次读偏好 → 旧值搬到新键且**旧键被删** → chat-power 再读得到默认值「右侧预览」。
   即：设置页的选择被静默丢弃。

判定与边界：

- **不是本节点的缺陷**：chat-power 本仓的验收项（设置段、同键、立即生效、头部移除、locales、测试、范围）全部通过；
  键 `threadharbor.*` 是 34c80a9 之前既有的键（`src/link-open.ts` 最后一次改动是 2026-11-02 的 673d60c），
  本次迁移既未改键也未改消费者行为。
- **是跨仓协调问题**：两仓对「网页链接打开方式」各持一份实现、一把键。
  要让用户在设置页选的值在两个插件里都生效，需要决定「谁是偏好真源」
  （例如 acp-agent 改读 chat-power 的键并停止删除旧键，或两边统一到一把键）。
  按仓库纪律「子目录之间互不依赖」，本次**不应**由本仓单方面改动另一仓，故只报告不动手。
- 建议由父会话另立一个跨仓节点处理；在那之前，chat-power 设置页的功能本身可用
  （同一页面内改完即时对 chat-power 自己的点击消费者生效），只是与 acp-agent 侧存在上述键竞争。

## 未纳入本次验收（据实说明，不算通过项）

- 未做 GitHub 安装 → web 界面的人工实机确认（DOM 测试与激活预检不能替代实机界面确认）。
- 未重启桌面版（按约束不做）。桌面版要加载新 `lib/client.js` 需用户自行退出并重开 DeepSeek Harness。
- 跨仓键竞争（上一节）未修，属另一仓范围。

## 结论

7 项验收条目全部通过，门禁五项亲自跑绿，产物入库且可复现，越权提交已正确回退且发布面完好，
改动范围未越界。**建议本节点结算 success**；跨仓键竞争另立节点。
