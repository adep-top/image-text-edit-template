/**
 * 框选几何：归一化 0-1000 坐标系下的矩形/四边形运算。
 * 纯函数无 DOM 依赖，方便 Vitest 直接验证几何语义。
 */

export type Pt = [number, number]
export type Quad = [Pt, Pt, Pt, Pt]

/** 归一化坐标上限（与后端 region.ts 契约一致）。 */
export const REGION_MAX = 1000

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** 坐标空间边界：交互变换在哪个范围钳制（归一化 0-1000 或显示像素 0~宽/高）。 */
export interface Bounds {
  maxX: number
  maxY: number
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/** 像素坐标 → 0-1000 归一化（显示尺寸与真实分辨率解耦）。 */
export function toNorm(px: number, sizePx: number): number {
  if (sizePx <= 0) return 0
  return clamp(Math.round((px / sizePx) * REGION_MAX), 0, REGION_MAX)
}

/** 0-1000 归一化 → 显示像素。 */
export function fromNorm(v: number, sizePx: number): number {
  return (v / REGION_MAX) * sizePx
}

/**
 * 显示/布局像素四边形 → 0-1000 归一化四边形（x/y 各自按宽高逆映射）。
 * 画布交互在显示像素空间做，向外 emit 前**必须**经过此函数；
 * 直接回传像素坐标会让父组件把「像素值」当成「千分比」，视觉上框缩到左上角。
 */
export function toNormQuad(disp: Pt[], sizeW: number, sizeH: number): Quad {
  return disp.map(([x, y]) => [toNorm(x, sizeW), toNorm(y, sizeH)] as Pt) as Quad
}

export function rectFromPoints(a: Pt, b: Pt): Rect {
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    w: Math.abs(a[0] - b[0]),
    h: Math.abs(a[1] - b[1]),
  }
}

/** 矩形 → 四边形（左上/右上/右下/左下）。 */
export function rectToQuad(r: Rect): Quad {
  return [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h],
  ]
}

