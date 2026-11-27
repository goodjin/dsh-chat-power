import { describe, expect, it } from 'vitest'
import {
  blockIndexForSelection,
  claimInlineEdit,
  releaseInlineEdit,
  replaceMarkdownBlock,
  resetInlineEditClaims,
  resolvePickedBlock,
  splitMarkdownBlocks,
} from '../src/inline-edit.ts'

describe('文档卡段落切分', () => {
  it('按空行切开，空文档没有段落', () => {
    expect(splitMarkdownBlocks('')).toEqual([])
    expect(splitMarkdownBlocks('\n\n')).toEqual([])
    const blocks = splitMarkdownBlocks('第一段\n\n第二段')
    expect(blocks.map(block => block.text)).toEqual(['第一段', '第二段'])
    expect(blocks[0]).toMatchObject({ index: 0, start: 0, end: 3 })
  })

  it('围栏里的空行不算下一段', () => {
    const source = '前文\n\n```\n第一行\n\n第二行\n```\n\n后文'
    expect(splitMarkdownBlocks(source).map(block => block.text)).toEqual([
      '前文',
      '```\n第一行\n\n第二行\n```',
      '后文',
    ])
  })

  it('替换一段后其余原文还在', () => {
    const source = '第一段\n\n第二段'
    expect(replaceMarkdownBlock(source, 0, '改过')).toBe('改过\n\n第二段')
    expect(replaceMarkdownBlock(source, 1, '末段')).toBe('第一段\n\n末段')
    expect(replaceMarkdownBlock(source, 9, '不会写')).toBe(source)
  })

  it('选区落在一段、跨段、对不上，三种结果分开', () => {
    const source = '第一段甲\n\n第二段乙'
    expect(blockIndexForSelection(source, '甲')).toBe(0)
    expect(blockIndexForSelection(source, '第一段甲\n\n第二段乙')).toBe('multi')
    expect(blockIndexForSelection(source, '没有这段')).toBeNull()
    expect(blockIndexForSelection(source, '   ')).toBeNull()
    expect(resolvePickedBlock(1, 'multi')).toBe(1)
    expect(resolvePickedBlock(null, 0)).toBe(0)
  })

  it('同一会话同时只占一份编辑', () => {
    resetInlineEditClaims()
    expect(claimInlineEdit('s1', 'a.md')).toBe(true)
    expect(claimInlineEdit('s1', 'a.md')).toBe(true)
    expect(claimInlineEdit('s1', 'b.md')).toBe(false)
    expect(claimInlineEdit('s2', 'b.md')).toBe(true)
    releaseInlineEdit('s1', 'a.md')
    expect(claimInlineEdit('s1', 'b.md')).toBe(true)
    resetInlineEditClaims()
  })
})
