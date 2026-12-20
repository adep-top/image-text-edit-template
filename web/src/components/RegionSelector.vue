<script setup lang="ts">
/**
 * 画布框选组件：SVG 覆盖层叠加在图片上。
 * 交互：
 * - zoom=1：空白处按下拖动 → 画新框（矩形）；框内拖动 → 平移
 * - 8 个边/角柄 → 缩放；顶部旋转柄 → 旋转；四边形模式拖角点
 * - zoom>1（长图放大精细操作）：空白处拖动 → 平移视窗；滚轮以指针为锚缩放
 * - 左下角缩放控件（− / 百分比 / ＋，双击恢复 100%）
 * - 右下角 miniMap：整图缩略 + 视窗矩形，点击/拖拽跳转视口
 *
 * 坐标体系：全部几何交互沿用「布局坐标空间」（0-dispW / 0-dispH，等比像素，与
 * 旋转保角语义一致、与缩放无关）。放大/平移通过对 img 与 svg **同参数 transform**
 * （translate(-pan) scale(zoom)，origin 0 0）实现——两者始终对齐，布局尺寸不变。
 * 指针坐标 screen → 布局 = (pan + screen) / zoom。
 * 对外仍归一化 0-1000 坐标。
 */
import { computed, ref } from 'vue'
import {
  fromNorm,
  HANDLES,
  MIN_QUAD_SIZE,
  quadArea,
  quadBBox,
  toNorm,
  type Pt,
  type Quad,
  dragQuadCorner,
  rectFromPoints,
  rectToQuad,
  resizeQuadByHandle,
  rotateHandlePos,
  rotateQuad,
  toNormQuad,
  translateQuad,
} from '../lib/geometry'

const props = defineProps<{
  /** 图片 data URL（组件只负责量测与交互，不加载校验）。 */
  src: string
  /** 归一化四边形；null = 未框选。 */
  quad: Quad | null
}>()

const emit = defineEmits<{
  (e: 'update:quad', value: Quad | null): void
}>()

const wrapEl = ref<HTMLDivElement | null>(null)
/** 布局尺寸（像素）：图片自适应后的实际显示尺寸，由 onload 量测。 */
const dispW = ref(0)
const dispH = ref(0)
/** 内容缩放（≥1）。1 = 整图铺满；放大后内容超出视口，空白拖动平移视窗。 */
const zoom = ref(1)
/** 视口左上角在「内容坐标」（布局×zoom）里的偏移 px。 */
const panX = ref(0)
const panY = ref(0)

type Mode =
  | { kind: 'idle' }
  | { kind: 'draw'; startPx: Pt; currentPx: Pt }
  | { kind: 'move'; startQuad: Quad; startPx: Pt }
  | { kind: 'resize'; handle: (typeof HANDLES)[number]['id']; startQuad: Quad }
  | { kind: 'rotate'; startQuad: Quad; centerPx: Pt; startAngle: number }
  | { kind: 'corner'; cornerIndex: number }
  /** 空白处拖动平移视窗（仅 zoom>1） */
  | { kind: 'pan'; startClient: Pt; startPan: Pt }
  /** miniMap 拖动视窗 */
  | { kind: 'map' }

const mode = ref<Mode>({ kind: 'idle' })
/** 触发角点独立拖拽的修饰键状态（四边形模式开关）。 */
const quadMode = ref(false)

/** 内容坐标空间尺寸（布局×zoom）。 */
const contentW = computed(() => dispW.value * zoom.value)
const contentH = computed(() => dispH.value * zoom.value)

/** 视口是否溢出（需要平移/放大态）。 */
const overflow = computed(() => contentW.value > dispW.value || contentH.value > dispH.value)

/** 平移钳制：视口左上角在内容坐标里的合法范围。 */
function clampPan(x: number, y: number): Pt {
  const maxX = Math.max(0, contentW.value - dispW.value)
  const maxY = Math.max(0, contentH.value - dispH.value)
  return [Math.min(Math.max(0, x), maxX), Math.min(Math.max(0, y), maxY)]
}

