import { describe, expect, it } from 'vitest'
import { buildEditPrompt, buildOcrPrompt } from '../_shared/prompt'

describe('提示词拼装', () => {
  it('改字提示词包含原文与新文以及三条硬约束', () => {
    const prompt = buildEditPrompt({ original: '慵懒下午时光', replacement: '惬意午后时光' })
    expect(prompt).toContain('「慵懒下午时光」改为「惬意午后时光」')
    expect(prompt).toContain('其它所有文字完全不变')
    expect(prompt).toContain('字体风格')
    expect(prompt).not.toContain('4.')
  })

  it('有补充要求时加入第 4 条', () => {
    const prompt = buildEditPrompt({
      original: 'A',
      replacement: 'B',
      instruction: '  颜色保持红色  ',
    })
    expect(prompt).toContain('4. 用户补充要求：颜色保持红色')
  })

  it('带区域时提示词含归一化坐标段与区域硬约束', () => {
    const prompt = buildEditPrompt({
      original: 'HELLO',
      replacement: 'REPLACED',
      region: { points: [[100, 120], [500, 120], [500, 300], [100, 300]] },
    })
    // 坐标段取四边形外接矩形
    expect(prompt).toContain('[100, 120, 500, 300]')
    expect(prompt).toContain('归一化坐标 0-1000')
    expect(prompt).toContain('只修改指定区域内的目标文字')
    expect(prompt).toContain('「HELLO」改为「REPLACED」')
    expect(prompt).not.toContain('其它所有文字完全不变')
    expect(prompt).not.toContain('5.')
  })

  it('带区域且有补充要求时补充要求为第 5 条', () => {
    const prompt = buildEditPrompt({
      original: 'A',
      replacement: 'B',
      instruction: '斜体',
      region: { points: [[0, 0], [100, 0], [100, 100], [0, 100]] },
    })
    expect(prompt).toContain('5. 用户补充要求：斜体')
    expect(prompt).toContain('4. 不要添加、删除或改动')
  })

  it('OCR 提示词要求 JSON 行级坐标且不翻译', () => {
    const prompt = buildOcrPrompt()
    expect(prompt).toContain('"lines"')
    expect(prompt).toContain('0-1000')
    expect(prompt).toContain('不要翻译')
  })
})
