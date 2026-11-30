# task-5bff07e6 · 阶段计划

## 阶段

1. **审计**（已完成，见 task.md「审计结论」）
   - 逐项核对：设置段存在/同键生效、头部入口已移除、locales、测试改写、越权提交处置。
2. **implement · audit-and-fixes**（self 节点，我本人执行）
   - 在 `.worktrees/task-5bff07e6` 分支上：
     a. 回退 `0233950`、`0a84941`（恢复会话 ID 条与其测试、注册、包导出一致性）。
     b. 删除三个死 locale 键。
     c. README 注册位置表补 `settings.section` 一行。
     d. `npm run build` 重建 lib 产物。
   - 门禁：typecheck / test / build 全绿 + check-host-rows + check-client-activation。
   - 合并回 main（快进或普通合并），确认 lib 产物与 main 源码一致。
3. **verify · acceptance**（delegate reviewer v2，独立验收）
   - 独立核对：门禁证据、设置段断言、头部不再挂载、会话 ID 条回退完整性与包导出一致性。
4. **收尾**：写 `report.md`，`kernel_task_finish(success)`。

## 风险与处置

- 并发会话仍在改本仓（宿主级会话「chat-power 标签栏合并布局」）：
  已在 `.worktrees/merge-check`（分支 integration/fix-files-view-merge）见未提交改动，
  与本任务文件不重叠（它改 file-tree-augment / markdown-turn-sources / conversation-tools 的文件打开逻辑）。
  → 不踩踏：不碰该 worktree；我只在 `main` 上新增一条收敛提交。
- main 在审计期间前进（0233950 → 7e4217b，另一会话的 turn-fold/frame-resize 改动）。
  → 实施前重新核对 main HEAD，回退提交基于最新 main 之上做，不改写他人提交。
- lib 产物必须与源码同步入库 → 改完源码立即 `npm run build` 并把 lib/client.js、lib/client.js.map 一并提交。