/** 以锚点（视口内屏幕坐标，默认视口中心）为不动点缩放。 */
function applyZoom(nextZoom: number, anchorClient?: Pt) {
  const z = Math.min(Math.max(nextZoom, 1), 6)
  if (z === zoom.value) return
  const rect = wrapEl.value?.getBoundingClientRect()
  const ax = anchorClient !== undefined && rect !== undefined ? anchorClient[0] - rect.left : dispW.value / 2
  const ay = anchorClient !== undefined && rect !== undefined ? anchorClient[1] - rect.top : dispH.value / 2
  // 锚点在内容坐标里的位置保持不变：pan_new = anchor_content - ax
  const anchorContentX = (panX.value + ax) * (z / zoom.value)
  const anchorContentY = (panY.value + ay) * (z / zoom.value)
  zoom.value = z
  const [nx, ny] = clampPan(anchorContentX - ax, anchorContentY - ay)
  panX.value = nx
  panY.value = ny
}

const ZOOM_STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6]
function zoomIn() {
  applyZoom(ZOOM_STEPS.find((s) => s > zoom.value + 1e-6) ?? 6)
}
function zoomOut() {
  applyZoom([...ZOOM_STEPS].reverse().find((s) => s < zoom.value - 1e-6) ?? 1)
}

function onWheel(evt: WheelEvent) {
  if (mode.value.kind !== 'idle') return
  evt.preventDefault()
  const delta = evt.deltaY < 0 ? 1 : -1
  const factor = Math.pow(1.12, delta)
  const rect = wrapEl.value?.getBoundingClientRect()
  const anchor: Pt | undefined = rect !== undefined ? [evt.clientX - rect.left, evt.clientY - rect.top] : undefined
  applyZoom(zoom.value * factor, anchor)
}

/** img 与 svg 共用的内容 transform（必须完全相同，保证对齐）。 */
const contentTransform = computed(() => `translate(${-panX.value}px, ${-panY.value}px) scale(${zoom.value})`)

const displayQuad = computed<Pt[]>(() => {
  if (props.quad === null) return []
  // 布局坐标空间（与 SVG 元素坐标一致）
  return props.quad.map(([x, y]) => [fromNorm(x, dispW.value), fromNorm(y, dispH.value)] as Pt)
})

const bbox = computed(() => (props.quad === null ? null : quadBBox(props.quad)))

const polygonPoints = computed(() => displayQuad.value.map((p) => `${p[0]},${p[1]}`).join(' '))

