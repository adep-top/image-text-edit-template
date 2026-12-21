<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { editImage, recognize, toApiFailure } from '../lib/api'
import { archiveEditResult } from '../lib/archive'
import { loadTask, saveTask } from '../lib/store'
import { toast } from '../lib/toast'
import { lineCenterInQuad, type Quad } from '../lib/geometry'
import RegionSelector from '../components/RegionSelector.vue'
import Stepper from '../components/Stepper.vue'
import SectionTitle from '../components/SectionTitle.vue'
import type { EditResult, OcrLine, TaskState } from '../lib/types'

/** RegionSelector 实例引用：放大态下视口跟随框用。 */
const regionSelector = ref<InstanceType<typeof RegionSelector> | null>(null)

const router = useRouter()
const task = ref<TaskState>(loadTask())
const recognizing = ref(false)
const generating = ref(false)
const error = ref('')
const failureCode = ref('')
/** 失败卡片 DOM：提交失败/被拒时滚入视口，避免用户只看到 toast 找不到重试入口（评审 M6）。 */
const failureAlertEl = ref<HTMLElement | null>(null)
const failureMessage = ref('')
const startedAt = ref(0)
const elapsed = ref(0)
const showTips = ref(false)
let timer: ReturnType<typeof setInterval> | undefined

/** 补充要求快捷模板：一键填入常见诉求（点第二次取消）。 */
const INSTRUCTION_PRESETS = [
  { label: '字体颜色一致', text: '字体颜色和原来保持一致' },
  { label: '完全无痕', text: '完全保持原样，不要改动其他任何内容' },
  { label: '数字风格匹配', text: '保持数字的字体、大小与周围一致' },
  { label: '稍微醒目', text: '让新文字稍微醒目一点，但整体不突兀' },
] as const
function applyPreset(text: string) {
  task.value.instruction = task.value.instruction === text ? '' : text
}

/** 框选区域（归一化四边形），与 task.region 双向同步。 */
const regionQuad = computed<Quad | null>({
  get: () => (task.value.region === null ? null : (task.value.region.points as Quad)),
  set: (value) => {
    task.value.region = value === null ? null : { points: value }
  },
})

/** 有框选时，落点在框内的 OCR 行（联动高亮与点选）。 */
const linesInRegion = computed<OcrLine[] | null>(() => {
  const lines = Array.isArray(task.value.ocr?.lines) ? (task.value.ocr?.lines as OcrLine[]) : []
  if (regionQuad.value === null || lines.length === 0) return null
  return lines.filter((line) => lineCenterInQuad(line.box, regionQuad.value as Quad))
})

const canSubmit = computed(() => {
  return (
    task.value.imageDataUrl !== '' &&
    task.value.original.trim() !== '' &&
    task.value.replacement.trim() !== '' &&
    !task.value.ocr?.sensitive &&
    !recognizing.value &&
    !generating.value
  )
})