/** 四边形外接矩形。 */
export function quadBBox(q: Quad): Rect {
  const xs = q.map((p) => p[0])
  const ys = q.map((p) => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** 鞋带公式：四边形有向面积绝对值（归一化单位²）。 */
export function quadArea(q: Quad): number {
  let sum = 0
  for (let i = 0; i < 4; i += 1) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    sum += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(sum) / 2
}

/** 射线法：点是否在四边形内（边界按内部处理，容差 1 归一化单位）。 */
export function pointInQuad(p: Pt, q: Quad): boolean {
  let inside = false
  for (let i = 0, j = 3; i < 4; j = i, i += 1) {
    const xi = q[i][0]
    const yi = q[i][1]
    const xj = q[j][0]
    const yj = q[j][1]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

/** bbox 中心是否落在框内（OCR 行联动判据）。 */
export function lineCenterInQuad(box: [number, number, number, number], q: Quad): boolean {
  return pointInQuad([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], q)
}

/**
 * 拖拽角点 i 到新位置时的「对角锚点」约束：矩形模式下对角点不动、被拖点自由，
 * 退化为四边形模式时同样成立（对角永远保持原位）。
 */
export function dragCorner(q: Quad, cornerIndex: number, to: Pt): Quad {
  const opposite = (cornerIndex + 2) % 4
  const next: Quad = [...q] as Quad
  next[cornerIndex] = to
  // 相邻两点跟随：矩形语义下保持边水平/垂直（x 跟随被拖点、y 跟随原矩形）
  const prevIdx = (cornerIndex + 3) % 4
  const nextIdx = (cornerIndex + 1) % 4
  next[prevIdx] = [to[0], q[prevIdx][1]]
  next[nextIdx] = [q[nextIdx][0], to[1]]
  // 对角不动
  next[opposite] = q[opposite]
  return next
}

/**
 * 四边形模式拖角：在**局部坐标系**（把框逆旋转到轴对齐）里执行 dragCorner，
 * 再转回原角度——旋转框拖角不会掰坏角度，只是局部尺寸变化。
 */
export function dragQuadCorner(q: Quad, cornerIndex: number, to: Pt, bounds: Bounds = { maxX: REGION_MAX, maxY: REGION_MAX }): Quad {
  const bb = quadBBox(q)
  const cx = bb.x + bb.w / 2
  const cy = bb.y + bb.h / 2
  const angle = Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0])
  if (Math.abs(angle) < 1e-6) return dragCorner(q, cornerIndex, [clamp(to[0], 0, bounds.maxX), clamp(to[1], 0, bounds.maxY)] as Pt)
  // 把指针位置也变换到局部坐标系（绕中心逆旋转）
  const cos = Math.cos(-angle)
  const sin = Math.sin(-angle)
  const dx = to[0] - cx
  const dy = to[1] - cy
  const localTo: Pt = [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos]
  const local = rotateQuad(q, -angle, bounds)
  const dragged = dragCorner(local, cornerIndex, localTo)
  // 转回原角度并钳制平移在画布内（rotateQuad 自带刚体钳制）
  const restored = rotateQuad(dragged, angle, bounds)
  const rb = quadBBox(restored)
  const targetCx = clamp(cx, rb.w / 2, bounds.maxX - rb.w / 2)
  const targetCy = clamp(cy, rb.h / 2, bounds.maxY - rb.h / 2)
  return translateQuad(restored, targetCx - (rb.x + rb.w / 2), targetCy - (rb.y + rb.h / 2), bounds)
}

/**
 * 旋转四边形：绕 bbox 中心把 4 点**刚体**转 angle 弧度——形状永不变。
 * 越界处理不是逐点钳制（会把框压扁变形），而是整体平移回画布内；
 * 若框比画布还大（旋转后 bbox 超画布），以画布左上角为准放下。
 * bounds 缺省为 0-1000 归一化空间；传显示宽高即在显示像素空间旋转（等比、保角）。
 */
export function rotateQuad(q: Quad, angle: number, bounds: Bounds = { maxX: REGION_MAX, maxY: REGION_MAX }): Quad {
  const bbox = quadBBox(q)
  const cx = bbox.x + bbox.w / 2
  const cy = bbox.y + bbox.h / 2
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const rotated = q.map(([x, y]) => {
    const dx = x - cx
    const dy = y - cy
    return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos] as Pt
  }) as Quad
  // 刚体旋转后整体平移钳制（不改形状，只挪位置）
  const rb = quadBBox(rotated)
  let moveX = 0
  let moveY = 0
  if (rb.w >= bounds.maxX) moveX = -rb.x
  else if (rb.x < 0) moveX = -rb.x
  else if (rb.x + rb.w > bounds.maxX) moveX = bounds.maxX - (rb.x + rb.w)
  if (rb.h >= bounds.maxY) moveY = -rb.y
  else if (rb.y < 0) moveY = -rb.y
  else if (rb.y + rb.h > bounds.maxY) moveY = bounds.maxY - (rb.y + rb.h)
  if (moveX === 0 && moveY === 0) return rotated
  return rotated.map(([x, y]) => [x + moveX, y + moveY] as Pt) as Quad
}

/** 平移四边形（钳制在画布内）。 */
export function translateQuad(q: Quad, dx: number, dy: number, bounds: Bounds = { maxX: REGION_MAX, maxY: REGION_MAX }): Quad {
  const bbox = quadBBox(q)
  const moveX = clamp(dx, -bbox.x, bounds.maxX - (bbox.x + bbox.w))
  const moveY = clamp(dy, -bbox.y, bounds.maxY - (bbox.y + bbox.h))
  return q.map(([x, y]) => [x + moveX, y + moveY] as Pt) as Quad
}

/** 由 bbox 中心 + 尺寸 + 旋转角构建四边形（历史区域恢复用）。 */
export function quadFromCenter(cx: number, cy: number, w: number, h: number, angle = 0): Quad {
  const base: Quad = [
    [cx - w / 2, cy - h / 2],
    [cx + w / 2, cy - h / 2],
    [cx + w / 2, cy + h / 2],
    [cx - w / 2, cy + h / 2],
  ]
  return angle === 0 ? (base.map(([x, y]) => [clamp(x, 0, REGION_MAX), clamp(y, 0, REGION_MAX)] as Pt) as Quad) : rotateQuad(base, angle)
}

/** 8 向缩放柄定义：bbox 边中点与角点，index 对应 handle 序号。 */
export const HANDLES = [
  { id: 'nw', cursor: 'nwse-resize' },
  { id: 'n', cursor: 'ns-resize' },
  { id: 'ne', cursor: 'nesw-resize' },
  { id: 'e', cursor: 'ew-resize' },
  { id: 'se', cursor: 'nwse-resize' },
  { id: 's', cursor: 'ns-resize' },
  { id: 'sw', cursor: 'nesw-resize' },
  { id: 'w', cursor: 'ew-resize' },
] as const

export type HandleId = (typeof HANDLES)[number]['id']

/** 拖 bbox 缩放柄：至少保留 20 归一化单位的最小尺寸。 */
export const MIN_QUAD_SIZE = 20

/** 四内角（度），按 p0→p1→p2→p3→p0 顺序。 */
export function quadAnglesDeg(q: Quad): [number, number, number, number] {
  const out = [0, 0, 0, 0] as [number, number, number, number]
  for (let i = 0; i < 4; i += 1) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    const c = q[(i + 2) % 4]
    const v1 = [a[0] - b[0], a[1] - b[1]]
    const v2 = [c[0] - b[0], c[1] - b[1]]
    const dot = v1[0] * v2[0] + v1[1] * v2[1]
    const len = Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1])
    const cos = len > 1e-9 ? Math.min(1, Math.max(-1, dot / len)) : 1
    out[i] = (Math.acos(cos) * 180) / Math.PI
  }
  return out
}

