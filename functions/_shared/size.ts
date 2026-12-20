/**
 * 出图尺寸计算（PRD §5.3）：按原图比例派生上游 `size`，禁止硬编码正方形。
 *
 * 背景（2026-12-20 复盘）：旧实现把每条边独立「压到 ≤1024 → 对齐 32 → 钳到 [512,1024]」，
 * 导致两类比例失真：
 *   1) 独立对齐 32 的舍入误差（如 1000x563 → 992x576，比例偏 3%）；
 *   2) 比例超出 1:2~2:1 的图（手机长截图 1080x2400、横幅 1200x400）被硬钳成 2:1，
 *      比例偏 8%~50%+。
 * 现改为在「每边 ≥512、32 对齐、总像素 ≤1024²」的可行域内做**最优比例搜索**：
 * 选宽高比与原图最接近的组合，误差相同时取像素数最接近目标面积的组合。
 * 总像素 ≤1024² 保证耗时有上界（1024² ≈ 43s，落在浏览器请求超时内安全），
 * 因此长边可以突破 1024（最高 2048，如 1080x2400 → 576x1280 = 0.74MP，比例误差 0%）。
 * 2026-12-20 实测：桥对 1536x512 请求原样输出 1536x512（43.9s），确认长边 >1024 可用。
 */

/**
 * 宽高对齐步长 32：上游出图桥实测会把请求边向上取整到 32 的倍数
 * （2026-12-02 探针：请求 784x944 → 输出 800x960）。
 */
export const SIZE_ALIGN = 32

/** 最短边下限：上游出图桥实测会把 <512 的边钳回 512（2026-12-02 探针：432x768→512x768）。 */
export const SIZE_MIN_SIDE = 512

/**
 * 像素预算（≡ 耗时上界）：实测耗时不随像素数线性增长，1024²≈43s 是已验证的耗时上界；
 * 以「总像素 ≤ 1024²」替代旧实现的「每边 ≤1024」，既保住耗时有界，又不再扭曲长图/宽幅比例。
 */
export const SIZE_PIXEL_BUDGET = 1024 * 1024

/** 单边最长上限：由像素预算与最短边推导（2048），等价于支持 1:4 ~ 4:1 的完整比例范围。 */
export const SIZE_MAX_SIDE = SIZE_PIXEL_BUDGET / SIZE_MIN_SIDE

export interface ImageDimensions {
  width: number
  height: number
}

/**
 * 从 data URL 的 base64 前缀解析图片真实像素尺寸（PNG / JPEG / WebP 头部）。
 * 只解码头部所需的 base64 前缀（JPEG SOF 可能排在较大 EXIF 段之后，取 64KB 前缀），
 * 解析失败返回 null（调用方回落 '512x512'，不 fail loud 阻断出图）。
 */
export function readImageDimensions(mime: string, base64: string): ImageDimensions | null {
  try {
    const prefix = base64.slice(0, 64 * 1024)
    const binary = atob(prefix)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    if (mime === 'image/png') return parsePngSize(bytes)
    if (mime === 'image/jpeg') return parseJpegSize(bytes)
    if (mime === 'image/webp') return parseWebpSize(bytes)
    return null
  } catch {
    return null
  }
}

function u32be(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! * 0x1000000 + bytes[offset + 1]! * 0x10000 + bytes[offset + 2]! * 0x100 + bytes[offset + 3]!
}

function u16be(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! * 0x100 + bytes[offset + 1]!
}

function u16le(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! + bytes[offset + 1]! * 0x100
}

function parsePngSize(bytes: Uint8Array): ImageDimensions | null {
  // 签名 8 字节 + IHDR 块长(4) + 'IHDR'(4)，宽高在 16..24（大端）
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== signature[i]) return null
  }
  if (bytes.length < 24) return null
  const width = u32be(bytes, 16)
  const height = u32be(bytes, 20)
  if (width === 0 || height === 0) return null
  return { width, height }
}

