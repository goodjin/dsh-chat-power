# dsh-chat-power

DSH 会话区增强插件：与跑哪种 agent 无关的会话区功能都归这里。

> **开发与排障请先查官方文档**：本插件的宿主契约（客户端模块、Slots、会话投影、对话组装等）
> 以 DeepSeek Harness 官方文档为准。本地镜像见
> [`../docs/official/README.md`](../docs/official/README.md)（含按场景的导航表），
> 线上版本见 <https://deepseek-harness.github.io/deepseek-harness/>。
> 排查「功能不见了」「界面整块不生效」「事件不触发」前先查对应章节。

## 装上会发生什么

- **卡内统一标题栏**：普通输入时显示「输入」、本地时间、分叉、快捷发送与展开/收起箭头。标题栏图标按钮统一 24px 高。分叉默认截到最后一个已完成轮次，创建后打开，不自动发送草稿；快捷发送列表支持新增、删除，沿用本机 `chat-power.quick-messages` 存储（全会话共享），删除全部后保持空列表。发送期间防重复，失败保留内容并提示。编辑副本/文件时，同一标题容器切换为已有编辑工具，不叠加第二条标题。无绑定会话或权限未允许时不提供对应发送/分叉动作。

- **会话区标签工作台**：工作区文件 / 浏览器 / 终端这三个入口和会话打开的文件标签，
  跟宿主自己的「对话 / 轨迹 / 提示词」标签并排在**同一行**（会话标题栏里那一行），
  不再另起一行标签条。聊天本身是其中的「会话」标签。新会话默认带「工作区文件」标签
  并激活；有历史的旧会话默认激活「会话」标签。**从输入框提交新任务时保持当前标签
  不变**（停在文件预览 / 浏览器 / 终端就仍在那一格，不再自动切回会话）；其余标签
  原样保留、随时可切，手动点会话标签照常切回对话。文件编辑卡发送仍自动切回会话。
  会话在跑（宿主会话投影 running 为真）时，会话标签文字前出现一枚轻微呼吸的小圆点，
  跑完即清除。顶部文件夹按钮改为「打开或激活工作区文件标签」。工具标签激活时只收起
  聊天消息列表，输入框（composer）留在下方。
- **文件树行控件**：工作区文件树的每个文件行前面有多选框——勾选即把 `@路径` 写进
  输入框作为文件引用（取消勾选即移除），勾选状态按会话记忆、发送后清空；行尾有
  悬浮才出现的「编辑」按钮，点击读入整篇文本（5 MB / 20000 行上限）并作为编辑标签
  打开，卡片里可发送到当前会话（空新会话也能直接发）或新建会话发送。
- **统一输入框编辑模式**：选中文字、多选内容、回答副本和工作区文件统一进入宿主输入框。
  编辑时输入框保持底部停靠，按原生展开方式向上撑高至约六成屏幕，保留原生输入框的宽度、边框、内边距及底部信息；
  顶部新增来源标题、复制与退出，文件另有「仅保存」和「打开文件所在文件夹」。
  底部完整保留宿主原控件和发送按钮，仅通过扩展槽位增加「发送到新会话」。
  普通回车换行，发送沿用宿主按钮与快捷键；只有「仅保存」写回磁盘，发送的是副本。空文件可以保存。
  进入前暂存原聊天草稿（含引用与引文），附件与原生发送行为保持一致；退出或发送成功后恢复。
  切换会话暂存编辑内容，返回继续；发送/保存期间防重复操作，失败保留正文。
  同一会话同时只编辑一份内容。工作区读取仍限制 5 MB / 20000 行。
- **链接偏好**：在设置 → 会话增强中选择右侧预览 / 外部浏览器，普通 HTTP(S) 超链接统一遵循此设置；
  修饰键点击、下载链接、应用自身导航保持标准行为。浏览器地址栏右端保留宿主的外部打开按钮。
