/**
 * 画布框选的「坐标出口」回归测试。
 * 2026-12-02：缩放改版曾把拖拽后的显示像素坐标直接 emit，父组件按 0-1000 解释，
 * 导致框一点击/拖动就缩到左上角。这里锁死双向映射与所有 emit 出口。
 */
import { describe, expect, it } from 'vitest'
import regionSelectorSource from '../../components/RegionSelector.vue?raw'
import { fromNorm, toNormQuad, type Quad } from '../geometry'

describe('画布坐标出口', () => {
  it('toNormQuad 按宽高各自归一化，非正方形图片不串轴', () => {
    const display: Quad = [
      [250, 120],
      [500, 120],
      [500, 360],
      [250, 360],
    ]
    expect(toNormQuad(display, 1000, 800)).toEqual([
      [250, 150],
      [500, 150],
      [500, 450],
      [250, 450],
    ])
    // 像素 → 归一化 → 像素 往返一致（误差仅来自 toNorm 取整）
    const back = toNormQuad(display, 1000, 800).map(([x, y]) => [fromNorm(x, 1000), fromNorm(y, 800)])
    back.forEach((p, i) => {
      expect(p[0]).toBeCloseTo(display[i][0], 0)
      expect(p[1]).toBeCloseTo(display[i][1], 0)
    })
  })

  it('RegionSelector 所有非空 update:quad emit 都经过归一化', () => {
    const emits = [...regionSelectorSource.matchAll(/emit\('update:quad',\s*([^\n]+)/g)].map((m) => m[1])
    expect(emits.length).toBeGreaterThan(0)
    for (const expr of emits) {
      if (expr.startsWith('null')) continue
      // 画新框走 rectToQuad（内部已 toNorm）；其余交互出口必须 toNormQuad。
      expect(
        expr.includes('toNormQuad(') || expr.includes('rectToQuad('),
        `未归一化的 quad emit: ${expr}`,
      ).toBe(true)
    }
  })
})
