/** 区域几何：归一化坐标契约（0-1000，Qwen-VL 惯例）+ 四边形点集的校验与提示词渲染。 */

import { ApiError, ERR } from './errors'

/** 归一化坐标上限（Qwen-VL 系模型以 0-1000 表达图片坐标）。 */
export const REGION_MAX = 1000

/** 四边形区域：4 个角点，每个角点 [x, y] 均为 0-1000 归一化整数。顺序：左上/右上/右下/左下。 */
export interface QuadRegion {
  points: [[number, number], [number, number], [number, number], [number, number]]
}

/** 把像素坐标（相对图片宽高）归一为 0-1000 整数。 */
export function toNormalized(px: number, dimensionPx: number): number {
  if (!Number.isFinite(px) || !Number.isFinite(dimensionPx) || dimensionPx <= 0) return 0
  const v = Math.round((px / dimensionPx) * REGION_MAX)
  return Math.min(REGION_MAX, Math.max(0, v))
}

/** 结构校验：4 点、各点 2 坐标、全部为有限数值；不做语义校验（面积等）。 */
export function isQuadShape(value: unknown): value is QuadRegion['points'] {
  if (!Array.isArray(value) || value.length !== 4) return false
  return value.every(
    (pt) => Array.isArray(pt) && pt.length === 2 &&
      Number.isFinite(pt[0]) && Number.isFinite(pt[1]),
  )
}

/**
 * 校验并归一请求里的区域：接受 { points: [[x,y]x4] } 包装形态或裸 4x2 数组；
 * 坐标为 0-1000 归一化，同时兼容 0-1 小数形式（自动放大）。
 * 任何越界/畸形都抛 BAD_PARAMS，绝不静默钳制畸形输入（钳制会改动用户框选语义）。
 */
export function normalizeRegion(value: unknown): QuadRegion | null {
  if (value === undefined || value === null) return null
  const raw = typeof value === 'object' && value !== null && 'points' in value
    ? (value as { points?: unknown }).points
    : value
  if (!isQuadShape(raw)) {
    throw new ApiError(ERR.BAD_PARAMS, 400, '区域格式错误：region 须为 4 个 [x,y] 角点')
  }
  const points: QuadRegion['points'] = [
    [0, 0], [0, 0], [0, 0], [0, 0],
  ]
  ;(raw as QuadRegion['points']).forEach((pt, i) => {
    const x = Number(pt[0])
    const y = Number(pt[1])
    // 允许 0-1 小数形式（前端早期约定），≥1 视为 0-1000 归一化
    const nx = x > 0 && x <= 1 && !Number.isInteger(x) ? Math.round(x * REGION_MAX) : Math.round(x)
    const ny = y > 0 && y <= 1 && !Number.isInteger(y) ? Math.round(y * REGION_MAX) : Math.round(y)
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || nx < 0 || ny < 0 || nx > REGION_MAX || ny > REGION_MAX) {
      throw new ApiError(ERR.BAD_PARAMS, 400, `区域坐标越界：须在 0-${REGION_MAX} 内`)
    }
    points[i] = [nx, ny]
  })
  // 退化校验：面积过小视为无效区域（16 归一化单位² ≈ 千分位精度下的最小可点选区域）
  const area = quadArea(points as QuadRegion['points'])
  if (area < 16) {
    throw new ApiError(ERR.BAD_PARAMS, 400, '区域过小或退化（面积须 ≥ 16）')
  }
  return { points }
}

/** 鞋带公式算四边形面积（归一化单位下的平方量纲，仅用于退化判断）。 */
export function quadArea(points: QuadRegion['points']): number {
  let sum = 0
  for (let i = 0; i < 4; i += 1) {
    const a = points[i]
    const b = points[(i + 1) % 4]
    sum += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(sum) / 2
}

/** 判断归一化点是否落在四边形内（射线法，用于 OCR 行与用户框选联动）。 */
export function pointInQuad(px: number, py: number, quad: QuadRegion['points']): boolean {
  let inside = false
  for (let i = 0, j = 3; i < 4; j = i, i += 1) {
    const xi = quad[i][0]
    const yi = quad[i][1]
    const xj = quad[j][0]
    const yj = quad[j][1]
    const intersect = (yi > py) !== (yj > py) &&
      px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** 判断 OCR 行 bbox（归一化 [x1,y1,x2,y2]）中心是否落在四边形内。 */
export function lineCenterInQuad(box: [number, number, number, number], quad: QuadRegion['points']): boolean {
  const cx = (box[0] + box[2]) / 2
  const cy = (box[1] + box[3]) / 2
  return pointInQuad(cx, cy, quad)
}

/** 把区域渲染为提示词坐标段（0-1000 归一化，与 Qwen-VL 坐标系一致）。 */
export function renderRegionForPrompt(region: QuadRegion): string {
  const xs = region.points.map((p) => p[0])
  const ys = region.points.map((p) => p[1])
  const x1 = Math.min(...xs)
  const y1 = Math.min(...ys)
  const x2 = Math.max(...xs)
  const y2 = Math.max(...ys)
  return `[${x1}, ${y1}, ${x2}, ${y2}]`
}
