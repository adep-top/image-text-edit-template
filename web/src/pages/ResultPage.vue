<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  convertDataUrl,
  downloadDataUrl,
  extensionOf,
  measureDataUrl,
  resizeDataUrlTo,
  resolveToDataUrl,
  type ExportFormat,
} from '../lib/image'
import { loadImageDataUrl, prefetchImageDataUrl } from '../lib/api'
import { loadTask } from '../lib/store'
import { toast } from '../lib/toast'
import Stepper from '../components/Stepper.vue'
import ChangeLine from '../components/ChangeLine.vue'
import Confetti from '../components/Confetti.vue'

const router = useRouter()
const task = loadTask()
const selected = ref(0)

/** 线上走对象存储 URL，本地 dev 走 data URL；两者统一为可预览/下载的地址。 */
const rawImages = computed(() => {
  const result = task.lastResult
  if (result === null || result === undefined) return []
  const urls = Array.isArray(result.imageUrls) ? result.imageUrls : []
  const dataUrls = Array.isArray(result.images) ? result.images : []
  return urls.length > 0 ? urls : dataUrls
})

/**
 * 展示用图片：初始为原始结果，随后逐张被「尺寸还原」版（拉伸到原图真实尺寸）替换。
 * 还原失败时保留原始图，绝不让后处理失败拖垮结果展示。
 */
const viewImages = ref<string[]>([])
const images = computed(() => (viewImages.value.length > 0 ? viewImages.value : rawImages.value))

/** 还原目标：优先取上传时记录的原始文件尺寸，旧会话缺记录时回落发送图的尺寸。 */
async function resolveTargetSize(): Promise<{ width: number; height: number } | null> {
  if (task.imageWidth > 0 && task.imageHeight > 0) {
    return { width: task.imageWidth, height: task.imageHeight }
  }
  if (task.imageDataUrl !== '') {
    try {
      return await measureDataUrl(task.imageDataUrl)
    } catch {
      return null
    }
  }
  return null
}

async function normalizeImages() {
  const raw = [...rawImages.value]
  if (raw.length === 0) return
  // 冷启动优化（同步主工程 d2922be）：不等目标尺寸测完就先并行预热全部结果图的分片取图，
  // 让网络耗时与尺寸测量/页面首帧重叠；多候选时全部并行开始取图，不再逐张串行等待。
  for (const url of raw) prefetchImageDataUrl(url)
  const target = await resolveTargetSize()
  if (target === null) return
  viewImages.value = [...raw]
  for (let index = 0; index < raw.length; index += 1) {
    const url = raw[index] ?? ''
    try {
      const dataUrl = url.startsWith('data:') ? url : await loadImageDataUrl(url)
      viewImages.value[index] = await resizeDataUrlTo(dataUrl, target.width, target.height)
    } catch {
      // 单张还原失败不阻断其它候选
    }
  }
}

/** 尺寸还原的进行中 Promise：下载/复制必须等它完成，否则会拿到上游 32 对齐比例的原始结果图。 */
let normalizePromise: Promise<void> = Promise.resolve()
/** 尺寸还原进行中（并发分片后通常 3–6s）：提示用户预览稍后会以原图分辨率替换。 */
const restoring = ref(false)

/** 没有结果图时给出明确原因，而不是静默跳回编辑页。 */
const missingReason = ref('')

const confetti = ref<InstanceType<typeof Confetti> | null>(null)

onMounted(() => {
  if (images.value.length > 0) {
    restoring.value = true
    normalizePromise = normalizeImages().finally(() => {
      restoring.value = false
    })
    // 改字成功撒花庆祝（仅一次）
    window.setTimeout(() => confetti.value?.play(), 350)
    return
  }
  // 区分「从没生成过」与「生成了但结果丢失」：后者更可能是异常，必须让用户知道
  missingReason.value =
    task.lastResult === null || task.lastResult === undefined
      ? '还没有改字结果，请先在编辑页提交一次改字。'
      : '改字结果未能加载（结果图缺失），请返回编辑页重新生成。'
})

function backToEdit() {
  router.push('/edit')
}

/* ============ 改前/改后对比滑块 ============ */
const sliderPos = ref(50)
const frameEl = ref<HTMLDivElement | null>(null)
const dragging = ref(false)

