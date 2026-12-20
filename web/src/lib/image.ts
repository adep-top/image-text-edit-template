/** 前端图片预处理：按最优比例换算发送尺寸（保证「服务端请求尺寸 == 发送尺寸 == 上游输出尺寸」），统一转 base64 data URL。 */

export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_EDGE = 1024
export const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

/**
 * 发送尺寸约束：必须与 functions/_shared/size.ts 的可行域一致（有交叉一致性测试钉住）。
 * 上游出图桥只接受每边 ≥512 且 32 对齐的尺寸（<512 会被钳回 512），耗时上界用
 * 「总像素 ≤1024²」约束——长边因此可到 2048，不再把长截图/宽幅硬钳成 2:1。
 */
export const SENT_ALIGN = 32
export const SENT_MIN_SIDE = 512
export const SENT_PIXEL_BUDGET = 1024 * 1024
export const SENT_MAX_SIDE = SENT_PIXEL_BUDGET / SENT_MIN_SIDE

export interface PreparedImage {
  dataUrl: string
  name: string
  width: number
  height: number
  /** 原始文件的真实像素尺寸（结果页把输出图还原到该尺寸，实现「输出 == 输入」）。 */
  originalWidth: number
  originalHeight: number
  /** 压缩后字节数（近似，由 base64 长度推导）。 */
  bytes: number
}

/**
 * 把原图尺寸换算成「发送给上游的尺寸」：在 { 32 对齐、每边 ≥512、总像素 ≤1024² }
 * 可行域内做最优比例搜索（与服务端 computeEditSize 恒等），
 * 消除旧实现「独立对齐 32 + 每边钳到 1024」造成的比例失真。
 */
export function snapToSendSize(width: number, height: number): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: SENT_MIN_SIDE, height: SENT_MIN_SIDE }
  }
  const desiredArea = Math.min(SENT_PIXEL_BUDGET, Math.max(SENT_MIN_SIDE * SENT_MIN_SIDE, width * height))
  let bestWidth = SENT_MIN_SIDE
  let bestHeight = SENT_MIN_SIDE
  let bestDiff: number | null = null
  let bestArea = SENT_MIN_SIDE * SENT_MIN_SIDE
  for (let w = SENT_MIN_SIDE; w <= SENT_MAX_SIDE; w += SENT_ALIGN) {
    const maxH = Math.min(SENT_MAX_SIDE, Math.floor(SENT_PIXEL_BUDGET / w / SENT_ALIGN) * SENT_ALIGN)
    for (let h = SENT_MIN_SIDE; h <= maxH; h += SENT_ALIGN) {
      const diff = Math.abs(w * height - h * width)
      const area = w * h
      if (bestDiff === null) {
        bestWidth = w
        bestHeight = h
        bestDiff = diff
        bestArea = area
        continue
      }
      const lhs = diff * bestHeight
      const rhs = bestDiff * h
      let better = false
      if (lhs < rhs) {
        better = true
      } else if (lhs === rhs) {
        const da = Math.abs(area - desiredArea)
        const db = Math.abs(bestArea - desiredArea)
        if (da < db || (da === db && area < bestArea)) better = true
      }
      if (better) {
        bestWidth = w
        bestHeight = h
        bestDiff = diff
        bestArea = area
      }
    }
  }
  return { width: bestWidth, height: bestHeight }
}

/** 校验文件类型与大小（前端门，服务端仍会二次校验）。 */
export function validateFile(file: File): string | null {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    return '仅支持 PNG / JPG / WEBP 格式'
  }
  if (file.size > MAX_FILE_BYTES) {
    return '图片超过 10MB，请先压缩'
  }
  if (file.size === 0) return '图片文件为空'
  return null
}

/** 读文件 → canvas 等比缩放并对齐 32 → JPEG/WebP data URL。 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const error = validateFile(file)
  if (error !== null) throw new Error(error)

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImage(objectUrl)
    const originalWidth = img.naturalWidth
    const originalHeight = img.naturalHeight
    // 发送尺寸 = 上游生效窗口内的 32 对齐值（服务端会原样请求、上游会原样输出）
    const sent = snapToSendSize(originalWidth, originalHeight)
    const width = sent.width
    const height = sent.height
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('浏览器不支持 Canvas，无法压缩图片')
    context.drawImage(img, 0, 0, width, height)
    // PNG 保留透明；其它统一 JPEG（体积更小）。webp 保留 webp 以免透明丢失。
    const outputType = file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg'
    const dataUrl = canvas.toDataURL(outputType, 0.88)
    return {
      dataUrl,
      name: file.name,
      width,
      height,
      originalWidth,
      originalHeight,
      bytes: Math.round((dataUrl.length * 3) / 4),
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/** 读 data URL 的像素尺寸（用于缺省时的还原目标兜底）。 */
export function measureDataUrl(dataUrl: string): Promise<{ width: number; height: number }> {
  return loadImage(dataUrl).then((img) => ({ width: img.naturalWidth, height: img.naturalHeight }))
}

