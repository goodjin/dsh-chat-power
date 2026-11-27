/**
 * 文档卡就地编辑的纯逻辑：段落切分、写回后的全文、同一会话只编辑一份。
 *
 * 预览、源码、所见即所得读的是同一份正文。这里不另存一份草稿。
 * 段落按空行切开，围栏代码块整块保留，避免把代码块内的空行当成下一段。
 */

export type MarkdownCardMode = 'preview' | 'source' | 'wysiwyg'

export interface MarkdownBlock {
  readonly index: number
  readonly start: number
  readonly end: number
  readonly text: string
}

interface SourceLine {
  readonly text: string
  readonly start: number
  readonly end: number
}

const FENCE_OPEN = /^(```+|~~~+)/

/** 把原文拆成带偏移的行。末尾换行不再多出一行空段。 */
function sourceLines(source: string): readonly SourceLine[] {
  const lines: SourceLine[] = []
  let cursor = 0
  while (cursor <= source.length) {
    const newline = source.indexOf('\n', cursor)
    if (newline === -1) {
      lines.push({ text: source.slice(cursor), start: cursor, end: source.length })
      break
    }
    lines.push({ text: source.slice(cursor, newline), start: cursor, end: newline })
    cursor = newline + 1
    if (cursor === source.length) break
  }
  return lines
}

/**
 * 按空行把 Markdown 切成段落。围栏（``` / ~~~）内的空行不算分段。
 * @param source - 整篇原文。
 * @returns 按出现顺序排列的段落；空文档返回空数组。
 */
export function splitMarkdownBlocks(source: string): readonly MarkdownBlock[] {
  const lines = sourceLines(source)
  const blocks: MarkdownBlock[] = []
  let index = 0
  while (index < lines.length) {
    const current = lines[index]
    if (current === undefined || current.text.trim() === '') {
      index += 1
      continue
    }
    const opened = FENCE_OPEN.exec(current.text.trim())
    const startLine = index
    if (opened !== null) {
      const mark = opened[1]?.[0] ?? '`'
      const close = new RegExp(`^${mark}{3,}\\s*$`)
      index += 1
      while (index < lines.length) {
        const line = lines[index]
        index += 1
        if (line !== undefined && close.test(line.text.trim())) break
      }
    } else {
      index += 1
      while (index < lines.length && (lines[index]?.text.trim() ?? '') !== '') index += 1
    }
    const first = lines[startLine]
    const last = lines[index - 1]
    if (first === undefined || last === undefined) continue
    blocks.push({
      index: blocks.length,
      start: first.start,
      end: last.end,
      text: source.slice(first.start, last.end),
    })
  }
  return blocks
}

/**
 * 用新段落替换原文里的某一段，其余原样保留（含段间空行）。
 * 下标不存在时原样返回，避免写坏全文。
 */
export function replaceMarkdownBlock(source: string, blockIndex: number, next: string): string {
  const block = splitMarkdownBlocks(source)[blockIndex]
  if (block === undefined) return source
  return source.slice(0, block.start) + next + source.slice(block.end)
}

/**
 * 选区文本落在哪一段。
 * 只命中一段返回下标；跨过多段或同时命中多段返回 `'multi'`；对不上返回 null。
 * 两段正文相同时，由调用方改用点中的那一段，这里不再猜成整篇。
 */
export function blockIndexForSelection(source: string, selected: string): number | 'multi' | null {
  const needle = selected.trim()
  if (needle === '') return null
  const blocks = splitMarkdownBlocks(source)
  const inside = blocks.filter(block => block.text.includes(needle))
  if (inside.length === 1) return inside[0]?.index ?? null
  const covered = blocks.filter(block => block.text.trim() !== '' && needle.includes(block.text))
  if (covered.length > 1) return 'multi'
  if (covered.length === 1) return covered[0]?.index ?? null
  if (inside.length > 1) return 'multi'
  return null
}

/** 点在重复段落上时，用点中的下标，不用「多段都含这段字」去改整篇。 */
export function resolvePickedBlock(
  marked: number | 'multi' | null,
  fromText: number | 'multi' | null,
): number | 'multi' | null {
  if (typeof marked === 'number') return marked
  return fromText
}

const editHolders = new Map<string, string>()
const dirtyEdits = new Set<string>()

function dirtyKey(sessionId: string, path: string): string {
  return `${sessionId}\0${path}`
}

/**
 * 占住这一会话的就地编辑。同一会话已有别的文件在编辑时返回 false。
 * 同一文件重复占位返回 true。
 */
export function claimInlineEdit(sessionId: string, path: string): boolean {
  const current = editHolders.get(sessionId)
  if (current !== undefined && current !== path) return false
  editHolders.set(sessionId, path)
  return true
}

/** 放开这一会话里该文件的占位。不是当前占位者时不动。 */
export function releaseInlineEdit(sessionId: string, path: string): void {
  if (editHolders.get(sessionId) === path) editHolders.delete(sessionId)
}

/** 记下这份就地编辑有没有未应用修改。整组收起靠它拦住，不靠卡片还在不在。 */
export function setInlineEditDirty(sessionId: string, path: string, dirty: boolean): void {
  const key = dirtyKey(sessionId, path)
  if (dirty) dirtyEdits.add(key)
  else dirtyEdits.delete(key)
}

/** 这一会话是否还有未应用的就地编辑。 */
export function hasDirtyInlineEdit(sessionId: string): boolean {
  const prefix = `${sessionId}\0`
  for (const key of dirtyEdits) {
    if (key.startsWith(prefix)) return true
  }
  return false
}

/** 测试清场。 */
export function resetInlineEditClaims(): void {
  editHolders.clear()
  dirtyEdits.clear()
}