- **短会话 ID + 复制**：仍位于会话标题栏右侧工具行。
- **回答框**：原生回答行增加边框、圆角、内边距与吸顶的「第 N 轮 · 用时 …」标题栏及编辑、复制图标按钮。复制保留 Markdown 原文。成功完成的原生“已完成，用时…”提示行在标题已显示耗时后隐藏，停止/错误提示保留。耗时取宿主整轮起止时间；未结束显示待结算，缺少数据时显示未知。编辑按会话与节点读取 Markdown 原文，送入输入框编辑副本，已有编辑任务时提示而不覆盖。历史回答固定为会话可视区域一页高，最后一轮再扣除输入框和原生尾部操作栏高度（另留 24px 间距，最小 80px），长正文在框内滚动，按会话与回答节点记忆框内位置；离开时已在页面底部，切回会话后在框高重算完成时恢复底部，主动滚动即取消补恢复；输入框及窗口变化时自动重算。图片与正文仍由宿主渲染。思考和工具调用由宿主工作步骤设置控制，原生复制等操作保留。
- **会话尾部文件卡片**：从一轮的输出里认出文件路径，就地展开阅读、编辑、
  发送回会话、用桌面应用打开；超过四个折叠。
- **输入框大编辑区**：直接改造宿主自带的 composer，始终只有它一个框。新会话
  （宿主居中态）默认就大、占半屏；普通会话里输入框标题栏中的**向上箭头**按钮，点了
  把 composer 撑成半屏、再点收起。大编辑区里**回车只是换行**，必须点「发送」按钮
  才发——宿主 composer 平时是回车即发送，大段内容不够用；于是在大编辑区状态拦掉
  普通回车、合成 Shift+回车让宿主编辑器自己插换行。草稿与发送都走宿主自己那条路，
  天然同步。
- **选区工具栏**：在会话区域选中一段文字，宿主文本交互表面弹出一条工具栏——
  「引用」「发送会话」「编辑」「多选」。**「引用」与官方引用钮
  同位同效**：走宿主 `inputActions.insertQuote`，把选中文字变成输入框里的
  可移除引用卡，发送时序列化成 Markdown 引用块。本包往宿主座位
   `conversation.chat.text-interaction` 注册 `key=quote` 的组件顶替官方引用钮，
  但复用官方交互规则（何时弹、弹在哪、会话是否可写）。「发送会话」直接作为
  新请求发出；「编辑」把选中内容载入输入框编辑模式；「多选」把选中内容加入收藏并保持高亮，同时**会话区域
  顶部浮出独立的浮动条**（宽度为会话区域一半、圆角、条间距 2px）：每条一段预览
  与独立移除按钮，可逐条撤掉；小「编辑 (n)」钮压在最后一条的右下方。收藏与
  浮动条绑定收集时的会话——切换到别的会话时自动隐藏，切回来继续可见。
  **会话历史里的引用卡无需本包做任何事**：官方 `@deepseek-ai/dsh-message-quotes`
  插件（`dsh-web-app` 自带、必然加载）已无条件注册 `quoteRule`（识别 `> 引用块`）
  与 `QuotedUserText`（用 `QuotePreview` 渲染）。本包「引用」钮产出的
  `> text` 与官方引用钮逐字一致，故历史里自动显示成引用卡。本包不注册同名
  `userText` 规则，不会与官方那条撞名（重复 id 会抛「Duplicate text interaction」）。
  「编辑」与清单底部按钮都进入统一输入框编辑模式；单选只含选中文字，多选按原顺序、
  项间空行拼接，退出或发送成功后清掉收藏与高亮。输入框、编辑框、文件阅读区正文（已有自己的工具条）不弹；Escape
  或点击别处收起。