const handlePositions = computed<Pt[]>(() => {
  if (bbox.value === null || props.quad === null) return []
  const q = props.quad
  const corners = q.map((p) => [fromNorm(p[0], dispW.value), fromNorm(p[1], dispH.value)] as Pt)
  const mid = (a: Pt, b2: Pt): Pt => [(a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2]
  return [
    corners[0],
    mid(corners[0], corners[1]),
    corners[1],
    mid(corners[1], corners[2]),
    corners[2],
    mid(corners[2], corners[3]),
    corners[3],
    mid(corners[3], corners[0]),
  ]
})

const rotateHandle = computed<Pt | null>(() => {
  if (props.quad === null) return null
  const pos = rotateHandlePos(props.quad)
  return [fromNorm(pos[0], dispW.value), fromNorm(pos[1], dispH.value)]
})

const angleDeg = computed<number | null>(() => {
  if (displayQuad.value.length === 0) return null
  const [c0, c1] = [displayQuad.value[0], displayQuad.value[1]]
  const deg = (Math.atan2(c1[1] - c0[1], c1[0] - c0[0]) * 180) / Math.PI
  return Math.round(deg * 10) / 10
})

/** 15° 吸附 */
const SNAP_DEG = 15
function snapAngle(deg: number): number {
  return Math.round(deg / SNAP_DEG) * SNAP_DEG
}

/** 有效区域太小时提示不可提交。 */
const tooSmall = computed(() => props.quad !== null && quadArea(props.quad) < 100)

const zoomPercent = computed(() => Math.round(zoom.value * 100))

function measure(evt: Event) {
  const el = evt.target as HTMLImageElement
  dispW.value = el.clientWidth || el.naturalWidth
  dispH.value = el.clientHeight || el.naturalHeight
  zoom.value = 1
  panX.value = 0
  panY.value = 0
}

/** 视口内屏幕坐标（相对 wrapEl 左上，0~dispW / 0~dispH）。 */
function pointFromEvent(evt: PointerEvent): Pt {
  const rect = wrapEl.value?.getBoundingClientRect()
  if (rect === undefined) return [0, 0]
  return [
    Math.min(Math.max(evt.clientX - rect.left, 0), rect.width),
    Math.min(Math.max(evt.clientY - rect.top, 0), rect.height),
  ]
}

/** 屏幕坐标 → 布局坐标空间（内容等比空间）。(pan + screen) / zoom */
function screenToLayout(p: Pt): Pt {
  return [(p[0] + panX.value) / zoom.value, (p[1] + panY.value) / zoom.value]
}

function onPointerDownBlank(evt: PointerEvent) {
  // zoom>1 时空白处拖动 = 平移视窗（放大态核心是精调已有框；画新框降到 1x 做）
  if (overflow.value) {
    const startClient: Pt = [evt.clientX, evt.clientY]
    mode.value = { kind: 'pan', startClient, startPan: [panX.value, panY.value] }
    ;(evt.currentTarget as Element).setPointerCapture?.(evt.pointerId)
    return
  }
  const p = pointFromEvent(evt)
  mode.value = { kind: 'draw', startPx: p, currentPx: p }
  ;(evt.currentTarget as Element).setPointerCapture?.(evt.pointerId)
}

function onPointerDownMove(evt: PointerEvent) {
  if (props.quad === null) return
  // 必须阻止冒泡到 svg 的 onPointerDownBlank：否则框内拖拽变成「重新框选」。
  evt.stopPropagation()
  const startDisp = props.quad.map(([x, y]) => [fromNorm(x, dispW.value), fromNorm(y, dispH.value)] as Pt)
  mode.value = { kind: 'move', startQuad: startDisp as Quad, startPx: pointFromEvent(evt) }
  ;(evt.currentTarget as Element).setPointerCapture?.(evt.pointerId)
}

function onPointerDownHandle(evt: PointerEvent, index: number) {
  if (props.quad === null) return
  evt.stopPropagation()
  const startDisp = props.quad.map(([x, y]) => [fromNorm(x, dispW.value), fromNorm(y, dispH.value)] as Pt)
  mode.value = { kind: 'resize', handle: HANDLES[index].id, startQuad: startDisp as Quad }
  ;(evt.currentTarget as Element).setPointerCapture?.(evt.pointerId)
}

function onPointerDownRotate(evt: PointerEvent) {
  if (props.quad === null) return
  evt.stopPropagation()
  const p = screenToLayout(pointFromEvent(evt))
  const b = quadBBox(props.quad)
  const centerPx: Pt = [fromNorm(b.x + b.w / 2, dispW.value), fromNorm(b.y + b.h / 2, dispH.value)]
  const startDisp = props.quad.map(([x, y]) => [fromNorm(x, dispW.value), fromNorm(y, dispH.value)] as Pt)
  mode.value = {
    kind: 'rotate',
    startQuad: startDisp as Quad,
    centerPx,
    startAngle: Math.atan2(p[1] - centerPx[1], p[0] - centerPx[0]),
  }
  ;(evt.currentTarget as Element).setPointerCapture?.(evt.pointerId)
}

function onPointerDownCorner(evt: PointerEvent, index: number) {
  if (props.quad === null) return
  if (!quadMode.value) {
    onPointerDownHandle(evt, index)
    return
  }
  evt.stopPropagation()
  mode.value = { kind: 'corner', cornerIndex: index }
  ;(evt.currentTarget as Element).setPointerCapture?.(evt.pointerId)
}

/** miniMap 归一化 (0-1) → 视口偏移（内容坐标）。 */
function mapPosToPan(nx: number, ny: number): Pt {
  return clampPan(nx * (contentW.value - dispW.value), ny * (contentH.value - dispH.value))
}

function onPointerDownMap(evt: PointerEvent) {
  if (!overflow.value) return
  evt.stopPropagation()
  const rect = (evt.currentTarget as Element).getBoundingClientRect()
  const nx = Math.min(Math.max((evt.clientX - rect.left) / rect.width, 0), 1)
  const ny = Math.min(Math.max((evt.clientY - rect.top) / rect.height, 0), 1)
  const [px, py] = mapPosToPan(nx, ny)
  panX.value = px
  panY.value = py
  mode.value = { kind: 'map' }
  ;(evt.currentTarget as Element).setPointerCapture?.(evt.pointerId)
}

function onPointerMoveMap(evt: PointerEvent) {
  if (mode.value.kind !== 'map') return
  const el = (evt.currentTarget as Element).getBoundingClientRect()
  const nx = Math.min(Math.max((evt.clientX - el.left) / el.width, 0), 1)
  const ny = Math.min(Math.max((evt.clientY - el.top) / el.height, 0), 1)
  const [px, py] = mapPosToPan(nx, ny)
  panX.value = px
  panY.value = py
}

function onPointerMove(evt: PointerEvent) {
  const p = pointFromEvent(evt)
  const m = mode.value
  // 布局坐标空间边界（几何函数不变）
  const bounds = { maxX: dispW.value || 1, maxY: dispH.value || 1 }
  if (m.kind === 'pan') {
    const dx = evt.clientX - m.startClient[0]
    const dy = evt.clientY - m.startClient[1]
    const [nx, ny] = clampPan(m.startPan[0] + dx, m.startPan[1] + dy)
    panX.value = nx
    panY.value = ny
  } else if (m.kind === 'draw') {
    mode.value = { ...m, currentPx: p }
  } else if (m.kind === 'move' && props.quad !== null) {
    const now = pointFromEvent(evt)
    // 屏幕位移 → 布局位移：/ zoom
    const dx = (now[0] - m.startPx[0]) / zoom.value
    const dy = (now[1] - m.startPx[1]) / zoom.value
    const moved = translateQuad(m.startQuad, dx, dy, bounds)
    emit('update:quad', toNormQuad(moved, dispW.value, dispH.value))
  } else if (m.kind === 'resize' && props.quad !== null) {
    const startDisp = props.quad.map(([x, y]) => [fromNorm(x, dispW.value), fromNorm(y, dispH.value)] as Pt)
    const resized = resizeQuadByHandle(startDisp as Quad, m.handle, quadBBox(startDisp as Quad), screenToLayout(p), bounds)
    emit('update:quad', toNormQuad(resized, dispW.value, dispH.value))
  } else if (m.kind === 'rotate') {
    // startQuad 已是布局坐标；指针转布局坐标算角度——布局等比，保角。
    const startDisp = m.startQuad as Quad
    const centerDisp = m.centerPx
    const lpt = screenToLayout(p)
    const angle = Math.atan2(lpt[1] - centerDisp[1], lpt[0] - centerDisp[0])
    const delta = angle - m.startAngle
    const rotated = rotateQuad(startDisp, delta, bounds)
    emit('update:quad', toNormQuad(rotated, dispW.value, dispH.value))
  } else if (m.kind === 'corner' && props.quad !== null) {
    const startDisp = props.quad.map(([x, y]) => [fromNorm(x, dispW.value), fromNorm(y, dispH.value)] as Pt)
    const dragged = dragQuadCorner(startDisp as Quad, m.cornerIndex, screenToLayout(p), bounds)
    emit('update:quad', toNormQuad(dragged, dispW.value, dispH.value))
  }
}

function onPointerUp() {
  const m = mode.value
  if (m.kind === 'draw') {
    const rectPx = rectFromPoints(m.startPx, m.currentPx)
    if (rectPx.w * (dispW.value / 1000) < 8 || rectPx.h * (dispH.value / 1000) < 8) {
      mode.value = { kind: 'idle' }
      return
    }
    emit('update:quad', rectToQuad({
      x: toNorm(rectPx.x, dispW.value),
      y: toNorm(rectPx.y, dispH.value),
      w: toNorm(rectPx.w, dispW.value),
      h: toNorm(rectPx.h, dispH.value),
    }))
  } else if (m.kind === 'rotate' && props.quad !== null) {
    // 松手吸附
    const bounds = { maxX: dispW.value || 1, maxY: dispH.value || 1 }
    const startDisp = props.quad.map(([x, y]) => [fromNorm(x, dispW.value), fromNorm(y, dispH.value)] as Pt)
    const a = startDisp as Quad
    const currentDeg = (Math.atan2(a[1][1] - a[0][1], a[1][0] - a[0][0]) * 180) / Math.PI
    const snapTarget = snapAngle(currentDeg)
    const delta = Math.abs(currentDeg - snapTarget)
    if (delta < SNAP_DEG / 2 && delta > 1e-6) {
      const snapped = rotateQuad(a, ((snapTarget - currentDeg) * Math.PI) / 180, bounds)
      emit('update:quad', toNormQuad(snapped, dispW.value, dispH.value))
    }
  }
  mode.value = { kind: 'idle' }
}

function clearQuad() {
  emit('update:quad', null)
}

/** 无框十字准星；有框交给子元素。 */
const cursorStyle = computed(() => (props.quad === null ? 'crosshair' : 'default'))

/** miniMap 视窗矩形（归一化 0-1，相对整图）。 */
const mapViewport = computed(() => ({
  x: panX.value / (contentW.value || 1),
  y: panY.value / (contentH.value || 1),
  w: dispW.value / (contentW.value || 1),
  h: dispH.value / (contentH.value || 1),
}))

function resetView() {
  zoom.value = 1
  panX.value = 0
  panY.value = 0
}

/**
 * 确保框在视口内（放大态点识别文字吸附框后，视口自动平移过去）。
 * 若框中心在视口外，把视口中心移到框中心；zoom=1 时无需处理。
 */
function ensureQuadVisible() {
  if (props.quad === null || !overflow.value) return
  const q = props.quad
  const b = quadBBox(q)
  const cxLayout = fromNorm(b.x + b.w / 2, dispW.value)
  const cyLayout = fromNorm(b.y + b.h / 2, dispH.value)
  // 框中心在内容坐标里的位置
  const cxContent = cxLayout * zoom.value
  const cyContent = cyLayout * zoom.value
  // 视口中心当前在内容坐标里的位置
  const viewCx = panX.value + dispW.value / 2
  const viewCy = panY.value + dispH.value / 2
  // 偏差超过视口一半就平移（小于则保持，避免抖动）
  const needX = Math.abs(cxContent - viewCx) > dispW.value / 2
  const needY = Math.abs(cyContent - viewCy) > dispH.value / 2
  if (!needX && !needY) return
  const [nx, ny] = clampPan(
    needX ? cxContent - dispW.value / 2 : panX.value,
    needY ? cyContent - dispH.value / 2 : panY.value,
  )
  panX.value = nx
  panY.value = ny
}

defineExpose({ clearQuad, resetView, ensureQuadVisible })
</script>

<template>
  <div
    ref="wrapEl"
    class="region-canvas"
    :class="{ 'has-minimap': overflow }"
    :style="{
      cursor: cursorStyle,
      ...(dispW > 0 ? { width: `${dispW}px`, height: `${dispH}px` } : {}),
    }"
    @wheel="onWheel"
  >
    <!-- 图片与 SVG 用同一 transform（translate + scale），布局尺寸保持不变，仅视觉放大/平移 -->
    <img
      :src="src"
      alt="框选区域"
      class="canvas-img"
      draggable="false"
      :style="{ transform: contentTransform, transformOrigin: '0 0' }"
      @load="measure"
    />
    <svg
      v-if="dispW > 0"
      class="overlay"
      :viewBox="`0 0 ${dispW} ${dispH}`"
      :style="{ transform: contentTransform, transformOrigin: '0 0' }"
      @pointerdown="onPointerDownBlank"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <!-- 绘制中的临时矩形（布局坐标） -->
      <rect
        v-if="mode.kind === 'draw'"
        :x="Math.min(mode.startPx[0], mode.currentPx[0])"
        :y="Math.min(mode.startPx[1], mode.currentPx[1])"
        :width="Math.abs(mode.currentPx[0] - mode.startPx[0])"
        :height="Math.abs(mode.currentPx[1] - mode.startPx[1])"
        class="region-outline drawing"
      />
      <template v-if="quad !== null">
        <!-- 暗化框外区域 -->
        <path
          class="dimmer"
          :d="`M0 0 H${dispW} V${dispH} H0 Z M${polygonPoints.split(' ').join(' L')} Z`"
          fill-rule="evenodd"
        />
        <polygon :points="polygonPoints" class="region-outline" @pointerdown="onPointerDownMove" />
        <polygon :points="polygonPoints" class="region-glow" aria-hidden="true" />
        <!-- 缩放柄 -->
        <g
          v-for="(pos, index) in handlePositions"
          :key="`h-${index}`"
          @pointerdown="onPointerDownHandle($event, index)"
        >
          <circle :cx="pos[0]" :cy="pos[1]" :r="12" class="handle-hit" />
          <circle :cx="pos[0]" :cy="pos[1]" :r="5.5" class="handle-dot" :class="HANDLES[index].id" />
        </g>
        <!-- 角点四边形模式提示环 -->
        <g
          v-for="(pos, index) in handlePositions.filter((_, i) => [0, 2, 4, 6].includes(i))"
          :key="`c-${index}`"
          class="corner-ring"
          :class="{ active: quadMode }"
          @pointerdown="onPointerDownCorner($event, [0, 2, 4, 6][index])"
        >
          <circle :cx="pos[0]" :cy="pos[1]" :r="13" class="corner-hit" />
        </g>
        <!-- 旋转柄 + 连线 -->
        <line
          :x1="displayQuad[0] ? (displayQuad[0][0] + displayQuad[1][0]) / 2 : rotateHandle?.[0]"
          :y1="displayQuad[0] ? (displayQuad[0][1] + displayQuad[1][1]) / 2 : rotateHandle?.[1]"
          :x2="rotateHandle?.[0]"
          :y2="rotateHandle?.[1]"
          class="rotate-stem"
        />
        <g @pointerdown="onPointerDownRotate">
          <circle :cx="rotateHandle?.[0]" :cy="rotateHandle?.[1]" :r="14" class="rotate-hit" />
          <circle :cx="rotateHandle?.[0]" :cy="rotateHandle?.[1]" :r="6.5" class="rotate-dot" />
        </g>
        <!-- 角度徽标 -->
        <g v-if="angleDeg !== null">
          <rect
            :x="rotateHandle?.[0] == null ? 0 : rotateHandle[0] - 22"
            :y="rotateHandle?.[1] == null ? 0 : rotateHandle[1] - 40"
            width="44"
            height="18"
            rx="9"
            class="angle-badge-bg"
          />
          <text
            :x="rotateHandle?.[0] ?? 0"
            :y="(rotateHandle?.[1] ?? 0) - 28"
            class="angle-badge-text"
            text-anchor="middle"
          >{{ angleDeg }}°</text>
        </g>
      </template>
    </svg>

    <!-- 缩放控件（左下角，常显） -->
    <div class="zoom-controls" @pointerdown.stop>
      <button class="zoom-btn" type="button" title="缩小" :disabled="zoom <= 1" @click="zoomOut">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12" /></svg>
      </button>
      <button class="zoom-val" type="button" title="双击恢复 100%" @dblclick="resetView">
        {{ zoomPercent }}%
      </button>
      <button class="zoom-btn" type="button" title="放大" :disabled="zoom >= 6" @click="zoomIn">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
      </button>
    </div>

    <!-- miniMap（仅放大溢出时显示） -->
    <div
      v-if="overflow"
      class="minimap"
      @pointerdown="onPointerDownMap"
      @pointermove="onPointerMoveMap"
      @pointerup="mode = { kind: 'idle' }"
      @pointercancel="mode = { kind: 'idle' }"
    >
      <img :src="src" alt="全图预览" class="minimap-img" draggable="false" />
      <div
        class="minimap-viewport"
        :style="{
          left: `${mapViewport.x * 100}%`,
          top: `${mapViewport.y * 100}%`,
          width: `${mapViewport.w * 100}%`,
          height: `${mapViewport.h * 100}%`,
        }"
      />
    </div>

    <div v-if="quad !== null" class="region-toolbar">
      <label class="quad-toggle" :title="quadMode ? '角点自由拖拽（四边形）' : '角点跟随矩形（按住切换）'">
        <input v-model="quadMode" type="checkbox" />
        四边形模式
      </label>
      <button class="tool-btn" type="button" @click.stop="clearQuad">清除框选</button>
    </div>
    <div v-if="tooSmall" class="region-warn">框选区域过小，可能无法准确改字</div>
  </div>