function onSliderPointerDown(event: PointerEvent) {
  const frame = frameEl.value
  if (frame === null) return
  dragging.value = true
  frame.setPointerCapture(event.pointerId)
  updateSliderFromEvent(event)
}

function onSliderPointerMove(event: PointerEvent) {
  if (dragging.value) updateSliderFromEvent(event)
}

function onSliderPointerUp(event: PointerEvent) {
  dragging.value = false
  frameEl.value?.releasePointerCapture(event.pointerId)
}

function updateSliderFromEvent(event: PointerEvent) {
  const frame = frameEl.value
  if (frame === null) return
  const rect = frame.getBoundingClientRect()
  const ratio = ((event.clientX - rect.left) / rect.width) * 100
  sliderPos.value = Math.min(96, Math.max(4, Math.round(ratio)))
}

/* ============ 导出：格式选择 + 复制到剪贴板 ============ */
const formats: { type: ExportFormat; label: string }[] = [
  { type: 'image/png', label: 'PNG' },
  { type: 'image/jpeg', label: 'JPG' },
  { type: 'image/webp', label: 'WEBP' },
]
const exportFormat = ref<ExportFormat>('image/png')
const exporting = ref(false)
/** 正在进行的导出动作：按钮上给出「导出中… / 复制中…」反馈，避免长耗时被误判为无响应（评审 H3）。 */
const exportMode = ref<'download' | 'copy' | null>(null)

async function resolveCurrent(): Promise<string> {
  // 等尺寸还原完成：还原前 images 里是上游原图（比例是 32 对齐后的，可能与原图有偏差）
  await normalizePromise
  const url = images.value[selected.value] ?? ''
  if (url === '') throw new Error('没有可用的结果图')
  return await resolveToDataUrl(url, loadImageDataUrl)
}

async function download() {
  if (exporting.value) return
  exporting.value = true
  exportMode.value = 'download'
  try {
    const dataUrl = await resolveCurrent()
    const converted = await convertDataUrl(dataUrl, exportFormat.value)
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    downloadDataUrl(converted, `text-edit-${stamp}-${selected.value + 1}.${extensionOf(exportFormat.value)}`)
    toast.success(`候选 ${selected.value + 1}（${extensionOf(exportFormat.value).toUpperCase()}）已开始下载`)
  } catch {
    toast.error('导出失败，请重试')
  } finally {
    exporting.value = false
    exportMode.value = null
  }
}

async function copyToClipboard() {
  if (exporting.value) return
  exporting.value = true
  exportMode.value = 'copy'
  try {
    const dataUrl = await resolveCurrent()
    const blob = await (await fetch(dataUrl)).blob()
    const item = new ClipboardItem({ [blob.type]: blob })
    await navigator.clipboard.write([item])
    toast.success('已复制到剪贴板')
  } catch {
    toast.error('复制失败：浏览器可能不支持剪贴板图片')
  } finally {
    exporting.value = false
    exportMode.value = null
  }
}
</script>