- **Mermaid 图渲染**：把 Markdown 里的 ` ```mermaid ` 代码块画成 SVG，可切「图表 /
  源码」。运行时 3.5 MB 不内联进客户端包，第一次遇到图时才从宿主路由
  `/chat-power/mermaid.js` 懒加载。
- 旧轮次页签、隐藏/限高及其快捷信息标题栏控制器已停用；不再干预聊天行可见性和滚动。

### 思考块的折叠由宿主设置控制（本包不接管）

「思考过程要展示、思考结束后自动折叠」是宿主自带的行为，设置路径：
**设置 → 通用 → 工作步骤** →
- **工作步骤收起时机** 选「回答结束后」；
- **收起后显示的回复** 选「仅最终回答」（这样思考内容随工作步骤一起收起）。

两项都在「工作步骤展示」为简洁 / 标准 / 详细时生效；选「完全展开」则永不折叠。

| 功能 | 注册位置 |
| --- | --- |
| 会话区标签工作台 | `shell.overlay` 管理生命周期，React portal 插入会话正文的正常布局（条带在会话内容之前） |
| 文件树行控件 | 私有座位 `chat-power.tools.sidebar.right.pane.tab` 上重注册 FilesBody（优先级 -10），DOM 覆盖层补挂控件 |
| 短会话 ID + 复制 | `conversation.session.header.utilities`（会话作用域 list） |
| 设置段（网页链接默认打开方式） | `settings.section`（id `chat-power`，设置对话框里的一页） |
| 回答框 | 原生回答行的 CSS 外观装饰，不接管节点渲染 |
| 会话尾部文件卡片 | `conversation.chat.turnTail` |
| Mermaid | DOM 级（扫已渲染的 Markdown）+ 宿主路由 `/chat-power/mermaid.js` |


## 与 dsh-acp-agent 的关系

两个包都不再遮蔽原生 `assistant-step`。此前的跨包 ACP 进程段包装接线已停用；
原生渲染器拥有的子座位不能转给包装组件。扩展点分析与后续改造方案见
[会话区域扩展点与改造方案](docs/conversation-extension-plan.md)。

## 安装与挂载

```sh
npm install @goodjin2/dsh-chat-power
```

在 profile 的 `dsh.profile.bundles` 里加上 `@goodjin2/dsh-chat-power` 即可。本包自带
`cordis.patch.yml`（`dsh.bundle.patch`），里面包含：

- `chat-power-client`：以**裸包名**挂载本包，浏览器半边靠它被扫进
  `window.__DSH_BOOT__`。这一行不是可有可无的：DSH 不按 `package.json` 的
  `dsh.client` 自动装载浏览器包，只看 Loader 的行名是否恰好等于包名
  （`ClientModuleRegistry.resolveMeta` 经 `locatePkgJson` 解析；带子路径的名字
  一律不算客户端行）。少了它，插件装上也什么都不发生，宿主日志里一个字都没有。
- `chat-power-mermaid-asset`：宿主侧 `/chat-power/mermaid.js` 这条 exact 路由，
  供浏览器半边懒加载 mermaid 运行时。

## 迁移说明（0.3.0）

mermaid 渲染、答案卡片、会话尾部文件卡片在 0.3.0 从 `@goodjin2/dsh-acp-agent`
迁到本包（agent 无关的通用会话区功能归本包，ACP 专属留在那边）。对应的旧行
`@goodjin2/dsh-acp-agent/mermaid-asset` 在 acp-agent 0.3.0 已删除；从旧版本升上来
时，把 profile 里这条旧行换成 `@goodjin2/dsh-chat-power/mermaid-asset`（或直接删掉，
由本包的 bundle patch 提供）。

## 开发

```sh
npm run typecheck   # tsc --noEmit
npm test            # vitest（含产物的装载冒烟测试）
npm run build       # tsc -p tsconfig.json && tsdown → lib/client.js
```

`tests/bundle.spec.ts` 会把 `lib/client.js` 按页面的方式执行一遍（模拟
`window.__ModuleLoader__`、用页面给的 `require` 取 react / primitives、调 `apply`）：
产物格式或 id 写错时，这里会先红，而不是等页面在装配审计里判失败。

构建是**可复现**的：同一份源码连建两次产物字节相同（CSS module 哈希按基名算），
所以 `lib/client.js` 入库后，重建不会平白弄脏工作区，也不会触发无意义的页面热替换。

## Requirements

- DSH >= 0.2.0-rc.2
- 会话工具需要宿主自带的文件、浏览器、终端、文档预览客户端模块（已声明 `dsh.client.external`）。
- 以 DSH 0.2.1-rc.3 验证；这些模块的工厂和座位接口变化时需运行浏览器验收。

## License

MIT

## 会话工具实现与迁移

`conversation-tools.tsx` 负责入口、标签条和正文视图；`tools-state.ts` 管理每会话独立的
标签（含「会话」标签）与 AbortSignal；`tools-adapter.tsx` 在私有服务和 `chat-power.tools.*`
座位中装配宿主功能工厂。文件树行控件（多选框 + 悬浮编辑）由 `file-tree-augment.tsx`
在私有座位上重注册宿主 FilesBody 后以 DOM 覆盖层补挂；勾选引用的落地在
`composer-references.ts`（优先宿主输入外壳，退回 execCommand）；发送侦测在
`send-watch.ts`（聊天流新增用户消息 → 落地动作 `composer-send.ts`：清勾选引用 +
广播发送信号，**不切标签**；文件编辑卡的发送仍由自己的 onSent 切回会话标签）。
会话活跃提示（会话标签前一枚呼吸的小圆点）取宿主会话投影的 running 字段，
状态与切换在 `session-activity.ts`，小圆点挂在 `tools-tabs.ts` 的标签行里。
浏览器持久化使用独立作用域，
终端关闭调用资源清理，不与原右侧栏共享导航状态。
为支持 Web profile，bundle patch 启用宿主浏览器模块（Web 使用 iframe，网页可能拒绝嵌入，
这时可以使用外部打开按钮）。

`dsh-rightbar-overlay` 已退役，应从 profile 的 dependencies / bundles 和 node_modules
链接中移除。不得与本方案一起用来改写会话布局。浏览器中的旧 localStorage 开关键不再读取。

验收：新会话默认工作区文件标签、旧会话默认会话标签、输入框提交新任务保持当前标签
不变（手动点会话标签仍切回对话；文件编辑卡发送仍自动切会话）、会话活跃期间会话标签前
有一枚呼吸小圆点且结束后消失、标签间来回切换保留状态、文件行勾选引用进输入框且取消勾选移除、文件行悬浮编辑打开
编辑标签、文本文件编辑保留、工作区预览/复制/编辑、浏览器内外打开、终端启动/关闭；
检查宿主右侧栏未受影响。构建产物随源码提交，桌面 App 重启后加载。


## Version anchor tags

This repo participates in the container's DSH version-correspondence mechanism: every
plugin repo carries tags named `dsh-<dsh版本>` (e.g. `dsh-0.2.2-rc.1`), each an annotated
tag recording the dsh version it was verified against, the check result, and the date.
The tag is the immutable "known-good coordinate" of that dsh version — a snapshot of
`main` taken the moment the whole-plugin row check went green on every installed host.

- **Why tags instead of releases**: the desktop app reads this checkout by path and the
  web install pulls `repo#ref` — a git tag is already the furthest installable form, so
  no npm publish or GitHub Release is needed.