/** 是否是矩形（四内角均 ≈90°，容差 0.6°）；梯形/平行四边形/任意四边形返回 false。 */
export function isRectQuad(q: Quad): boolean {
  return quadAnglesDeg(q).every((a) => Math.abs(a - 90) < 0.6)
}

/**
 * 拖 bbox 缩放柄：至少保留 20 归一化单位的最小尺寸。
 * - **矩形**（四内角≈90°，任意旋转角度）：局部坐标系 bbox 拖拽——逆旋回轴对齐、按
 *   边/角改高宽、转回，四内角恒 90°（保角且保留「只拖一边」的精细调整）。
 * - **非矩形**（梯形/平行四边形/任意四边形）：**中心等比缩放**——所有角点沿中心射线
 *   均匀缩放，保持形状比例与四内角完全不变。
 *   用户「旋转时内角不变化」的核心保证：之前的实现无论形状都 rectToQuad 拍平，
 *   旋转过/拖成梯形的框一拖缩放柄就被拍回矩形、四内角瞬间变化。
 */
export function resizeQuadByHandle(q: Quad, handle: HandleId, _bbox: Rect, to: Pt, bounds: Bounds = { maxX: REGION_MAX, maxY: REGION_MAX }): Quad {
  const bb = quadBBox(q)
  const cx = bb.x + bb.w / 2
  const cy = bb.y + bb.h / 2
  const { maxX, maxY } = bounds
  if (isRectQuad(q)) {
    // —— 矩形：局部系 bbox 拖拽（保 90°） ——
    const angle = Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0])
    const isAxisAligned = Math.abs(angle) < 1e-6
    let working = q
    let localTo = to
    if (!isAxisAligned) {
      const cos = Math.cos(-angle)
      const sin = Math.sin(-angle)
      const dx = to[0] - cx
      const dy = to[1] - cy
      localTo = [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos]
      working = rotateQuad(q, -angle, bounds)
    }
    const localBBox = quadBBox(working)
    const { x, y, w, h } = localBBox
    const H = handle
    let nx = x
    let ny = y
    let nw = w
    let nh = h
    if (H.includes('n')) {
      const newY = clamp(localTo[1], 0, y + h - MIN_QUAD_SIZE)
      nh = y + h - newY
      ny = newY
    }
    if (H.includes('s')) {
      nh = clamp(localTo[1] - y, MIN_QUAD_SIZE, maxY - y)
    }
    if (H.includes('w')) {
      const newX = clamp(localTo[0], 0, x + w - MIN_QUAD_SIZE)
      nw = x + w - newX
      nx = newX
    }
    if (H.includes('e')) {
      nw = clamp(localTo[0] - x, MIN_QUAD_SIZE, maxX - x)
    }
    if (nw === w && nh === h) return q
    let resized = rectToQuad({ x: nx, y: ny, w: nw, h: nh })
    if (!isAxisAligned) {
      resized = rotateQuad(resized, angle, bounds)
      const after = quadBBox(resized)
      const targetCx = clamp(cx, after.w / 2, maxX - after.w / 2)
      const targetCy = clamp(cy, after.h / 2, maxY - after.h / 2)
      resized = translateQuad(resized, targetCx - (after.x + after.w / 2), targetCy - (after.y + after.h / 2), bounds)
    }
    return resized
  }
  // —— 非矩形：中心等比缩放（保形状与内角） ——
  // 被拖 handle 对应的角点：nw/n/ne→左上、e→右上、se/s/sw→右下、w→左下
  const cornerIndex = handle.includes('w')
    ? (handle.includes('n') ? 0 : 3)
    : (handle.includes('e') ? (handle.includes('n') ? 1 : 2) : (handle.includes('n') ? 0 : 2))
  const corner = q[cornerIndex]
  const distCorner = Math.hypot(corner[0] - cx, corner[1] - cy)
  const distTo = Math.hypot(to[0] - cx, to[1] - cy)
  if (distCorner < 1) return q
  let scale = distTo / distCorner
  const currentMinSide = Math.min(
    Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]),
    Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]),
    Math.hypot(q[3][0] - q[2][0], q[3][1] - q[2][1]),
    Math.hypot(q[0][0] - q[3][0], q[0][1] - q[3][1]),
  )
  if (currentMinSide > 1e-6) {
    const minScale = MIN_QUAD_SIZE / currentMinSide
    scale = clamp(scale, minScale, Number.POSITIVE_INFINITY)
  }
  if (Math.abs(scale - 1) < 1e-6) return q
  const scaled = q.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale] as Pt) as Quad
  return translateQuad(scaled, 0, 0, bounds)
}

/** 顶边（p0→p1）中点。 */
export function topEdgeMid(q: Quad): Pt {
  return [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]
}

/**
 * 旋转柄位置：垂直于框顶边中点、远离框质心的一侧，偏移 gap 个归一化单位。
 * 刚体附着：柄相对框固定（随旋转保持相对位置），拖动时始终跟着顶边走。
 * 关键：法线必须「朝外」——旋转超过 ±90° 时 p0→p1 的左法线会翻向框内侧，
 * 柄会跑进框里/掉到框下方；用「远离质心」修正保证柄永远在框外。
 */
export function rotateHandlePos(q: Quad, gap = 34): Pt {
  const m = topEdgeMid(q)
  const dx = q[1][0] - q[0][0]
  const dy = q[1][1] - q[0][1]
  const len = Math.hypot(dx, dy) || 1
  // 左法线（屏幕坐标下指向 p0→p1 左侧）
  let nx = dy / len
  let ny = -dx / len
  // 若法线指向质心（点在框内侧），翻转 → 始终朝外
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4
  const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4
  if ((m[0] - cx) * nx + (m[1] - cy) * ny < 0) {
    nx = -nx
    ny = -ny
  }
  return [m[0] + nx * gap, m[1] + ny * gap]
}
