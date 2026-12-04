/**
 * 输入框提交新任务后的落地动作。
 *
 * 提交**不切标签**：用户可能正停在文件预览 / 浏览器 / 终端那一格，
 * 提交只是把新任务排进这个会话，落点仍是原来那一格（2026-12-04 起）。
 *
 * 文件编辑卡的发送不在这里——它走自己的 onSent（`workspace-open.ts` 的
 * `onClose('sent')`、`local-file.tsx` 的 `onSent`），那些路径仍然自动切回
 * 会话标签。
 */
import { checkedFiles } from './checked-files.ts'
import { notifySent } from './send-signal.ts'

/**
 * 输入框提交后的落地：清勾选引用 + 广播发送信号。
 *
 * @param sessionId - 会话 id。
 */
export function onComposerSend(sessionId: string): void {
  // 勾选的文件引用发完即清（与原行为一致）。
  checkedFiles.clear(sessionId)
  // 大编辑区发完一轮让位给小框（输入框浮钮那边在等这个信号）。
  notifySent(sessionId)
}