/** 错误码 → 用户可读文案与动作（码来自服务端稳定字段，文案可变）。 */
const failureView = computed(() => {
  const code = failureCode.value
  if (code === '') return null
  const guide: Record<string, { title: string; detail: string; retry: boolean }> = {
    UPSTREAM_BUSY: {
      title: '生成队列繁忙',
      detail: '上游正在排队，请稍后重试；也可把候选数量降为 1 再试。',
      retry: true,
    },
    UPSTREAM_TIMEOUT: {
      title: '生成超时',
      detail: 'AI 重绘耗时较长，请重试；反复超时建议减少候选数量。',
      retry: true,
    },
    UPSTREAM_ERROR: {
      title: '生成失败',
      detail: failureMessage.value || '上游出图服务异常，请稍后重试。',
      retry: true,
    },
    AI_CONFIG_INVALID: {
      title: 'AI 服务鉴权失败',
      detail: failureMessage.value || 'API Key 无效、无权限或模型不可用，请检查服务端环境变量中的上游密钥与模型名称。',
      retry: false,
    },
    AI_QUOTA_INSUFFICIENT: {
      title: 'AI 服务账户额度不足',
      detail: failureMessage.value || '服务商账户余额或额度不足，请到服务商控制台查看余额/额度。',
      retry: false,
    },
    COMPLIANCE_REJECTED: {
      title: '不支持此类修改',
      detail: '本工具不支持修改票据、证件、合同、公章类内容，请换用合法创作素材。',
      retry: false,
    },
    INVALID_IMAGE: { title: '图片不符合要求', detail: failureMessage.value, retry: false },
    INVALID_PARAMS: { title: '输入内容有误', detail: failureMessage.value, retry: false },
    CONFIG_MISSING: { title: '服务配置异常', detail: failureMessage.value, retry: false },
    NETWORK_ERROR: { title: '网络连接失败', detail: '请检查网络后重试。', retry: true },
    RATE_LIMITED: { title: '操作过于频繁', detail: failureMessage.value || '请求过于频繁，请稍候片刻再试。', retry: true },
    INTERNAL_ERROR: { title: '服务内部错误', detail: failureMessage.value || '服务内部错误，请稍后重试。', retry: true },
  }
  return guide[code] ?? { title: '改字失败', detail: failureMessage.value || '请求失败，请稍后重试。', retry: true }
})

const progressText = computed(() => {
  const seconds = Math.floor((elapsed.value || Date.now() - startedAt.value) / 1000)
  if (seconds < 15) return '正在上传参考图并排队…'
  if (seconds < 45) return 'AI 正在重绘文字，请稍候…'
  return '生成时间较长，仍在继续，请勿关闭页面…'
})

const progressPercent = computed(() => {
  const seconds = Math.floor((elapsed.value || 0) / 1000)
  return Math.min(96, Math.round((seconds / 60) * 100))
})

onMounted(() => {
  if (task.value.imageDataUrl === '') {
    router.replace('/')
    return
  }
  if (task.value.ocr === null) void runOcr()
  // 快捷键：⌘/Ctrl + Enter 直接提交（与输入框回车互不冲突）
  window.addEventListener('keydown', onHotkey)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onHotkey)
  if (timer !== undefined) clearInterval(timer)
})

function onHotkey(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && canSubmit.value) {
    event.preventDefault()
    void submit()
  }
}

watch(task, (value) => saveTask(value), { deep: true })

async function runOcr() {
  recognizing.value = true
  error.value = ''
  try {
    const result = await recognize(task.value.imageDataUrl)
    // 防御异常响应：texts/lines 必须为数组才落库，否则按损坏数据重置（避免 undefined 被持久化后永久白屏）
    const texts = Array.isArray(result.texts) ? result.texts : []
    const lines = Array.isArray(result.lines) ? result.lines : []
    task.value.ocr = { texts, lines, sensitive: !!result.sensitive, sensitiveReason: result.sensitiveReason ?? null }
    // 识别成功但零行：区分「图里确实没字」与「识别链路异常」，前者给引导、后者给重试
    if (texts.length === 0) {
      error.value = '未识别到文字，请确认图片中有清晰的文字，或直接在下方手动输入原文。'
    }
  } catch (err) {
    // 识别失败不阻断：允许手动输入原文，但必须明确告知失败原因
    task.value.ocr = { texts: [], lines: [], sensitive: false, sensitiveReason: null }
    const failure = toApiFailure(err)
    error.value = `文字识别失败：${failure.message}。`
  } finally {
    recognizing.value = false
  }
}

/** 重新触发 OCR（识别失败或结果不理想时）。 */
function retryOcr() {
  task.value.ocr = null
  void runOcr()
}