- **Rollback**: `scripts/pin-to-dsh.sh 0.2.2-rc.1` (from the container) checks out the
  tag in every repo at once; `scripts/check-host-rows.mjs --report` shows which repos are
  on the anchor for the running dsh version.
- **Do not move or delete a `dsh-*` tag**; it is a rollback coordinate. A follow-up fix on
  the same dsh version adds a `-p2` (then `-p3`) suffixed tag instead.
- New tags are cut after each dsh upgrade, as step 4 of the upgrade runbook — see the
  container's `AGENTS.md` for the full flow.

## 共享浏览器与 Chrome 书签

会话工具区的「浏览器」现在是一套跨会话共享的工作台。其下一行网页标签支持新建、切换、关闭；切换会话不会重新挂载网页。网页列表、当前页、书签树和书签栏显示开关保存在当前浏览器/桌面应用的本机存储中，重开后恢复。不同浏览器、不同 DSH 地址之间不自动同步。

浏览器内部网页标签栏最右侧的 `⋯` 菜单（仅打开浏览器时显示）提供新建网页、显示/隐藏书签栏、同步书签、管理书签。同步与管理均为内部操作标签。管理页左侧按目录层级展开/折叠，点击目录切换右侧内容；列表行悬停高亮并显示编辑、删除图标，移开后隐藏（键盘聚焦和触屏仍可操作）。书签栏固定为一行，放不下的书签和文件夹收进“更多”菜单，窗口扩宽后自动恢复。地址栏右侧 `☆` 将当前网页加入书签，可选择文件夹。书签支持多级目录、新增、改名、移动和删除；网址用链接色文字、目录用带背景的加粗标签区分，不显示箭头图标；点击网址在当前页面打开，Ctrl/Cmd + 点击在新网页标签打开。

