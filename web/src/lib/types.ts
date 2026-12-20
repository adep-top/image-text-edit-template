/** 前后端共享的 DTO 形状（与 functions/ 的响应契约对齐）。 */

/** 行级坐标：0-1000 归一化 [左,上,右,下]；OCR 模型不回坐标时 lines 为空。 */
export interface OcrLine {
  text: string
  box: [number, number, number, number]
}

export interface OcrResult {
  texts: string[]
  lines: OcrLine[]
  sensitive: boolean
  sensitiveReason: string | null
}

/** 画布框选区域：4 角点 0-1000 归一化（左上/右上/右下/左下）。 */
export interface QuadRegion {
  points: [[number, number], [number, number], [number, number], [number, number]]
}

export interface EditResult {
  /** 本地 dev 回 data URL；线上回空数组（大 body 会被平台容器结果行截断）。 */
  images: string[]
  /** 线上回平台文件存储直链；本地 dev 回空数组。 */
  imageUrls: string[]
  seed: number | null
  elapsedMs: number
}

/**
 * 任务状态：只存本机 localStorage，图片 data URL 较大（≤10MB base64），
 * 超出配额时降级为「仅保留元数据 + 提示重新上传」（MVP 边界）。
 */
export interface TaskState {
  imageDataUrl: string
  imageName: string
  /** 原始文件的真实像素尺寸（结果页据此把输出图还原成「输出尺寸 == 输入尺寸」）。 */
  imageWidth: number
  imageHeight: number
  ocr: OcrResult | null
  original: string
  replacement: string
  instruction: string
  n: number
  /** 画布框选区域；null = 全图模式。 */
  region: QuadRegion | null
  lastResult: EditResult | null
}

/**
 * 一条历史作品。原图与结果图都压到 640px JPEG（约 120KB/条），
 * 既能预览又能再次编辑；不存全尺寸图以免 localStorage 配额爆掉。
 */
export interface HistoryItem {
  id: string
  createdAt: number
  imageDataUrl: string
  resultDataUrl: string
  /** 原始文件展示尺寸（结果页/再编辑时还原输出比例；旧条目缺省为 0）。 */
  imageWidth?: number
  imageHeight?: number
  imageName: string
  original: string
  replacement: string
  instruction: string
  n: number
  seed: number | null
  elapsedMs: number
}