function parseJpegSize(bytes: Uint8Array): ImageDimensions | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = bytes[offset + 1]!
    // SOF0~SOF15 中剔除 DHT(C4)、JPG(C8)、DAC(CC) 即为帧头段
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof) {
      const height = u16be(bytes, offset + 5)
      const width = u16be(bytes, offset + 7)
      if (width === 0 || height === 0) return null
      return { width, height }
    }
    // 独立标记（TEM/DNL/Restart）无长度字段，其余带 2 字节段长
    const standalone = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xd8
    if (standalone) {
      offset += 2
    } else {
      offset += 2 + u16be(bytes, offset + 2)
    }
  }
  return null
}

function parseWebpSize(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 24) return null
  const riff = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)
  const webp = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!)
  if (riff !== 'RIFF' || webp !== 'WEBP') return null
  const chunk = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!)
  if (chunk === 'VP8X') {
    if (bytes.length < 30) return null
    // 画布尺寸：24..27 宽-1、27..30 高-1（各 24 位小端）
    const width = (bytes[24]! + bytes[25]! * 0x100 + bytes[26]! * 0x10000) + 1
    const height = (bytes[27]! + bytes[28]! * 0x100 + bytes[29]! * 0x10000) + 1
    return { width, height }
  }
  if (chunk === 'VP8 ') {
    if (bytes.length < 30) return null
    // 有损帧：payload 20 起帧标记 3 字节 + 起始码 9d 01 2a，26 起宽高（14 位小端）
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null
    const width = (u16le(bytes, 26) & 0x3fff) || 1
    const height = (u16le(bytes, 28) & 0x3fff) || 1
    return { width, height }
  }
  if (chunk === 'VP8L') {
    if (bytes.length < 25) return null
    // 无损帧：payload 20 起签名 0x2f，随后 14 位宽-1 与 14 位高-1 打包（小端位流）
    if (bytes[20] !== 0x2f) return null
    const packed = bytes[21]! + bytes[22]! * 0x100 + bytes[23]! * 0x10000 + bytes[24]! * 0x1000000
    const width = (packed & 0x3fff) + 1
    const height = ((packed >> 14) & 0x3fff) + 1
    return { width, height }
  }
  return null
}

/**
 * 在原图尺寸下，于可行域 `{ W,H 为 32 的倍数；W,H ≥ 512；W*H ≤ 1024² }` 内选出
 * 宽高比最接近原图的 `{width,height}`。比例误差用整数交叉相乘精确比较，
 * 误差并列时取面积最接近「目标面积」（原图面积钳在 [512², 1024²]）的组合，
 * 避免无谓放大/过度降分辨率。前端 web/src/lib/image.ts 的 snapToSendSize 与本函数逐值一致。
 */
export function snapEditDimensions(width: number, height: number): ImageDimensions {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: SIZE_MIN_SIDE, height: SIZE_MIN_SIDE }
  }
  const desiredArea = Math.min(SIZE_PIXEL_BUDGET, Math.max(SIZE_MIN_SIDE * SIZE_MIN_SIDE, width * height))
  let bestWidth = SIZE_MIN_SIDE
  let bestHeight = SIZE_MIN_SIDE
  let bestDiff: number | null = null
  let bestArea = SIZE_MIN_SIDE * SIZE_MIN_SIDE
  for (let w = SIZE_MIN_SIDE; w <= SIZE_MAX_SIDE; w += SIZE_ALIGN) {
    const maxH = Math.min(SIZE_MAX_SIDE, Math.floor(SIZE_PIXEL_BUDGET / w / SIZE_ALIGN) * SIZE_ALIGN)
    for (let h = SIZE_MIN_SIDE; h <= maxH; h += SIZE_ALIGN) {
      // 相对比例误差 ∝ |w*height - h*width| / h；比较误差时交叉乘 h 消去分母（整数精确比较）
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

/** 由原图尺寸派生上游 `size` 字符串（"宽x高"）。非法尺寸回落 '512x512'。 */
export function computeEditSize(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '512x512'
  }
  const dims = snapEditDimensions(width, height)
  return `${dims.width}x${dims.height}`
}

/** edit.ts 的 size 决策入口：解析失败回落 512x512（历史行为）。 */
export function resolveEditSize(mime: string, base64: string): string {
  const dims = readImageDimensions(mime, base64)
  return dims === null ? '512x512' : computeEditSize(dims.width, dims.height)
}