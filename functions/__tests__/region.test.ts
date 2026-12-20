import { describe, expect, it } from 'vitest'
import {
  isQuadShape,
  lineCenterInQuad,
  normalizeRegion,
  pointInQuad,
  quadArea,
  renderRegionForPrompt,
  toNormalized,
} from '../_shared/region'
import { ApiError } from '../_shared/errors'

const RECT = { points: [[100, 200], [500, 200], [500, 400], [100, 400]] as QuadPoints }

type QuadPoints = [[number, number], [number, number], [number, number], [number, number]]

describe('normalizeRegion', () => {
  it('undefined / null 视为未框选，返回 null', () => {
    expect(normalizeRegion(undefined)).toBeNull()
    expect(normalizeRegion(null)).toBeNull()
  })

  it('合法矩形四边形原样归一', () => {
    const region = normalizeRegion(RECT)
    expect(region).not.toBeNull()
    expect(region?.points).toEqual(RECT.points)
  })

  it('旋转四边形（非轴对齐）合法', () => {
    const region = normalizeRegion({ points: [[100, 150], [480, 100], [500, 380], [120, 420]] })
    expect(region?.points[2]).toEqual([500, 380])
  })

  it('0-1 小数形式自动放大到 0-1000', () => {
    const region = normalizeRegion({ points: [[0.1, 0.2], [0.5, 0.2], [0.5, 0.4], [0.1, 0.4]] })
    expect(region?.points[0]).toEqual([100, 200])
  })

  it('点数不为 4 抛 BAD_PARAMS', () => {
    expect(() => normalizeRegion({ points: [[0, 0], [100, 100]] })).toThrow(ApiError)
    expect(() => normalizeRegion('not-a-region')).toThrow(ApiError)
    expect(() => normalizeRegion({ points: [[0, 0], [100, 0], [100, 100], [0, 100], [50, 50]] })).toThrow(ApiError)
  })

  it('坐标越界抛 BAD_PARAMS（不静默钳制）', () => {
    expect(() => normalizeRegion({ points: [[-1, 0], [100, 0], [100, 100], [0, 100]] })).toThrow(/越界/)
    expect(() => normalizeRegion({ points: [[0, 0], [1001, 0], [1001, 100], [0, 100]] })).toThrow(/越界/)
  })

  it('退化区域（面积 0 / 过小）抛 BAD_PARAMS', () => {
    expect(() => normalizeRegion({ points: [[100, 100], [100, 100], [100, 100], [100, 100]] })).toThrow(/退化|过小/)
    expect(() => normalizeRegion({ points: [[0, 0], [2, 0], [2, 2], [0, 2]] })).toThrow(/退化|过小/)
  })
})

describe('几何工具', () => {
  it('toNormalized 像素 → 0-1000 并钳制边界', () => {
    expect(toNormalized(60, 480)).toBe(125)
    expect(toNormalized(-5, 480)).toBe(0)
    expect(toNormalized(600, 480)).toBe(1000)
    expect(toNormalized(100, 0)).toBe(0)
  })

  it('quadArea 鞋带公式：矩形与旋转四边形', () => {
    expect(quadArea(RECT.points)).toBe(400 * 200)
    // 平行四边形底 400 高 200 ⇒ 面积 80000
    const skewed = { points: [[0, 0], [400, 0], [440, 200], [40, 200]] as QuadPoints }
    expect(quadArea(skewed.points)).toBe(80000)
  })

  it('pointInQuad 射线法：内点真、外点假、旋转四边形正确', () => {
    expect(pointInQuad(300, 300, RECT.points)).toBe(true)
    expect(pointInQuad(50, 50, RECT.points)).toBe(false)
    expect(pointInQuad(99, 300, RECT.points)).toBe(false)
    // 菱形（旋转 45° 的正方形）：中心内；x=500 竖线 y=150 在顶点下方仍属内部；
    // x=150,y=150 在左上斜边外侧
    const rotated = { points: [[500, 100], [900, 500], [500, 900], [100, 500]] as QuadPoints }
    expect(pointInQuad(500, 500, rotated.points)).toBe(true)
    expect(pointInQuad(500, 150, rotated.points)).toBe(true)
    expect(pointInQuad(150, 150, rotated.points)).toBe(false)
    expect(pointInQuad(500, 50, rotated.points)).toBe(false)
  })

  it('lineCenterInQuad 用 bbox 中心判断', () => {
    expect(lineCenterInQuad([100, 250, 300, 350], RECT.points)).toBe(true)
    expect(lineCenterInQuad([600, 250, 800, 350], RECT.points)).toBe(false)
  })

  it('renderRegionForPrompt 输出外接矩形坐标段', () => {
    expect(renderRegionForPrompt(RECT)).toBe('[100, 200, 500, 400]')
    const rotated = { points: [[120, 100], [500, 150], [480, 400], [100, 380]] as QuadPoints }
    expect(renderRegionForPrompt(rotated)).toBe('[100, 100, 500, 400]')
  })

  it('isQuadShape 结构判断', () => {
    expect(isQuadShape(RECT.points)).toBe(true)
    expect(isQuadShape([[0, 0], [1, 1]])).toBe(false)
    expect(isQuadShape([[0, 0], [1, 1], [2, 2], ['a', 4]])).toBe(false)
    expect(isQuadShape(null)).toBe(false)
  })
})