/**
 * 把结果图（data URL）拉伸到目标尺寸并导出 PNG data URL —— 结果页的「尺寸还原」后处理。
 * 目标即原图的真实尺寸：上游输出与目标比例偏差 ≤ ~3%（32 对齐舍入），拉伸不可感知且零内容损失。
 * 尺寸已一致时原样返回（避免一次多余的重编码画质损失）。
 */
export async function resizeDataUrlTo(
  dataUrl: string,
  targetWidth: number,
  targetHeight: number
): Promise<string> {
  if (!Number.isInteger(targetWidth) || !Number.isInteger(targetHeight) || targetWidth <= 0 || targetHeight <= 0) {
    return dataUrl
  }
  const img = await loadImage(dataUrl)
  if (img.naturalWidth === targetWidth && img.naturalHeight === targetHeight) return dataUrl
  const canvas = document.createElement('canvas')
  canvas.width = targetWidth
  canvas.height = targetHeight
  const context = canvas.getContext('2d')
  if (context === null) return dataUrl
  context.drawImage(img, 0, 0, targetWidth, targetHeight)
  return canvas.toDataURL('image/png')
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败，请换一张图片'))
    img.src = url
  })
}

/** 把已有 data URL 压到指定长边（历史缩略图用，避免 localStorage 配额爆掉）。 */
export async function shrinkDataUrl(dataUrl: string, maxEdge = 640): Promise<string> {
  const img = await loadImage(dataUrl)
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight))
  const width = Math.max(1, Math.round(img.naturalWidth * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('浏览器不支持 Canvas，无法生成缩略图')
  context.drawImage(img, 0, 0, width, height)
  // 历史图统一 JPEG（无透明需求），体积最小；PNG 透明图会丢失透明，但预览可接受。
  return canvas.toDataURL('image/jpeg', 0.78)
}

/**
 * 结果导出格式辅助：把任意图片源（data URL / 平台直链）解析成 data URL，
 * 再按指定 MIME 重编码（PNG 保透明；JPEG/WEBP 用 q 质量）。
 * 解析失败抛错由调用方给用户提示。
 */
export async function resolveToDataUrl(
  source: string,
  fetchViaServer?: (url: string) => Promise<string>
): Promise<string> {
  if (source.startsWith('data:')) return source
  if (fetchViaServer !== undefined) {
    const viaServer = await fetchViaServer(source)
    if (viaServer.startsWith('data:image/')) return viaServer
  }
  const response = await fetch(source)
  if (!response.ok) throw new Error(`取图失败：HTTP ${response.status}`)
  const blob = await response.blob()
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(blob)
  })
}

export type ExportFormat = 'image/png' | 'image/jpeg' | 'image/webp'

/** data URL 重编码为指定格式（透明图转 JPEG 时白底填充避免变黑）。 */
export async function convertDataUrl(dataUrl: string, type: ExportFormat, quality = 0.92): Promise<string> {
  const img = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('浏览器不支持 Canvas，无法导出')
  if (type === 'image/jpeg') {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.drawImage(img, 0, 0)
  return canvas.toDataURL(type, quality)
}

export function extensionOf(type: ExportFormat): string {
  if (type === 'image/png') return 'png'
  if (type === 'image/webp') return 'webp'
  return 'jpg'
}

/** 触发浏览器下载（result 为 data URL）。 */
export function downloadDataUrl(dataUrl: string, filename: string): void {
  const anchor = document.createElement('a')
  anchor.href = dataUrl
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

/**
 * 下载结果图：data URL 直接下；平台直链先经同源 /api/download 取回 data URL，
 * 再走 <a download> 触发真下载。失败才降级新窗打开（用户可手动保存）。
 * @param fetchViaServer 注入的同源取图函数（api.fetchImageDataUrl）；缺省时直接 fetch（本地 dev）。
 */
export async function downloadImage(
  source: string,
  filename: string,
  fetchViaServer?: (url: string) => Promise<string>
): Promise<void> {
  if (source.startsWith('data:')) {
    downloadDataUrl(source, filename)
    return
  }
  let dataUrl = ''
  if (fetchViaServer !== undefined) {
    try {
      dataUrl = await fetchViaServer(source)
    } catch {
      // 服务端转发不可用（本地 dev / 配置缺失）：退回直连，仍失败则新窗兜底。
    }
  }
  if (dataUrl.startsWith('data:image/')) {
    downloadDataUrl(dataUrl, filename)
    return
  }
  try {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    try {
      downloadDataUrl(objectUrl, filename)
    } finally {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000)
    }
  } catch {
    window.open(source, '_blank', 'noopener')
  }
}