<template>
  <div class="page">
    <Stepper :step="3" />

    <div class="nav-row">
      <router-link to="/edit" class="back-link">← 返回编辑</router-link>
    </div>

    <div v-if="images.length === 0" class="card empty-result">
      <h3>暂无可显示的结果图</h3>
      <p class="hint">{{ missingReason }}</p>
      <button class="btn btn-primary empty-cta" type="button" @click="backToEdit">返回编辑页重新生成</button>
    </div>

    <div v-else class="card result-card">
      <!-- 改前/改后对比滑块：底层原图，顶层结果图按分割线裁切 -->
      <div
        ref="frameEl"
        class="ba-frame"
        :class="{ dragging }"
        @pointerdown="onSliderPointerDown"
        @pointermove="onSliderPointerMove"
        @pointerup="onSliderPointerUp"
        @pointercancel="onSliderPointerUp"
      >
        <img :src="task.imageDataUrl" alt="原图" class="ba-base" draggable="false" />
        <img
          :src="images[selected]"
          alt="改后"
          class="ba-after"
          draggable="false"
          :style="{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }"
        />
        <span class="ba-label left">改后</span>
        <span class="ba-label right">改前</span>
        <div class="ba-handle" :style="{ left: `${sliderPos}%` }" aria-hidden="true">
          <span class="ba-grip">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="9 6 4 12 9 18" />
              <polyline points="15 6 20 12 15 18" />
            </svg>
          </span>
        </div>
      </div>
      <p class="hint slider-hint" :class="{ restoring }" :aria-busy="restoring">
        <span v-if="restoring" class="restore-spinner" aria-hidden="true" />
        {{ restoring ? '正在还原原图尺寸，稍候即可下载…' : '拖动分割线对比改前 / 改后' }}
      </p>

      <div v-if="images.length > 1" class="candidates">
        <button
          v-for="(image, index) in images"
          :key="index"
          type="button"
          class="thumb"
          :class="{ active: selected === index }"
          @click="selected = index"
        >
          <img :src="image" :alt="`候选 ${index + 1}`" />
          <span class="thumb-badge">{{ index + 1 }}</span>
          <span v-if="selected === index" class="thumb-check">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
          </span>
        </button>
      </div>

      <p v-if="task.lastResult" class="hint meta">
        耗时 <strong>{{ Math.round(task.lastResult.elapsedMs / 1000) }}</strong> 秒
        <template v-if="task.lastResult.seed !== null"> · 种子 {{ task.lastResult.seed }}</template>
        <template v-if="images.length > 1"> · 当前第 {{ selected + 1 }}/{{ images.length }} 张</template>
      </p>
      <ChangeLine :original="task.original" :replacement="task.replacement" />
    </div>

    <div v-if="images.length > 0" class="alert alert-info notice">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="notice-icon"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
      AI 重绘可能存在细微偏差，请检查后再使用。本工具严禁用于伪造证件、票据、合同、公章。
    </div>

    <div v-if="images.length > 0" class="actions">
      <div class="export-row">
        <div class="format-picker" role="radiogroup" aria-label="导出格式">
          <button
            v-for="format in formats"
            :key="format.type"
            type="button"
            class="format-opt"
            :class="{ active: exportFormat === format.type }"
            @click="exportFormat = format.type"
          >
            {{ format.label }}
          </button>
        </div>
        <button
          class="btn btn-primary download-btn"
          :disabled="exporting"
          :aria-busy="exporting && exportMode === 'download'"
          @click="download"
        >
          <span v-if="exporting && exportMode === 'download'" class="btn-spinner" aria-hidden="true" />
          <svg v-else viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
          {{ exporting && exportMode === 'download' ? '导出中…' : '下载' }}
        </button>
        <button
          class="btn btn-ghost copy-btn"
          :disabled="exporting"
          :aria-busy="exporting && exportMode === 'copy'"
          @click="copyToClipboard"
        >
          <span v-if="exporting && exportMode === 'copy'" class="btn-spinner" aria-hidden="true" />
          <svg v-else viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
          {{ exporting && exportMode === 'copy' ? '复制中…' : '复制' }}
        </button>
      </div>
      <div class="sub-actions">
        <router-link to="/edit" class="btn btn-secondary">
          再改一次
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        </router-link>
        <router-link to="/" class="btn btn-ghost">换一张图</router-link>
      </div>
    </div>

    <Confetti ref="confetti" />
  </div>
</template>

<style scoped>
.nav-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.back-link { font-size: 13px; color: var(--primary); text-decoration: none; font-weight: 500; }