function selectText(text: string) {
  task.value.original = text
  // 有框选且该行有坐标时，框自动对齐该行 bbox（外扩 12 归一化单位留呼吸空间）
  const lines = Array.isArray(task.value.ocr?.lines) ? (task.value.ocr?.lines as OcrLine[]) : []
  const hit = lines.find((line) => line.text === text)
  if (hit !== undefined) {
    const [x1, y1, x2, y2] = hit.box
    const pad = 12
    regionQuad.value = [
      [Math.max(0, x1 - pad), Math.max(0, y1 - pad)],
      [Math.min(1000, x2 + pad), Math.max(0, y1 - pad)],
      [Math.min(1000, x2 + pad), Math.min(1000, y2 + pad)],
      [Math.max(0, x1 - pad), Math.min(1000, y2 + pad)],
    ]
    // 放大态下点文字吸附框后，视口自动平移到框所在区域（否则框"消失"在视野外）
    void nextTick(() => regionSelector.value?.ensureQuadVisible())
  }
}

/** 点框内 OCR 行：直接锁定原文并把框吸附到该行 bbox。 */
function selectRegionLine(line: OcrLine) {
  task.value.original = line.text
  selectText(line.text)
}

/** 识别文本可手动修正（OCR 偶有错字）；若该条正被选为原文，同步改原文输入。 */
const editingIndex = ref<number | null>(null)
const editingText = ref('')
const editInputs = ref<Record<number, HTMLInputElement | null>>({})

function setEditInput(el: unknown, index: number) {
  if (el instanceof HTMLInputElement) editInputs.value[index] = el
}

function startEdit(index: number, text: string) {
  editingIndex.value = index
  editingText.value = text
  void nextTick(() => editInputs.value[index]?.focus())
}

function cancelEdit() {
  editingIndex.value = null
}

function commitEdit(index: number) {
  const ocr = task.value.ocr
  const oldText = ocr?.texts[index]
  if (oldText === undefined || ocr === null) {
    editingIndex.value = null
    return
  }
  const next = editingText.value.trim()
  if (next !== '' && next !== oldText) {
    ocr.texts[index] = next
    if (task.value.original === oldText) task.value.original = next
  }
  editingIndex.value = null
}

/** 出图成功即入本机历史。 */
async function archiveResult(result: EditResult) {
  await archiveEditResult(task.value, result)
}

/** 出图结果是否真的带图；空结果等于「没成功」，不能当成功跳结果页。 */
function hasResultImage(result: EditResult | null): boolean {
  if (result === null) return false
  const urls = Array.isArray(result.imageUrls) ? result.imageUrls : []
  const dataUrls = Array.isArray(result.images) ? result.images : []
  return urls.length > 0 || dataUrls.length > 0
}

