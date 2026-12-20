<script setup lang="ts">
/**
 * 历史作品：纯本机（localStorage）。原图与结果图压缩成 640px 缩略图保存，最多 30 条。
 */
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { downloadImage, resizeDataUrlTo } from '../lib/image'
import { fetchImageDataUrl } from '../lib/api'
import { clearHistory, loadHistory, removeHistoryItem, saveTask } from '../lib/store'
import { toast } from '../lib/toast'
import ConfirmModal from '../components/ConfirmModal.vue'
import ChangeLine from '../components/ChangeLine.vue'
import type { HistoryItem, TaskState } from '../lib/types'

const router = useRouter()
const items = ref<HistoryItem[]>(loadHistory())
const confirmingClear = ref(false)
const notice = ref('')

function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function download(item: HistoryItem) {
  const stamp = new Date(item.createdAt).toISOString().slice(0, 10).replace(/-/g, '')
  let source = item.resultDataUrl
  const width = item.imageWidth ?? 0
  const height = item.imageHeight ?? 0
  if (width > 0 && height > 0) {
    try {
      const dataUrl = source.startsWith('data:') ? source : await fetchImageDataUrl(source)
      source = await resizeDataUrlTo(dataUrl, width, height)
    } catch {
      /* 还原失败退回原始结果图 */
    }
  }
  void downloadImage(source, `text-edit-${stamp}.png`, fetchImageDataUrl)
  toast.success('已开始下载')
}

function reopen(item: HistoryItem) {
  const task: TaskState = {
    imageDataUrl: item.imageDataUrl,
    imageName: item.imageName,
    imageWidth: item.imageWidth ?? 0,
    imageHeight: item.imageHeight ?? 0,
    ocr: null,
    original: item.original,
    replacement: item.replacement,
    instruction: item.instruction,
    n: item.n,
    region: null,
    lastResult: null,
  }
  saveTask(task)
  notice.value = '已恢复原图与输入，正在重新识别文字（历史图为压缩版，建议重新上传原图以获得最佳效果）'
  toast.info('已恢复，开始重新识别')
  router.push('/edit')
}

function remove(item: HistoryItem) {
  removeHistoryItem(item.id)
  items.value = loadHistory()
  toast.info('已删除该条历史')
}

function clearAll() {
  clearHistory()
  items.value = []
  confirmingClear.value = false
  toast.success('历史已清空')
}
</script>

<template>
  <div class="page">
    <div class="nav-row">
      <router-link to="/" class="back-link">← 返回上传</router-link>
      <button v-if="items.length > 0" class="clear-link" type="button" @click="confirmingClear = true">
        清空本机历史
      </button>
    </div>

    <div v-if="notice" class="alert alert-info">{{ notice }}</div>

    <div v-if="items.length === 0" class="card empty">
      <h2>还没有本机历史</h2>
      <p class="hint">成功改字后的作品会保存在这台设备上（仅存本机，不上传服务器）。</p>
      <router-link to="/" class="btn btn-primary empty-cta">开始第一次改字</router-link>
    </div>
    <TransitionGroup v-else name="list" tag="div" class="gallery">
      <div v-for="item in items" :key="item.id" class="card history-item">
        <div class="item-head">
          <span class="time">{{ formatTime(item.createdAt) }}</span>
          <button class="delete-link" type="button" title="删除" @click="remove(item)">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
          </button>
        </div>
        <div class="compare">
          <div class="compare-side">
            <img :src="item.imageDataUrl" alt="原图" />
            <span>原图</span>
          </div>
          <div class="compare-arrow">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></svg>
          </div>
          <div class="compare-side">
            <img :src="item.resultDataUrl" alt="改后" />
            <span>改后</span>
          </div>
        </div>
        <ChangeLine :original="item.original" :replacement="item.replacement" />
        <div class="item-actions">
          <button class="btn btn-secondary" type="button" @click="download(item)">下载</button>
          <button class="btn btn-ghost" type="button" @click="reopen(item)">再次编辑</button>
        </div>
      </div>
    </TransitionGroup>
    <p v-if="items.length > 0" class="hint storage-note">本机历史最多保留 30 条；清除浏览器数据会一并删除。</p>

    <ConfirmModal
      v-if="confirmingClear"
      title="清空本机全部历史？"
      confirm-text="确认清空"
      danger
      @confirm="clearAll"
      @close="confirmingClear = false"
    >
      <p class="hint">只删除这台设备上保存的作品，操作不可恢复。</p>
    </ConfirmModal>
  </div>
</template>

<style scoped>
.nav-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.back-link, .clear-link { font-size: 13px; color: var(--primary); text-decoration: none; background: none; border: none; cursor: pointer; padding: 0; }
.clear-link { color: var(--danger); }

.empty { text-align: center; padding: 42px 20px; }
.empty h2 { font-size: 16px; margin: 0 0 8px; }
.empty .hint { max-width: 320px; margin: 0 auto; }
.empty-cta { margin-top: 18px; }

.gallery { display: grid; grid-template-columns: 1fr; gap: 14px; }
@media (min-width: 720px) { .gallery { grid-template-columns: repeat(2, 1fr); align-items: start; } }
.history-item { margin-bottom: 0; padding: 15px; }
.item-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px; }
.time { font-size: 12px; color: var(--muted); }
.compare { display: flex; align-items: center; gap: 8px; }
.compare-side { flex: 1; min-width: 0; text-align: center; }
.compare-side img {
  display: block; width: 100%; height: 110px; object-fit: cover;
  border-radius: 8px; background: var(--canvas-bg);
  transition: transform 260ms var(--ease-out);
}
.compare-side:hover img { transform: scale(1.03); }
.compare-side span { display: block; font-size: 11px; color: var(--muted); margin-top: 4px; }
.compare-arrow { color: var(--primary); opacity: 0.55; display: grid; place-items: center; }
.item-actions { display: flex; gap: 8px; margin-top: 12px; }
.item-actions .btn { flex: 1; min-height: 38px; font-size: 13px; }
.storage-note { text-align: center; margin: 18px 0 0; }
.delete-link { color: var(--muted); background: none; border: none; cursor: pointer; padding: 4px; }
.delete-link:hover { color: var(--danger); }

.list-enter-active, .list-leave-active { transition: all 320ms var(--ease-out); }
.list-enter-from { opacity: 0; transform: translateY(14px); }
.list-leave-to { opacity: 0; transform: scale(0.96); }
.list-move { transition: transform 320ms var(--ease-out); }
</style>