</template>

<style scoped>
.region-canvas {
  position: relative;
  display: inline-block;
  max-width: 100%;
  user-select: none;
  touch-action: none;
  line-height: 0;
  border-radius: 12px;
  overflow: hidden;
  background: var(--canvas-bg, #eef1f6);
}
.canvas-img {
  display: block;
  max-width: 100%;
  max-height: 600px;
  pointer-events: none;
  line-height: 0;
  will-change: transform;
}
.overlay {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  pointer-events: auto;
  touch-action: none;
  will-change: transform;
}

.region-outline {
  fill: rgba(43, 108, 176, 0.06);
  stroke: var(--primary, #2b6cb0);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  cursor: move;
  transition: stroke-width 150ms var(--ease-out), filter 150ms var(--ease-out);
}
.region-outline:hover { stroke-width: 2.6; }
.region-glow {
  fill: none;
  stroke: rgba(59, 130, 196, 0.28);
  stroke-width: 6;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
  filter: blur(3px);
}
.region-outline.drawing {
  stroke-dasharray: 6 4;
  fill: rgba(43, 108, 176, 0.1);
  pointer-events: none;
  animation: dash-flow 0.7s linear infinite;
}
@keyframes dash-flow { to { stroke-dashoffset: -10; } }
.dimmer { fill: rgba(0, 0, 0, 0.35); pointer-events: none; }
.handle-hit {
  fill: transparent;
  cursor: pointer;
  transition: r 150ms var(--ease-out);
}
.handle-hit:hover { r: 15; }
.handle-dot {
  fill: #fff;
  stroke: var(--primary, #2b6cb0);
  stroke-width: 2;
  pointer-events: none;
  transition: r 150ms var(--ease-out);
  filter: drop-shadow(0 1px 2px rgba(28, 35, 51, 0.25));
}
.handle-hit:hover + .handle-dot { r: 7; }
.corner-hit { fill: transparent; cursor: grab; transition: r 150ms var(--ease-out); }
.corner-hit:hover { r: 16; }
.corner-ring.active circle { stroke: #d69e2e; stroke-width: 1.5; fill: rgba(214, 158, 46, 0.12); }
.rotate-stem {
  stroke: var(--primary, #2b6cb0);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
.rotate-hit { fill: transparent; cursor: grab; touch-action: none; transition: r 150ms var(--ease-out); }
.rotate-hit:hover { r: 17; }
.rotate-dot {
  fill: #d69e2e;
  stroke: #fff;
  stroke-width: 2;
  pointer-events: none;
  filter: drop-shadow(0 1px 3px rgba(28, 35, 51, 0.35));
  transition: r 150ms var(--ease-out);
}
.rotate-hit:hover + .rotate-dot { r: 8; }
.angle-badge-bg { fill: rgba(17, 24, 39, 0.82); pointer-events: none; }
.angle-badge-text {
  fill: #fff;
  font-size: 11px;
  font-weight: 600;
  font-family: -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif;
  pointer-events: none;
}

/* 缩放控件 */
.zoom-controls {
  position: absolute;
  left: 8px;
  bottom: 8px;
  display: flex;
  align-items: center;
  gap: 2px;
  background: var(--glass, rgba(255, 255, 255, 0.85));
  backdrop-filter: blur(10px) saturate(1.3);
  -webkit-backdrop-filter: blur(10px) saturate(1.3);
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 9px;
  padding: 2px;
  box-shadow: 0 4px 12px rgba(28, 35, 51, 0.12);
  z-index: 5;
}
.zoom-btn {
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--text, #1a202c);
  border-radius: 7px;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: all 150ms;
}
.zoom-btn:hover:not(:disabled) { background: var(--primary-soft, #eaf2fb); color: var(--primary, #2b6cb0); }
.zoom-btn:disabled { opacity: 0.35; cursor: default; }
.zoom-val {
  min-width: 44px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--text, #1a202c);
  font-size: 12px;
  font-weight: 600;
  cursor: default;
  border-radius: 7px;
}
.zoom-val:hover { background: var(--primary-soft, #eaf2fb); color: var(--primary, #2b6cb0); }

/* miniMap */
.minimap {
  position: absolute;
  right: 8px;
  bottom: 8px;
  width: 108px;
  max-height: 130px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.8));
  box-shadow: 0 6px 18px rgba(28, 35, 51, 0.22);
  cursor: pointer;
  background: var(--surface-solid, #fff);
  z-index: 5;
}
.minimap-img { display: block; width: 100%; height: auto; pointer-events: none; }
.minimap-viewport {
  position: absolute;
  border: 1.5px solid var(--primary, #2b6cb0);
  background: rgba(43, 108, 176, 0.18);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.9);
  pointer-events: none;
}

.region-toolbar {
  position: absolute;
  right: 6px;
  bottom: 6px;
  display: flex;
  gap: 10px;
  align-items: center;
  background: var(--glass, rgba(255, 255, 255, 0.82));
  backdrop-filter: blur(10px) saturate(1.3);
  -webkit-backdrop-filter: blur(10px) saturate(1.3);
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 10px;
  padding: 5px 10px;
  font-size: 12px;
  line-height: 1.4;
  box-shadow: 0 4px 14px rgba(28, 35, 51, 0.12);
  z-index: 4;
}
/* 放大溢出（miniMap 显示）时工具栏移到右上角，避免与 miniMap 重叠 */
.has-minimap .region-toolbar { right: 8px; bottom: auto; top: 8px; }
.quad-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text, #1a202c);
}
.tool-btn {
  border: none;
  background: transparent;
  color: var(--danger, #c53030);
  cursor: pointer;
  font-size: 12px;
  padding: 0;
}
.region-warn {
  position: absolute;
  left: 6px;
  top: 6px;
  background: rgba(214, 158, 46, 0.95);
  color: #fff;
  font-size: 12px;
  padding: 3px 8px;
  border-radius: 4px;
  pointer-events: none;
  z-index: 4;
}
</style>