/** 失败卡片渲染后滚动到视口中央（仅当用户仍在页面上且卡片存在）。 */
async function revealFailure() {
  await nextTick()
  const el = failureAlertEl.value
  if (el === null) return
  const rect = el.getBoundingClientRect()
  if (rect.top >= 0 && rect.bottom <= window.innerHeight) return
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

async function submit() {
  if (!canSubmit.value) return
  error.value = ''
  failureCode.value = ''
  failureMessage.value = ''
  generating.value = true
  startedAt.value = Date.now()
  elapsed.value = 0
  timer = setInterval(() => {
    elapsed.value = Date.now() - startedAt.value
  }, 1000)
  try {
    const result = await editImage({
      image: task.value.imageDataUrl,
      original: task.value.original.trim(),
      replacement: task.value.replacement.trim(),
      instruction: task.value.instruction.trim(),
      n: task.value.n,
      imageSensitive: task.value.ocr?.sensitive ?? false,
      region: task.value.region,
      ...(task.value.imageWidth > 0 && task.value.imageHeight > 0
        ? { originalWidth: task.value.imageWidth, originalHeight: task.value.imageHeight }
        : {}),
    })
    // 空结果 = 上游没给图（响应体被截断 / 信封异常）：当失败提示，绝不跳到空白结果页
    if (!hasResultImage(result)) {
      failureCode.value = 'UPSTREAM_ERROR'
      failureMessage.value = '服务端未返回结果图，请重试；若反复失败可把候选数量降为 1'
      toast.error('未拿到结果图，请重试')
      void revealFailure()
      return
    }
    task.value.lastResult = result
    await archiveResult(result)
    toast.success('改字完成')
    router.push('/result')
  } catch (err) {
    // 失败必须让用户看见：错误码 + 可读文案 + 重试入口（保留已填内容）
    const failure = toApiFailure(err)
    failureCode.value = failure.code
    failureMessage.value = failure.message
    toast.error(failure.message)
    void revealFailure()
  } finally {
    generating.value = false
    if (timer !== undefined) clearInterval(timer)
  }
}
</script>

<template>
  <div class="page workbench">
    <Stepper :step="2" />

    <div class="wb-grid">
      <!-- 左列：画布（桌面端 sticky） -->
      <section class="wb-left">
        <div class="card canvas-card">
          <div class="canvas-stage">
            <RegionSelector
              v-if="task.imageDataUrl"
              ref="regionSelector"
              v-model:quad="regionQuad"
              :src="task.imageDataUrl"
            />
            <!-- OCR 扫描线：识别时光带自上而下扫过图片 -->
            <Transition name="scan-fade">
              <div v-if="recognizing" class="scanline" aria-hidden="true">
                <div class="scanline-beam" />
              </div>
            </Transition>
          </div>
          <p class="hint filename">{{ task.imageName }}</p>
          <button class="tips-toggle" type="button" @click="showTips = !showTips">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
            框选操作提示
          </button>
          <Transition name="tips">
            <p v-if="showTips" class="hint tips-body">
              在图上拖动画框可只改框内文字：拖动框体平移、拉柄缩放、顶部圆点旋转；勾选「四边形模式」可单独拖角点。
            </p>
          </Transition>
        </div>
      </section>

      <!-- 右列：控制面板 -->
      <section class="wb-right">
        <div v-if="task.ocr?.sensitive" class="alert alert-danger">
          {{ task.ocr.sensitiveReason }}。请换一张图片。
        </div>
        <div v-if="error" class="alert alert-danger">{{ error }}</div>
        <div v-if="failureView" ref="failureAlertEl" class="alert alert-danger failure-alert" role="alert">
          <strong>{{ failureView.title }}</strong>
          <div class="failure-detail">{{ failureView.detail }}</div>
          <div v-if="failureView.retry" class="failure-actions">
            <button class="btn btn-secondary retry-btn" type="button" @click="submit">重试</button>
            <span class="hint">上次填写的内容已保留</span>
          </div>
        </div>

        <div class="card">
          <SectionTitle title="识别到的文字">
            <span v-if="task.ocr && Array.isArray(task.ocr.texts) && task.ocr.texts.length > 0" class="text-count">{{ task.ocr.texts.length }} 行</span>
          </SectionTitle>

          <!-- OCR 识别中：骨架加载 -->
          <div v-if="recognizing" class="ocr-loading">
            <div class="skeleton-lines">
              <span class="skeleton-line" style="width: 38%" />
              <span class="skeleton-line" style="width: 52%" />
              <span class="skeleton-line" style="width: 30%" />
              <span class="skeleton-line" style="width: 44%" />
            </div>
            <div class="ocr-loading-label">
              <span class="loading-dot" />
              正在识别图片中的文字…
            </div>
          </div>

          <template v-else-if="task.ocr && Array.isArray(task.ocr.texts) && task.ocr.texts.length > 0">
            <!-- 框选联动：框内行优先展示 -->
            <div v-if="linesInRegion !== null && linesInRegion.length > 0" class="region-lines">
              <p class="hint region-lines-title">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4" /></svg>
                框内文字（点击直接锁定改字）：
              </p>
              <div class="text-list">
                <div v-for="line in linesInRegion" :key="`r-${line.text}`" class="text-chip">
                  <button
                    class="text-item"
                    :class="{ selected: task.original === line.text }"
                    type="button"
                    @click="selectRegionLine(line)"
                  >
                    {{ line.text }}
                  </button>
                </div>
              </div>
            </div>
            <div class="text-list">
              <div v-for="(text, index) in task.ocr.texts" :key="index" class="text-chip">
                <input
                  v-if="editingIndex === index"
                  :ref="(el) => setEditInput(el, index)"
                  v-model="editingText"
                  class="text-edit-input"
                  maxlength="200"
                  @blur="commitEdit(index)"
                  @keyup.enter="commitEdit(index)"
                  @keyup.esc="cancelEdit"
                />
                <template v-else>
                  <button
                    class="text-item"
                    :class="{ selected: task.original === text }"
                    type="button"
                    @click="selectText(text)"
                  >
                    {{ text }}
                  </button>
                  <button class="text-edit-btn" type="button" title="修正识别结果" @click="startEdit(index, text)">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                  </button>
                </template>
              </div>
            </div>
          </template>
          <div v-else class="ocr-empty">
            <p class="hint">{{ error ? '识别未完成，可直接在下方手动输入原文，或点击「重新识别」重试。' : '未识别到文字，请在下方手动输入原文。' }}</p>
            <div class="ocr-actions">
              <button class="btn btn-secondary retry-btn" type="button" @click="retryOcr">重新识别</button>
              <span class="hint">识别不到时可手动输入原文</span>
            </div>
          </div>
          <p v-if="task.ocr && Array.isArray(task.ocr.texts) && task.ocr.texts.length > 0" class="hint edit-hint">点文字选中（有坐标时框会自动吸附），点 ✎ 可修正识别错字。</p>
        </div>

        <div class="card form">
          <label class="label" for="original">要改的文字（原文）</label>
          <input id="original" v-model="task.original" class="input" placeholder="例如：2026.11.20" maxlength="200" />

          <label class="label" for="replacement">改为</label>
          <input id="replacement" v-model="task.replacement" class="input" placeholder="输入新文字" maxlength="200" />

          <label class="label" for="instruction">补充要求（选填）</label>
          <input
            id="instruction"
            v-model="task.instruction"
            class="input"
            placeholder="例如：字体颜色和原来保持一致"
            maxlength="500"
          />
          <div class="preset-row">
            <button
              v-for="preset in INSTRUCTION_PRESETS"
              :key="preset.label"
              type="button"
              class="preset-chip"
              :class="{ active: task.instruction === preset.text }"
              @click="applyPreset(preset.text)"
            >
              {{ preset.label }}
            </button>
          </div>

          <label class="label" for="n">候选数量</label>
          <div class="n-picker">
            <button
              v-for="n in [1, 2, 3]"
              :key="n"
              type="button"
              class="n-option"
              :class="{ active: task.n === n }"
              @click="task.n = n"
            >
              <strong>{{ n }}</strong>
              <span>{{ n === 1 ? '最快' : n === 2 ? '多挑' : '最慢' }}</span>
            </button>
          </div>
          <p class="hint">AI 重绘约需 20–60 秒，候选越多越慢。</p>

          <Transition name="gen">
            <div v-if="generating" class="generating-panel">
              <div class="gen-head">
                <span class="gen-spinner">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
                    <path d="M21 12a9 9 0 1 1-6.2-8.56" />
                  </svg>
                </span>
                <span class="gen-title">{{ progressText }}</span>
              </div>
              <div class="gen-bar">
                <div class="gen-bar-fill" :style="{ width: `${progressPercent}%` }" />
              </div>
              <div class="hint gen-meta">
                已等待 {{ Math.floor((elapsed || 0) / 1000) }} 秒 · 请勿关闭页面
              </div>
            </div>
          </Transition>

          <button class="btn btn-primary btn-block submit-btn" :disabled="!canSubmit || generating" @click="generating ? undefined : submit()">
            <span v-if="generating" class="btn-spinner">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg>
            </span>
            <span>{{ generating ? '正在生成…' : '开始改字' }}</span>
            <svg v-if="!generating" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></svg>
          </button>
          <p class="hint shortcut-hint">快捷键 <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>Enter</kbd> 直接提交</p>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
/* ============ 双栏工作台 ============ */
.wb-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0 14px;
  align-items: start;
}
@media (min-width: 940px) {
  .wb-grid {
    grid-template-columns: minmax(0, 1.06fr) minmax(360px, 0.94fr);
  }
  .wb-left { position: sticky; top: 78px; }
}

