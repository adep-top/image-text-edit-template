import { describe, expect, it } from 'vitest'
import {
  dragCorner,
  dragQuadCorner,
  fromNorm,
  isRectQuad,
  lineCenterInQuad,
  pointInQuad,
  quadAnglesDeg,
  quadArea,
  quadBBox,
  quadFromCenter,
  rectToQuad,
  rotateQuad,
  rotateHandlePos,
  resizeQuadByHandle,
  toNorm,
  translateQuad,
  type Pt,
  type Quad,
} from '../geometry'

const UNIT_RECT = { x: 100, y: 200, w: 300, h: 150 }
const RECT_QUAD = rectToQuad(UNIT_RECT)

describe('坐标归一', () => {
  it('toNorm 像素 → 0-1000', () => {
    expect(toNorm(60, 480)).toBe(125)
    expect(toNorm(0, 480)).toBe(0)
    expect(toNorm(480, 480)).toBe(1000)
  })

  it('toNorm 越界钳制与除零保护', () => {
    expect(toNorm(-10, 480)).toBe(0)
    expect(toNorm(9999, 480)).toBe(1000)
    expect(toNorm(10, 0)).toBe(0)
  })

  it('fromNorm 往返一致', () => {
    expect(fromNorm(toNorm(123.4, 500), 500)).toBeCloseTo(123.4, 0)
  })
})

describe('四边形基础', () => {
  it('rectToQuad 顺序为左上/右上/右下/左下', () => {
    expect(RECT_QUAD).toEqual([[100, 200], [400, 200], [400, 350], [100, 350]])
  })

  it('quadBBox 取外接矩形', () => {
    const rotated = rectToQuad({ x: 0, y: 0, w: 100, h: 100 }).map((p, i) =>
      i === 2 ? ([140, 100] as [number, number]) : p,
    ) as typeof RECT_QUAD
    const bbox = quadBBox(rotated)
    expect(bbox).toEqual({ x: 0, y: 0, w: 140, h: 100 })
  })

  it('quadArea 鞋带公式', () => {
    expect(quadArea(RECT_QUAD)).toBe(300 * 150)
    expect(quadArea([[0, 0], [0, 0], [0, 0], [0, 0]])).toBe(0)
  })

  it('pointInQuad 轴对齐与旋转四边形', () => {
    expect(pointInQuad([250, 275], RECT_QUAD)).toBe(true)
    expect(pointInQuad([50, 50], RECT_QUAD)).toBe(false)
    // 45° 菱形
    const diamond = quadFromCenter(500, 500, 200, 200, Math.PI / 4)
    expect(pointInQuad([500, 500], diamond)).toBe(true)
    expect(pointInQuad([500, 380], diamond)).toBe(true) // 顶点方向仍在内
    expect(pointInQuad([10, 10], diamond)).toBe(false)
  })

  it('lineCenterInQuad 以 bbox 中心判定', () => {
    expect(lineCenterInQuad([150, 220, 260, 300], RECT_QUAD)).toBe(true)
    expect(lineCenterInQuad([600, 220, 800, 300], RECT_QUAD)).toBe(false)
  })
})

