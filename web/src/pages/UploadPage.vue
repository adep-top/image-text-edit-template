<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { prepareImage, validateFile } from '../lib/image'
import { loadTask, saveTask } from '../lib/store'
import { toast } from '../lib/toast'

const router = useRouter()
const agreed = ref(false)
const dragging = ref(false)
const busy = ref(false)
const error = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

onMounted(() => {
  window.addEventListener('paste', onPaste)
})
onUnmounted(() => {
  window.removeEventListener('paste', onPaste)
})

function onPaste(event: ClipboardEvent) {
  const items = event.clipboardData?.items
  if (items === undefined) return
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file !== null) void startUpload(file)
      break
    }
  }
}

function onDrop(event: DragEvent) {
  dragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file !== undefined) void startUpload(file)
}

/** 所有「选文件」入口统一走这里做协议门禁（评审 L1：原「点击选择」按钮绕过勾选直接打开选择器）。 */
function chooseFile() {
  if (busy.value) return
  if (!agreed.value) {
    error.value = '请先阅读并勾选同意使用声明'
    toast.error('请先勾选同意使用声明')
    return
  }
  error.value = ''
  fileInput.value?.click()
}

function onChoose(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file !== undefined) void startUpload(file)
  input.value = ''
}

async function startUpload(file: File) {
  error.value = ''
  if (!agreed.value) {
    error.value = '请先阅读并勾选同意使用声明'
    toast.error('请先勾选同意使用声明')
    return
  }
  const invalid = validateFile(file)
  if (invalid !== null) {
    error.value = invalid
    toast.error(invalid)
    return
  }
  busy.value = true
  try {
    const prepared = await prepareImage(file)
    const task = loadTask()
    task.imageDataUrl = prepared.dataUrl
    task.imageName = prepared.name
    // 记录原始文件真实尺寸：结果页把输出图还原到该尺寸（输出尺寸 == 输入尺寸）
    task.imageWidth = prepared.originalWidth
    task.imageHeight = prepared.originalHeight
    task.ocr = null
    task.lastResult = null
    saveTask(task)
    toast.success('图片已就绪，开始识别文字')
    router.push('/edit')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '图片读取失败'
    toast.error(error.value)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="page">
    <div class="compliance-banner">
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="compliance-icon">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
      本工具仅供合法创作与娱乐使用，严禁用于伪造证件、票据、合同、公章等违法违规场景。
    </div>

    <div class="card upload-card">
      <label class="agree">
        <span class="agree-box" :class="{ checked: agreed }">
          <svg v-if="agreed" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </span>
        <input v-model="agreed" type="checkbox" />
        <span>我已阅读并同意使用声明</span>
      </label>

      <div
        class="dropzone"
        :class="{ dragging, disabled: !agreed || busy }"
        @click="chooseFile"
        @dragover.prevent="dragging = agreed"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
      >
        <Transition name="dz-icon" mode="out-in">
          <div v-if="busy" key="spinner" class="upload-icon spinning">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
              <path d="M21 12a9 9 0 1 1-6.2-8.56" />
            </svg>
          </div>
          <div v-else key="arrow" class="upload-icon">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </div>
        </Transition>
        <div class="dropzone-title">
          {{ busy ? '正在处理图片…' : dragging ? '松开即可上传' : '拖拽图片到这里' }}
        </div>
        <div class="dropzone-sub">
          <button type="button" class="fake-choose" tabindex="-1" @click.stop="chooseFile">点击选择</button>
          <span>· 或直接粘贴截图</span>
        </div>
        <div class="hint">支持 PNG / JPG / WEBP，≤ 10MB · 自动优化上传尺寸，结果按原图尺寸还原</div>
      </div>
      <input
        ref="fileInput"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style="display: none"
        @change="onChoose"
      />
      <div v-if="error" class="alert alert-danger upload-error">{{ error }}</div>
    </div>

    <div class="card steps-card">
      <h2 class="section-title">
        <span class="title-dot" />三步完成改字
      </h2>
      <ol class="steps">
        <li class="step">
          <span class="step-num">1</span>
          <div class="step-body">
            <strong>上传图片</strong>
            <span class="hint">点击、拖拽或直接粘贴截图</span>
          </div>
        </li>
        <li class="step">
          <span class="step-num">2</span>
          <div class="step-body">
            <strong>选字改字</strong>
            <span class="hint">点选识别到的文字，写下新内容</span>
          </div>
        </li>
        <li class="step">
          <span class="step-num">3</span>
          <div class="step-body">
            <strong>下载成品</strong>
            <span class="hint">AI 保持构图重绘，满意即保存</span>
          </div>
        </li>
      </ol>
    </div>

    <div class="card sample-card hoverable">
      <h2 class="section-title">
        <span class="title-dot" />能改什么
      </h2>
      <div class="sample-compare">
        <div class="sample-side">
          <div class="sample-poster">
            <span class="poster-kicker">AUTUMN MARKET</span>
            <strong class="poster-title">秋日市集</strong>
            <span class="poster-date">11月20日</span>
            <span class="poster-foot">周六 · 中央广场</span>
          </div>
          <span class="sample-label">改前</span>
        </div>
        <div class="sample-arrow">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="5" y1="12" x2="19" y2="12" />
            <polyline points="12 5 19 12 12 19" />
          </svg>
        </div>
        <div class="sample-side">
          <div class="sample-poster">
            <span class="poster-kicker">AUTUMN MARKET</span>
            <strong class="poster-title">秋日市集</strong>
            <span class="poster-date changed">11月27日</span>
            <span class="poster-foot">周六 · 中央广场</span>
          </div>
          <span class="sample-label">改后</span>
        </div>
      </div>
      <p class="hint sample-note">
        适合：海报日期、活动文案、菜单文字、标语错字。<br />
        不支持：票据金额、证件信息、合同签名、公章。
      </p>
    </div>
  </div>
</template>

<style scoped>
.compliance-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 14px;
  margin-bottom: 14px;
  border-radius: 12px;
  background: var(--primary-soft);
  border: 1px solid var(--primary-soft);
  color: var(--primary-strong);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.6;
}
.compliance-icon { flex-shrink: 0; }

.agree {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 13px;
  color: var(--text);
  margin-bottom: 14px;
  cursor: pointer;
  user-select: none;
}
.agree input { display: none; }
.agree-box {
  width: 18px;
  height: 18px;
  border-radius: 6px;
  border: 1.5px solid var(--border-strong);
  display: grid;
  place-items: center;
  transition: all 200ms var(--ease-out);
  flex-shrink: 0;
}
.agree-box.checked {
  background: var(--primary-grad);
  border-color: transparent;
  box-shadow: 0 2px 8px var(--primary-glow);
}

.dropzone {
  border: 1.5px dashed var(--border-strong);
  border-radius: 18px;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  padding: 26px;
  cursor: pointer;
  background:
    radial-gradient(220px 130px at 50% 0%, var(--primary-soft), transparent 70%),
    var(--canvas-bg);
  transition: all 240ms var(--ease-out);
  outline: none;
}
.dropzone:hover, .dropzone.dragging {
  border-color: var(--primary);
  background:
    radial-gradient(260px 160px at 50% 0%, var(--primary-soft), transparent 70%),
    var(--canvas-bg-2);
  box-shadow: 0 10px 34px var(--primary-glow);
  transform: translateY(-2px);
}
.dropzone.dragging { border-style: solid; transform: scale(1.01); }
.dropzone.disabled { opacity: 0.55; cursor: not-allowed; transform: none; box-shadow: none; }
.dropzone.disabled:hover { border-color: var(--border-strong); background: var(--canvas-bg); }

.upload-icon {
  width: 54px;
  height: 54px;
  border-radius: 16px;
  background: var(--primary-grad);
  color: #fff;
  display: grid;
  place-items: center;
  box-shadow: 0 8px 22px var(--primary-glow);
  margin-bottom: 4px;
}
.upload-icon.spinning svg { animation: spin 0.9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.dz-icon-enter-active, .dz-icon-leave-active { transition: all 200ms var(--ease-out); }
.dz-icon-enter-from { opacity: 0; transform: scale(0.8) translateY(6px); }
.dz-icon-leave-to { opacity: 0; transform: scale(0.8) translateY(-6px); }

.dropzone-title { font-size: 16px; font-weight: 700; }
.dropzone-sub { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); flex-wrap: wrap; justify-content: center; }
.fake-choose {
  border: none;
  background: transparent;
  color: var(--primary);
  font-weight: 600;
  font-size: 13px;
  cursor: pointer;
  padding: 0;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.upload-error { margin: 14px 0 0; }

.section-title {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 14px;
  font-size: 15px;
  font-weight: 700;
}
.title-dot {
  width: 8px;
  height: 8px;
  border-radius: 3px;
  background: var(--primary-grad);
  box-shadow: 0 2px 6px var(--primary-glow);
}

.steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.step { display: flex; align-items: center; gap: 12px; }
.step-num {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--primary-soft);
  color: var(--primary);
  font-size: 13px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.step-body { display: flex; flex-direction: column; gap: 1px; }
.step-body strong { font-size: 13.5px; }

.sample-compare { display: flex; align-items: center; gap: 10px; }
.sample-side { flex: 1; min-width: 0; text-align: center; }
.sample-poster {
  aspect-ratio: 3 / 2;
  border-radius: 12px;
  background: linear-gradient(145deg, #1d1637 0%, #6d5ad4 60%, #8b7ff0 100%);
  color: #fff;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  box-shadow: 0 6px 18px rgba(109, 90, 212, 0.3);
  transition: transform 300ms var(--ease-out), box-shadow 300ms var(--ease-out);
}
.sample-side:hover .sample-poster { transform: translateY(-3px) scale(1.02); box-shadow: 0 10px 26px rgba(109, 90, 212, 0.4); }
.poster-kicker { font-size: 8px; letter-spacing: 2px; opacity: 0.7; }
.poster-title { font-size: 18px; letter-spacing: 2px; }
.poster-date { font-size: 12px; opacity: 0.85; }
.poster-date.changed { color: #67e8f9; font-weight: 700; opacity: 1; }
.poster-foot { font-size: 8px; opacity: 0.6; }
.sample-label { display: block; font-size: 11px; color: var(--muted); margin-top: 6px; }
.sample-arrow { color: var(--primary); opacity: 0.6; display: grid; place-items: center; }
.sample-note { margin: 14px 0 0; }
</style>