.canvas-card { padding-bottom: 14px; }
.canvas-stage {
  position: relative;
  /* 扫描线覆盖层的定位基准 */
}
.filename { margin: 10px 0 0; word-break: break-all; }
.tips-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  cursor: pointer;
  padding: 4px 0;
}
.tips-toggle:hover { color: var(--primary); }
.tips-body { margin: 8px 0 0; padding: 10px 12px; background: var(--primary-soft); border-radius: 10px; color: var(--primary); }
.tips-enter-active, .tips-leave-active { transition: all 240ms var(--ease-out); }
.tips-enter-from, .tips-leave-to { opacity: 0; transform: translateY(-4px); }

/* OCR 扫描线动画 */
.scanline {
  position: absolute;
  inset: 0;
  border-radius: 12px;
  overflow: hidden;
  pointer-events: none;
  z-index: 6;
}
.scanline::before {
  /* 暗化罩：让光带更明显 */
  content: '';
  position: absolute;
  inset: 0;
  background: rgba(10, 14, 23, 0.28);
}
.scanline-beam {
  position: absolute;
  left: 0;
  right: 0;
  top: -14%;
  height: 12%;
  background: linear-gradient(180deg, transparent, var(--accent) 55%, transparent);
  opacity: 0.85;
  box-shadow: 0 0 24px var(--accent-soft), 0 0 60px var(--accent-soft);
  animation: scan-sweep 1.7s var(--ease-out) infinite;
}
@keyframes scan-sweep {
  0% { top: -14%; }
  55% { top: 104%; }
  100% { top: 104%; }
}
.scan-fade-enter-active, .scan-fade-leave-active { transition: opacity 220ms var(--ease-out); }
.scan-fade-enter-from, .scan-fade-leave-to { opacity: 0; }