describe('交互变换', () => {
  it('dragCorner 拖角点：对角不动、邻边跟随矩形语义', () => {
    const next = dragCorner(RECT_QUAD, 0, [50, 150])
    expect(next[2]).toEqual(RECT_QUAD[2]) // 对角不变
    expect(next[0]).toEqual([50, 150]) // 被拖点
    expect(next[1]).toEqual([RECT_QUAD[1][0], 150]) // 右上 y 跟随
    expect(next[3]).toEqual([50, RECT_QUAD[3][1]]) // 左下 x 跟随
  })

  it('rotateQuad 绕中心旋转 90° 后 bbox 守恒（正方形）', () => {
    const square = rectToQuad({ x: 400, y: 400, w: 200, h: 200 })
    const rotated = rotateQuad(square, Math.PI / 2)
    const a = quadBBox(square)
    const b = quadBBox(rotated)
    expect(b.w).toBeCloseTo(a.w, 0)
    expect(b.h).toBeCloseTo(a.h, 0)
    expect(b.x).toBeCloseTo(a.x, 0)
  })

  it('刚体旋转：边长全部守恒（不被画布压扁）', () => {
    const sides = (q: ReturnType<typeof rectToQuad>) => [
      Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]),
      Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]),
      Math.hypot(q[3][0] - q[2][0], q[3][1] - q[2][1]),
      Math.hypot(q[0][0] - q[3][0], q[0][1] - q[3][1]),
    ]
    // 靠近画布边缘旋转（越界触发平移钳制路径）
    const cornerRect = rectToQuad({ x: 850, y: 20, w: 140, h: 90 })
    const before = sides(cornerRect)
    const rotated = rotateQuad(cornerRect, Math.PI / 4)
    const after = sides(rotated)
    expect(after.map((v, i) => Math.abs(v - before[i])).every((d) => d < 1e-6)).toBe(true)
    // bbox 被整体挪回画布内
    const rb = quadBBox(rotated)
    expect(rb.x).toBeGreaterThanOrEqual(0)
    expect(rb.y).toBeGreaterThanOrEqual(0)
    expect(rb.x + rb.w).toBeLessThanOrEqual(1000)
    expect(rb.y + rb.h).toBeLessThanOrEqual(1000)
  })

  it('旋转态缩放保持角度不变（局部坐标系缩放）', () => {
    const rotated0 = rotateQuad(RECT_QUAD, Math.PI / 6)
    const bbox0 = quadBBox(rotated0)
    const resized = resizeQuadByHandle(rotated0, 'se', bbox0, [bbox0.x + bbox0.w + 100, bbox0.y + bbox0.h + 50])
    const angleAfter = Math.atan2(resized[1][1] - resized[0][1], resized[1][0] - resized[0][0])
    expect(angleAfter).toBeCloseTo(Math.PI / 6, 4)
    // 面积确实变大（e+s 柄拉大）
    expect(quadArea(resized)).toBeGreaterThan(quadArea(rotated0))
  })

  it('旋转柄刚性附着：随框旋转保持相对位置（垂直顶边、等距）', () => {
    const q = rectToQuad({ x: 200, y: 200, w: 300, h: 150 })
    const mid0 = [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]
    const h0 = rotateHandlePos(q)
    const off0 = [h0[0] - mid0[0], h0[1] - mid0[1]]
    const rotated = rotateQuad(q, Math.PI / 3)
    const h1 = rotateHandlePos(rotated)
    const mid1 = [(rotated[0][0] + rotated[1][0]) / 2, (rotated[0][1] + rotated[1][1]) / 2]
    const off1 = [h1[0] - mid1[0], h1[1] - mid1[1]]
    // 顶边方向向量
    const e = [rotated[1][0] - rotated[0][0], rotated[1][1] - rotated[0][1]]
    // 柄偏移应垂直于顶边（点积 ≈ 0）
    const dot = off1[0] * e[0] + off1[1] * e[1]
    expect(dot).toBeCloseTo(0, 3)
    // 框旋转了 60°，柄相对框的方向也应转约 60°
    const origAngle = Math.atan2(off0[1], off0[0])
    const newAngle = Math.atan2(off1[1], off1[0])
    let diff = Math.abs(newAngle - origAngle)
    diff = Math.min(diff, 2 * Math.PI - diff)
    expect(diff).toBeCloseTo(Math.PI / 3, 1)
  })

  it('旋转保内角：矩形任意角度旋转四内角恒 90°，梯形旋转内角不变', () => {
    const rect = rectToQuad({ x: 100, y: 100, w: 300, h: 200 })
    for (const deg of [0, 15, 45, 90, 120, 153.4]) {
      const r = rotateQuad(rect, (deg * Math.PI) / 180)
      const angles = quadAnglesDeg(r)
      expect(angles.map((a) => Math.abs(a - 90))[0]).toBeLessThan(1e-6)
      expect(angles.every((a) => Math.abs(a - 90) < 1e-6)).toBe(true)
    }
    // 梯形：先拖成梯形再旋转，内角必须与旋转前完全一致
    const trap: Quad = [[100, 150], [400, 80], [420, 300], [80, 290]]
    const before = quadAnglesDeg(trap)
    for (const deg of [15, 45, 90, 150]) {
      const r = rotateQuad(trap, (deg * Math.PI) / 180)
      const after = quadAnglesDeg(r)
      for (let i = 0; i < 4; i += 1) {
        expect(Math.abs(after[i] - before[i])).toBeLessThan(1e-6)
      }
    }
  })

  it('旋转态缩放不破坏内角：矩形旋转后缩放仍是矩形，梯形旋转后缩放内角不变', () => {
    // 矩形旋转 30° 后拖 se 柄放大：内角必须保持 90°（此前会拍平但矩形本就 90°，关键在形状不退化）
    const rotated = rotateQuad(rectToQuad({ x: 200, y: 200, w: 300, h: 150 }), Math.PI / 6)
    const bbox = quadBBox(rotated)
    const resized = resizeQuadByHandle(rotated, 'se', bbox, [bbox.x + bbox.w + 120, bbox.y + bbox.h + 80])
    const angles = quadAnglesDeg(resized)
    expect(angles.every((a) => Math.abs(a - 90) < 1e-6)).toBe(true)
    // 梯形旋转 40° 后拖 se 柄：四内角必须完全不变（中心等比缩放，用户诉求核心）
    const trap: Quad = [[100, 150], [400, 80], [420, 300], [80, 290]]
    const trapRot = rotateQuad(trap, (40 * Math.PI) / 180)
    const before = quadAnglesDeg(trapRot)
    const tb = quadBBox(trapRot)
    const resizedTrap = resizeQuadByHandle(trapRot, 'se', tb, [tb.x + tb.w + 150, tb.y + tb.h + 100])
    const after = quadAnglesDeg(resizedTrap)
    for (let i = 0; i < 4; i += 1) {
      expect(Math.abs(after[i] - before[i])).toBeLessThan(1e-6)
    }
    // 面积确实变大
    expect(quadArea(resizedTrap)).toBeGreaterThan(quadArea(trapRot))
  })

  it('显示空间旋转保角：非等比图片（480x240）上旋转，用户看到的内角恒 90°', () => {
    const dispW = 480
    const dispH = 240
    const bounds = { maxX: dispW, maxY: dispH }
    // 归一化矩形（0-1000）
    const norm: Quad = [[350, 425], [650, 425], [650, 575], [350, 575]]
    // 映射到显示像素
    const disp = norm.map(([x, y]) => [fromNorm(x, dispW), fromNorm(y, dispH)] as Pt) as Quad
    // 显示空间旋转 -104.3°（用户横图场景）
    for (const deg of [0, -30, -104.3, 113.9, 150]) {
      const rotated = rotateQuad(disp, (deg * Math.PI) / 180, bounds)
      // 用户看到的就是显示空间内角——必须恒 90°
      const angles = quadAnglesDeg(rotated)
      expect(angles.every((a) => Math.abs(a - 90) < 1e-6)).toBe(true)
      // 往返一致性：norm'（逆映射，0-1000 整数存储契约）再映射回显示，用户看到的仍是 90°
      // toNorm 取整引入 ≤0.5 归一化单位误差 ⇒ 显示角偏差 <1°，视觉无感知
      const backNorm = rotated.map(([x, y]) => [toNorm(x, dispW), toNorm(y, dispH)] as Pt) as Quad
      const redisp = backNorm.map(([x, y]) => [fromNorm(x, dispW), fromNorm(y, dispH)] as Pt) as Quad
      const redispAngles = quadAnglesDeg(redisp)
      expect(redispAngles.every((a) => Math.abs(a - 90) < 1)).toBe(true)
    }
  })

  it('归一化空间旋转映射到非等比图片会畸变（说明为何必须在显示空间旋转）', () => {
    // 反向确认根因：在归一化空间转 30° 的矩形，映射到 480x240 显示后内角不是 90
    const norm: Quad = [[350, 400], [650, 400], [650, 600], [350, 600]]
    const rotatedNorm = rotateQuad(norm, (30 * Math.PI) / 180)
    const disp = rotatedNorm.map(([x, y]) => [fromNorm(x, 480), fromNorm(y, 240)] as Pt) as Quad
    const angles = quadAnglesDeg(disp)
    // 非等比映射（x 缩放 0.48，y 缩放 0.24）必然把 90° 撑开成非直角
    expect(Math.abs(angles[0] - 90)).toBeGreaterThan(5)
  })

  it('旋转柄朝外修正：旋转超过 90°/270° 时柄仍在框外（不在框内/下方）', () => {
    const q = rectToQuad({ x: 300, y: 300, w: 200, h: 120 })
    for (const deg of [0, 30, 60, 100, 150, 200, 270, 300, 350]) {
      const rotated = rotateQuad(q, (deg * Math.PI) / 180)
      const h = rotateHandlePos(rotated)
      // 正确判据：柄不得落在框四边形内部（射线法），且与顶边垂直
      expect(pointInQuad(h, rotated)).toBe(false)
      const m = [(rotated[0][0] + rotated[1][0]) / 2, (rotated[0][1] + rotated[1][1]) / 2]
      const e = [rotated[1][0] - rotated[0][0], rotated[1][1] - rotated[0][1]]
      const off = [h[0] - m[0], h[1] - m[1]]
      expect(off[0] * e[0] + off[1] * e[1]).toBeCloseTo(0, 3)
    }
  })

  it('旋转态四边形拖角不改变框角度', () => {
    const rotated0 = rotateQuad(RECT_QUAD, Math.PI / 6)
    const dragged = dragQuadCorner(rotated0, 2, [quadBBox(rotated0).x + quadBBox(rotated0).w, quadBBox(rotated0).y + quadBBox(rotated0).h])
    const angleAfter = Math.atan2(dragged[1][1] - dragged[0][0 + 0], dragged[1][0] - dragged[0][0])
    expect(Math.atan2(dragged[1][1] - dragged[0][1], dragged[1][0] - dragged[0][0])).toBeCloseTo(Math.PI / 6, 4)
    void angleAfter
    // 越界保护：拖出的点被钳回画布
    const rb = quadBBox(dragged)
    expect(rb.x).toBeGreaterThanOrEqual(0)
    expect(rb.y).toBeGreaterThanOrEqual(0)
  })

  it('translateQuad 平移并钳制在画布内', () => {
    const moved = translateQuad(RECT_QUAD, 50, 30)
    expect(moved[0]).toEqual([150, 230])
    // 超出右边界时钳制：bbox 右缘贴 1000
    const clamped = translateQuad(RECT_QUAD, 5000, 0)
    expect(quadBBox(clamped).x + quadBBox(clamped).w).toBe(1000)
  })

  it('resizeQuadByHandle 东柄：只变宽、x 不动', () => {
    const next = resizeQuadByHandle(RECT_QUAD, 'e', UNIT_RECT, [500, 275])
    const bbox = quadBBox(next)
    expect(bbox.x).toBe(100)
    expect(bbox.w).toBe(400)
    expect(bbox.h).toBe(150)
  })

  it('resizeQuadByHandle 北柄：只变高、底边不动', () => {
    const next = resizeQuadByHandle(RECT_QUAD, 'n', UNIT_RECT, [250, 100])
    const bbox = quadBBox(next)
    expect(bbox.y).toBe(100)
    expect(bbox.h).toBe(250)
    expect(bbox.x).toBe(100)
  })

  it('resizeQuadByHandle 最小尺寸保护', () => {
    const next = resizeQuadByHandle(RECT_QUAD, 'se', UNIT_RECT, [105, 205])
    expect(quadBBox(next).w).toBeGreaterThanOrEqual(20)
    expect(quadBBox(next).h).toBeGreaterThanOrEqual(20)
  })

  it('quadFromCenter 构建并旋转', () => {
    const q = quadFromCenter(500, 500, 100, 100)
    expect(quadBBox(q)).toEqual({ x: 450, y: 450, w: 100, h: 100 })
    // 中心越界钳制到画布内
    const edge = quadFromCenter(50, 50, 200, 200)
    const bbox = quadBBox(edge)
    expect(bbox.x).toBeGreaterThanOrEqual(0)
    expect(bbox.y).toBeGreaterThanOrEqual(0)
  })
})