“同步书签”页展示上次成功同步的时间、书签/目录数量、新增与内容更新数量、保留的本地额外项，以及可展开的同步数据清单。“立即同步”从 **DSH 宿主所在电脑** 的 Chrome 单向读取数据，不回写 Chrome。初次自动发现默认配置（优先 Default），也可在同步设置中选择配置或指定 Chrome 数据目录 / Bookmarks 文件。

同步沿用受 DSH 登录准入保护的 `/chat-power/chrome-bookmarks` 只读接口。按来源文件和 Chrome 原生标识匹配，覆盖名称、网址、目录位置与顺序；旧导入数据首次按同目录网址或名称匹配。保留 Chrome 中不存在的本地额外项目，不执行删除镜像。重复同步不重复新增，标识与同步记录保存在本机存储中，重开后继续有效。失败不修改现有书签和上次成功记录。Chrome 根目录壳展开到书签栏，只同步 HTTP/HTTPS 网址，跳过内部地址和脚本书签。

浏览器引擎继续复用宿主原生组件：桌面版使用原生网页视图，web 版使用宿主 iframe，受目标网站嵌入策略限制。新增的宿主读取行需重开桌面应用后加载。验证：`NODE_OPTIONS=--no-experimental-webstorage npm test`（Node 26 环境）；`npm run build`；容器的双宿主声明检查与客户端激活预检。

回答标题栏展示对应会话、对应轮次的 Token 用量，直接读取宿主 `timeline.turns.get(turn).data.get('turn-tail').tokenUsage`，点击展开输入、输出、缓存、思考及模型明细。此入口不受原生「详细」显示设置限制；数据不完整显示「用量不可用」，不估算为零。原生轮尾的点赞／用量等操作栏通过 CSS 隐藏，文件扩展区域保留，宿主节点不搬运。插件卸载后原生操作栏恢复。

输入卡普通模式的默认最小高度由约 144px 提升至 216px（增加约 50%），正文区吸收新增空间；手动展开和编辑模式沿用原有高度。标题栏展开按钮使用统一的 24px 按钮盒与 18px 箭头，避免通用内边距挤压图标。回答用量入口采用原生同款数据库图标、K/M 缩写、悬停背景及两列详情表；支持 Popover 的浏览器使用顶层弹层，点击外部或 Escape 关闭，避免回答滚动框裁切。


回答框仅在宿主 `timeline.turns.get(turn).end` 存在后启用，流式输出和中间步骤保留原生布局；本轮结束后再加标题、固定高度及用量入口。历史缺页或会话读取暂不可用时不提前加框。输入标题栏上下 padding 缩至 1px，卡片顶部留白缩至 2px，保留 24px 图标按钮点击区域。用量读取仍与原生一致；缺少整轮用量时明确提示宿主未提供完整数据，不用字数估算或显示零。

回答、选区和文件编辑统一按会话滚动视口的可用高度展开，扣除输入座位的页脚等额外高度；编辑座位吸顶，标题保留在顶部，正文内部滚动。退出恢复原草稿与展开状态。普通输入卡最小高度 216px，可编辑区域最小高度 108px；新会话默认从 50vh 调为 75vh。重新激活时替换旧的尺寸样式，避免已存在的 style 标签让新尺寸失效。