.text-count {
  margin-left: auto;
  font-size: 11px;
  font-weight: 600;
  color: var(--primary);
  background: var(--primary-soft);
  padding: 2px 8px;
  border-radius: 20px;
}

/* OCR 骨架 */
.ocr-loading { padding: 6px 0; }
.skeleton-lines { display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px; }
.skeleton-line {
  height: 14px;
  border-radius: 7px;
  background: linear-gradient(90deg, var(--surface) 25%, var(--border-strong) 50%, var(--surface) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
}
@keyframes shimmer { to { background-position: -200% 0; } }
.ocr-loading-label { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--muted); }
.loading-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--primary);
  animation: pulse 1.1s ease-in-out infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.15); }
}

.region-lines { margin-bottom: 12px; }
.region-lines-title { margin: 0 0 6px; color: var(--primary); display: flex; align-items: center; gap: 5px; font-weight: 600; }
.ocr-actions { display: flex; align-items: center; gap: 10px; margin-top: 10px; }

.text-list { display: flex; flex-wrap: wrap; gap: 8px; }
.text-chip {
  display: inline-flex;
  align-items: stretch;
  border-radius: 9px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: var(--surface-solid);
  max-width: 100%;
  transition: all 200ms var(--ease-out);
}
.text-chip:hover { border-color: var(--border-strong); box-shadow: var(--shadow-sm); transform: translateY(-1px); }
.text-chip:has(.text-item.selected) { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-soft); }
.text-item {
  padding: 8px 8px 8px 12px;
  border: none;
  background: transparent;
  font-size: 13px;
  color: var(--text);
  cursor: pointer;
  max-width: 100%;
  word-break: break-all;
  text-align: left;
  transition: background 150ms;
}
.text-item:hover { background: var(--primary-soft); }
.text-item.selected { background: var(--primary-grad); color: #fff; }
.text-edit-btn {
  border: none;
  border-left: 1px solid var(--border);
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  padding: 0 9px;
  cursor: pointer;
  display: grid;
  place-items: center;
  transition: all 150ms;
}
.text-edit-btn:hover { color: var(--primary); background: var(--primary-soft); }
.text-edit-input {
  border: none;
  outline: none;
  font-size: 13px;
  padding: 8px 10px;
  max-width: 220px;
  width: 100%;
  color: var(--text);
  background: transparent;
}
.text-edit-input:focus { background: var(--primary-soft); }
.edit-hint { margin: 12px 0 0; }

.form .label { margin-top: 18px; }
.form .label:first-child { margin-top: 0; }
.form .btn-block { margin-top: 20px; }

/* 补充要求快捷模板 */
.preset-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.preset-chip {
  border: 1px solid var(--border-strong);
  background: transparent;
  color: var(--muted);
  font-size: 11.5px;
  font-weight: 500;
  padding: 4px 10px;
  border-radius: 20px;
  cursor: pointer;
  transition: all 180ms var(--ease-out);
}
.preset-chip:hover { color: var(--primary); border-color: var(--primary); background: var(--primary-soft); transform: translateY(-1px); }
.preset-chip.active {
  color: #fff;
  background: var(--primary-grad);
  border-color: transparent;
  box-shadow: 0 2px 8px var(--primary-glow);
}

.n-picker { display: grid; grid-template-columns: repeat(3, 1fr); gap: 9px; }
.n-option {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 8px;
  border: 1.5px solid var(--border-strong);
  border-radius: 12px;
  background: transparent;
  color: var(--text);
  cursor: pointer;
  transition: all 200ms var(--ease-out);
}
.n-option strong { font-size: 16px; color: var(--text); }
.n-option span { font-size: 11px; color: var(--muted); }
.n-option:hover { border-color: var(--primary); }
.n-option.active {
  border-color: var(--primary);
  background: var(--primary-soft);
  box-shadow: 0 0 0 3px var(--primary-soft);
}
.n-option.active strong, .n-option.active span { color: var(--primary); }

/* 生成中状态 */
.generating-panel {
  margin-top: 18px;
  padding: 16px;
  border-radius: 14px;
  background: var(--primary-soft);
  border: 1px solid var(--primary-soft);
}
.gen-head { display: flex; align-items: center; gap: 9px; font-size: 13.5px; font-weight: 600; color: var(--primary); }
.gen-spinner, .btn-spinner { display: inline-flex; animation: spin 0.9s linear infinite; color: var(--primary); }
@keyframes spin { to { transform: rotate(360deg); } }
.gen-bar {
  margin-top: 12px;
  height: 5px;
  border-radius: 3px;
  background: var(--primary-soft);
  overflow: hidden;
}
.gen-bar-fill {
  height: 100%;
  border-radius: 3px;
  background: var(--primary-grad);
  transition: width 0.9s linear;
}
.gen-meta { margin: 10px 0 0; text-align: right; }
.gen-enter-active, .gen-leave-active { transition: all 320ms var(--ease-out); }
.gen-enter-from, .gen-leave-to { opacity: 0; transform: translateY(8px) scale(0.98); }

.submit-btn { position: relative; }
.shortcut-hint { margin: 10px 0 0; text-align: center; }
kbd {
  display: inline-block;
  padding: 1px 5px;
  font-size: 10.5px;
  font-family: inherit;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
}
.failure-alert strong { display: block; margin-bottom: 4px; }
.failure-detail { line-height: 1.6; }
.failure-actions { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
.retry-btn { min-height: 34px; padding: 0 16px; font-size: 13px; }
</style>