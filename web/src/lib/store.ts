/** 本机任务状态与历史作品（免登录，localStorage 保存）。 */
import type { HistoryItem, TaskState } from './types'

const KEY = 'image-text-edit-template:task:v1'
const HISTORY_KEY = 'image-text-edit-template:history:v1'
/** 本机历史上限：原图与结果图都压成 640px 缩略图，避免 localStorage 配额爆掉。 */
export const HISTORY_LIMIT = 30

const EMPTY: TaskState = {
  imageDataUrl: '',
  imageName: '',
  imageWidth: 0,
  imageHeight: 0,
  ocr: null,
  original: '',
  replacement: '',
  instruction: '',
  n: 1,
  region: null,
  lastResult: null,
}

/**
 * 读取任务状态，并**归一化**历史遗留/损坏数据：
 * - 旧版本任务缺 region 键 → 补 null（全图模式）
 * - ocr 存在但缺 texts/lines（非数组）→ 降级为空数组，避免模板读 .length 白屏
 * - ocr 非对象 → 置 null（重新识别）
 */
export function loadTask(): TaskState {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw === null) return { ...EMPTY }
    const parsed = JSON.parse(raw) as Partial<TaskState>
    const merged = { ...EMPTY, ...parsed }
    if (parsed.ocr !== null && parsed.ocr !== undefined) {
      const ocr = parsed.ocr as { texts?: unknown; lines?: unknown; sensitive?: unknown; sensitiveReason?: unknown }
      if (typeof ocr !== 'object') {
        merged.ocr = null
      } else {
        merged.ocr = {
          texts: Array.isArray(ocr.texts) ? ocr.texts : [],
          lines: Array.isArray(ocr.lines) ? ocr.lines : [],
          sensitive: !!ocr.sensitive,
          sensitiveReason: typeof ocr.sensitiveReason === 'string' ? ocr.sensitiveReason : null,
        }
      }
    }
    // 注意：ocr 为 null 表示「尚未识别」，必须保持 null（EditPage 靠它触发自动 OCR）；
    // 只有 ocr 存在但结构损坏时才降级为空结果。
    if (merged.ocr !== null && !Array.isArray(merged.ocr?.lines)) {
      merged.ocr = { texts: [], lines: [], sensitive: false, sensitiveReason: null }
    }
    return merged
  } catch {
    return { ...EMPTY }
  }
}

/** 配额不足时清掉图片但保留文字输入，避免整页白屏；返回是否完整写入。 */
export function saveTask(state: TaskState): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
    return true
  } catch {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...state, imageDataUrl: '', lastResult: null }))
    } catch {
      // 存储完全不可用时静默降级：本任务仍可在内存中继续
    }
    return false
  }
}

export function clearTask(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}

/** 历史列表：倒序（最新在前），坏数据整条丢弃不拖垮页面。 */
export function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is HistoryItem =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.createdAt === 'number' &&
        typeof item.imageDataUrl === 'string' &&
        typeof item.resultDataUrl === 'string'
    )
  } catch {
    return []
  }
}

/**
 * 追加历史（最新在前，最多 HISTORY_LIMIT 条）。
 * 配额不足时逐条丢弃最旧项重试；完全写不下则返回 false 且不破坏旧历史。
 */
export function saveHistoryItem(item: HistoryItem): boolean {
  const next = [item, ...loadHistory()].slice(0, HISTORY_LIMIT)
  while (next.length > 0) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
      return true
    } catch {
      next.pop()
    }
  }
  // 完全写不下时保留旧历史原样，绝不主动清空用户已有作品。
  return false
}

export function removeHistoryItem(id: string): void {
  const next = loadHistory().filter((item) => item.id !== id)
  try {
    if (next.length === 0) localStorage.removeItem(HISTORY_KEY)
    else localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY)
  } catch {
    // ignore
  }
}