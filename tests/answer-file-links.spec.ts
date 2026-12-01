/**
 * 回答块文件链接的纯函数与接线约束。
 *
 * - 会话区文件地址的拼装要照官方语法来（docs/official/reference/subsystems/sidebar-right.md）：
 *   `dsh-resource://file/session/<会话号>/<逐段组件编码的路径>`，反斜杠归一成 `/`、
 *   前导 `./` 去掉、盘符 `:` 保留。
 * - 接线：回答卡把链接清单写进 DOM，拦截层按按钮 title 认领，认领后走**预览通道
 *   `openWorkspaceFileForPreview`**（会话主区域只读预览，2026-12-01 起预览优先）；
 *   显式「编辑」钮才走 openWorkspaceFileForEdit 编辑通道。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

import { sessionFileAddressOf } from '../src/file-address.ts'
import { answerFileLinksAttr, ANSWER_FILE_LINKS_ATTR } from '../src/answer-file-links.ts'

/** 读插件源码（用于钉住实现约束）。 */
function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

describe('会话区文件地址', () => {
  it('相对路径原样进会话作用域', () => {
    expect(sessionFileAddressOf('s1', 'a.md')).toBe('dsh-resource://file/session/s1/a.md')
    expect(sessionFileAddressOf('s1', '.agents/skills/prd-builder/SKILL.md'))
      .toBe('dsh-resource://file/session/s1/.agents/skills/prd-builder/SKILL.md')
  })

  it('前导 ./ 去掉、反斜杠归一', () => {
    expect(sessionFileAddressOf('s1', './a.md')).toBe('dsh-resource://file/session/s1/a.md')
    expect(sessionFileAddressOf('s1', 'a\\b.md')).toBe('dsh-resource://file/session/s1/a/b.md')
  })

  it('路径逐段组件编码（空格、中文）', () => {
    expect(sessionFileAddressOf('s1', 'docs/中文 文件.md'))
      .toBe('dsh-resource://file/session/s1/docs/%E4%B8%AD%E6%96%87%20%E6%96%87%E4%BB%B6.md')
  })

  it('会话号也做组件编码', () => {
    expect(sessionFileAddressOf('s 1', 'a.md')).toBe('dsh-resource://file/session/s%201/a.md')
  })

  it('盘符冒号保留原样', () => {
    expect(sessionFileAddressOf('s1', 'C:\\x\\y.md')).toBe('dsh-resource://file/session/s1/C:/x/y.md')
  })
})

describe('链接清单的 DOM 值', () => {
  it('清单按行拼接（路径不允许换行，行是安全分隔符）', () => {
    expect(answerFileLinksAttr(['a.md', 'dir/b.md'])).toBe('a.md\ndir/b.md')
    expect(ANSWER_FILE_LINKS_ATTR).toBe('data-answer-file-links')
  })
})

describe('接线约束', () => {
  it('拦截层按「按钮 class 带 fileLink 记号 / title 命中清单」认领回答块文件链接', () => {
    const intercept = source('../src/answer-link-intercept.ts')
    expect(intercept).toContain('answerFileLinkPathAt')
    const tools = source('../src/conversation-tools.tsx')
    expect(tools).toContain('installAnswerLinkInterception')
    // 预览优先：认领后走共享预览通道；显式编辑通道仍在（预览「编辑」钮等用）。
    expect(tools).toContain('openWorkspaceFileForPreview')
    expect(tools).toContain('openWorkspaceEditor')
  })

  it('认领范围是回答内容，而不是插件的框（回答行是框的兄弟节点）', () => {
    const intercept = source('../src/answer-link-intercept.ts')
    expect(intercept).toContain('ANSWER_LINK_SCOPE')
    expect(intercept).toContain('assistant-step')
    // 旧写法：只认插件自己的框，宿主回答行根本不在里面 → 这条功能从未生效。
    expect(intercept).not.toContain("closest('[data-chat-power-frame-box]')")
    expect(source('../src/conversation-tools.tsx')).not.toContain("closest('[data-chat-power-frame-box]')")
  })

  it('认领后在会话主区域只读预览打开（预览优先，不再跳右侧栏/不进编辑）', () => {
    const tools = source('../src/conversation-tools.tsx')
    const call = tools.slice(tools.indexOf('installAnswerLinkInterception'))
    expect(call.indexOf('openWorkspaceFileForPreview')).toBeGreaterThan(-1)
    // 拦截回调里不得再直接进编辑通道。
    expect(call.slice(call.indexOf('installAnswerLinkInterception'), call.indexOf('installAnswerLinkInterception') + 200))
      .not.toContain('openWorkspaceEditor')
  })
})