/* ============ 对比滑块 ============ */
.ba-frame {
  position: relative;
  /* 宽度由原图撑开并居中：结果图绝对定位铺满同一盒子，竖图/横图都不会被拉伸或错位 */
  width: fit-content;
  max-width: 100%;
  margin: 0 auto;
  border-radius: 12px;
  overflow: hidden;
  background: var(--canvas-bg);
  cursor: ew-resize;
  touch-action: none;
  user-select: none;
}
.ba-frame.dragging .ba-handle .ba-grip { transform: translate(-50%, -50%) scale(1.15); }
.ba-base {
  display: block;
  max-width: 100%;
  max-height: 440px;
  pointer-events: none;
}
.ba-after {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill; /* 结果图与原图比例差 ≤3%，fill 拉伸不可感知且保证分割线两侧对齐 */
  pointer-events: none;
}
.ba-label {
  position: absolute;
  top: 10px;
  z-index: 3;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
  padding: 3px 10px;
  border-radius: 20px;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  pointer-events: none;
  letter-spacing: 1px;
}
.ba-label.left { left: 10px; background: rgba(99, 102, 241, 0.75); }
.ba-label.right { right: 10px; background: rgba(15, 20, 32, 0.6); }
.ba-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  z-index: 2;
  background: rgba(255, 255, 255, 0.95);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.25), 0 0 14px rgba(139, 123, 240, 0.5);
  pointer-events: none;
}
.ba-grip {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #fff;
  color: var(--primary);
  display: grid;
  place-items: center;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35), 0 0 0 3px rgba(139, 123, 240, 0.35);
  transition: transform 180ms var(--ease-out);
}
.slider-hint { margin: 10px 0 0; text-align: center; display: flex; align-items: center; justify-content: center; gap: 6px; }
.slider-hint.restoring { color: var(--primary); }
.restore-spinner {
  width: 12px; height: 12px; flex: none; border-radius: 50%;
  border: 2px solid var(--primary-soft); border-top-color: var(--primary);
  animation: restore-spin 0.9s linear infinite;
}
@keyframes restore-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .restore-spinner { animation: none; } }

.candidates { display: flex; gap: 8px; margin-top: 12px; }
.thumb {
  position: relative;
  flex: 1;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 10px;
  overflow: hidden;
  cursor: pointer;
  background: var(--canvas-bg);
  transition: all 200ms var(--ease-out);
}
.thumb:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); }
.thumb.active { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-soft); }
.thumb img { display: block; width: 100%; height: 62px; object-fit: cover; }
.thumb-badge {
  position: absolute;
  right: 4px;
  bottom: 4px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 10px;
}
.thumb-check {
  position: absolute;
  left: 4px;
  top: 4px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--primary);
  color: #fff;
  display: grid;
  place-items: center;
}
.meta { margin: 12px 0 0; }

.notice { display: flex; align-items: flex-start; gap: 8px; }
.notice-icon { flex-shrink: 0; margin-top: 3px; }

.empty-result { text-align: center; padding: 40px 24px; }
.empty-result h3 { margin: 0 0 8px; font-size: 16px; }
.empty-result .hint { max-width: 320px; margin: 0 auto; }
.empty-cta { margin-top: 20px; }

/* ============ 导出 ============ */
.actions { display: flex; flex-direction: column; gap: 10px; }
.export-row { display: flex; gap: 10px; align-items: stretch; }
.format-picker {
  display: flex;
  padding: 4px;
  gap: 2px;
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  background: var(--surface-solid);
}
.format-opt {
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 12.5px;
  font-weight: 700;
  padding: 0 12px;
  border-radius: 8px;
  cursor: pointer;
  transition: all 180ms var(--ease-out);
}
.format-opt:hover { color: var(--primary); }
.format-opt.active {
  background: var(--primary-grad);
  color: #fff;
  box-shadow: 0 2px 8px var(--primary-glow);
}
.download-btn { flex: 1; }
.copy-btn { min-height: 46px; }
.sub-actions { display: flex; gap: 10px; }
.sub-actions .btn { flex: 1; text-decoration: none; font-size: 14px; }
.btn-spinner {
  width: 15px;
  height: 15px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: btn-spin 0.75s linear infinite;
}
@keyframes btn-spin {
  to { transform: rotate(360deg); }
}

/* 移动端（评审 M2）：格式选择独占一行，下载/复制同排且按钮文字绝不折行 */
@media (max-width: 560px) {
  .export-row { flex-wrap: wrap; gap: 8px; }
  .format-picker { flex: 1 1 100%; }
  .format-opt { flex: 1; padding: 9px 0; min-height: 36px; }
  .download-btn { flex: 1 1 0; min-width: 0; padding: 0 12px; white-space: nowrap; }
  .copy-btn { flex: 0 0 auto; padding: 0 16px; white-space: nowrap; }
  .sub-actions .btn { white-space: nowrap; padding: 0 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .btn-spinner { animation: none; }
}
</style>
