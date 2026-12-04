/**
 * 会话标签小圆点的**布局**回归（2026-12-04 复核 B1）。
 *
 * 复核发现的问题：圆点作为标签正文的兄弟插在前面时，正文（display:block）旁边
 * 多出一行匿名块——标签按钮从 35px 撑到 51px，圆点跑到文字上方。
 *
 * jsdom 没有排版引擎，量不出这类问题，所以这里用**真实无头 Chrome** 量：
 * 页面照抄宿主的标签样式，量三种摆法——基线（无圆点）、圆点作兄弟（错误做法）、
 * 圆点插进装文字的那一层（正确做法）——并断言：
 * - 正确做法下按钮高度与基线一致（行高不变，选中下划线的位置也不动）；
 * - 正确做法下圆点落在标签文字那一行内（不是文字上方）；
 * - 错误做法确实会撑高按钮（证明这台量测台复现了 B1，不是量不出来）。
 *
 * 机器上没有 Chrome 时整组跳过（不假装量过）。
 */
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 可能的 Chrome 位置：环境变量优先，其次是常见安装路径。 */
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter((value): value is string => typeof value === 'string' && value !== '')

const chromePath = CHROME_CANDIDATES.find(path => existsSync(path))

interface Measurement {
  readonly buttonHeight: number
  readonly labelHeight: number
  readonly labelTop: number
  readonly labelBottom: number
  readonly dotTop: number | null
  readonly dotBottom: number | null
  readonly underlineBottom: string
  readonly underlineHeight: string
}

interface LayoutReport {
  readonly baseline: Measurement
  readonly sibling: Measurement
  readonly inside: Measurement
}

/** 跑一次无头 Chrome，把量测台的结果取回来。 */
function measureLayout(): LayoutReport {
  const fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'tab-dot-layout.html')
  const dom = execFileSync(chromePath!, [
    '--headless',
    '--disable-gpu',
    '--no-sandbox',
    '--virtual-time-budget=2000',
    '--dump-dom',
    `file://${fixture}`,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const match = /<pre id="result">([^<]*)<\/pre>/.exec(dom)
  if (match === null) throw new Error('量测台没有输出结果')
  return JSON.parse(match[1]!) as LayoutReport
}

describe.skipIf(chromePath === undefined)('会话标签小圆点的布局（真实无头 Chrome 量测）', () => {
  const report = chromePath === undefined ? undefined : measureLayout()

  it('圆点插进装文字的那一层：按钮高度与基线一致（行高不变）', () => {
    expect(report).toBeDefined()
    expect(report!.inside.buttonHeight).toBe(report!.baseline.buttonHeight)
    expect(report!.inside.labelHeight).toBe(report!.baseline.labelHeight)
  })

  it('圆点与标签文字同一行（不是跑到文字上方）', () => {
    expect(report).toBeDefined()
    const { dotTop, dotBottom, labelTop, labelBottom } = report!.inside
    expect(dotTop).not.toBeNull()
    expect(dotBottom).not.toBeNull()
    // 圆点整颗都在标签文字那一行的行盒内。
    expect(dotTop!).toBeGreaterThanOrEqual(labelTop - 0.5)
    expect(dotBottom!).toBeLessThanOrEqual(labelBottom + 0.5)
  })

  it('选中下划线的位置不受影响', () => {
    expect(report).toBeDefined()
    expect(report!.inside.underlineBottom).toBe(report!.baseline.underlineBottom)
    expect(report!.inside.underlineHeight).toBe(report!.baseline.underlineHeight)
  })

  it('量测台确实复现了旧问题（圆点作兄弟会把按钮撑高）——不是量不出来', () => {
    expect(report).toBeDefined()
    expect(report!.sibling.buttonHeight).toBeGreaterThan(report!.baseline.buttonHeight)
    // 旧摆法下圆点跑到文字上方（圆点底边在标签顶边之上）。
    expect(report!.sibling.dotBottom!).toBeLessThan(report!.sibling.labelTop)
  })
})
