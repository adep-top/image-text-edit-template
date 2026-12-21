/**
 * 云函数调用封装。
 * ⚠️ SDK 默认超时 30s，出图实测约 44s ⇒ edit 必须显式 180s。
 * 前端不持有任何上游 URL / 令牌。
 *
 * ⚠️ 平台云函数返回的是信封 `{ code, data, message }`，而 @adep/client 只 JSON.parse
 * 后原样返回、不拆信封。所有响应必须经 `unwrapEnvelope` 拆包——否则 OCR 拿不到
 * texts、出图拿不到 imageUrls、下载拿不到 mime（详见 envelope.ts）。
 */
import { invokeFunction, FunctionInvokeError, FunctionTimeoutError } from '@adep/client'
import { ApiBusinessError, unwrapEnvelope } from './envelope'
import type { EditResult, OcrResult, QuadRegion } from './types'

const OCR_TIMEOUT_MS = 60_000
const EDIT_TIMEOUT_MS = 180_000

/** 从服务端错误信封中提取稳定错误码与可读文案。 */
export interface ApiFailure {
  code: string
  message: string
  status: number
}

export function toApiFailure(err: unknown): ApiFailure {
  // 业务错误（HTTP 200 但信封 code≠0，或拆包后判定失败）
  if (err instanceof ApiBusinessError) {
    return { code: err.code, message: err.message, status: 0 }
  }
  if (err instanceof FunctionInvokeError) {
    // SDK 约定：status===0 表示网络层失败（fetch throw，无响应可解析），
    // 与「服务端明确报错」区分开——前者提示查网络，后者按错误码分流。
    if (err.status === 0) {
      // 不透传浏览器原生的英文报错（如 "Failed to fetch"），统一给可读中文（评审 M4）
      return {
        code: 'NETWORK_ERROR',
        message: '网络连接失败，请检查网络后重试',
        status: 0,
      }
    }
    const body = err.body as
      | { errorCode?: string; message?: string; code?: number; data?: { errorCode?: string; message?: string } }
      | undefined
    // 非 2xx 时错误体也可能裹在信封里（平台网关转发函数错误信封）
    const inner = body?.data
    return {
      code: body?.errorCode ?? inner?.errorCode ?? 'FUNCTION_ERROR',
      message: body?.message ?? inner?.message ?? `请求失败（HTTP ${err.status}）`,
      status: err.status,
    }
  }
  // 客户端主动超时（AbortController 到点）：与「网络断了」区分开，给可操作的文案
  if (err instanceof FunctionTimeoutError) {
    return {
      code: 'UPSTREAM_TIMEOUT',
      message: 'AI 重绘超时，请重试；反复超时建议把候选数量降为 1',
      status: 504,
    }
  }
  return {
    code: 'NETWORK_ERROR',
    message: err instanceof Error ? err.message : '网络连接失败，请检查网络后重试',
    status: 0,
  }
}

/** 统一调用：拆信封 + 把任何异常归一为可读失败对象。 */
async function call<T>(name: string, args: unknown, timeoutMs: number): Promise<T> {
  const raw = await invokeFunction<unknown>(name, args, { timeoutMs })
  return unwrapEnvelope<T>(raw)
}

export async function recognize(image: string): Promise<OcrResult> {
  return call<OcrResult>('ocr', { image }, OCR_TIMEOUT_MS)
}

export async function editImage(input: {
  image: string
  original: string
  replacement: string
  instruction?: string
  n?: number
  imageSensitive?: boolean
  /** 画布框选区域；缺省 = 全图模式。 */
  region?: QuadRegion | null
  /** 原始文件展示尺寸（结果页还原输出比例用）。 */
  originalWidth?: number
  originalHeight?: number
}): Promise<EditResult> {
  const { region, ...rest } = input
  return call<EditResult>(
    'edit',
    region === null || region === undefined ? rest : { ...rest, region },
    EDIT_TIMEOUT_MS
  )
}

export async function health(): Promise<{ status: string }> {
  return call<{ status: string }>('health', {}, 10_000)
}

/**
 * 分片并发度 = 2（实测调优）：
 * 服务端整图缓存是「按函数实例」生效的；冷结果图并发 6 会同时打到 6 个冷实例，每个实例各自取图 5–8s，
 * 甚至触发网关 504（实测首轮 20.6s）。先拉 part 0 预热一个实例、其余并发 2 复用热实例，
 * 实测冷图 4–6s、热图 1.5s 内完成。
 */
export const DOWNLOAD_PART_CONCURRENCY = 2
/**
 * 单片最多尝试次数（共 4 次，退避 0.4/0.8/1.6s，覆盖约 3s）：
 * 平台网关偶发 504、文件存储偶发 502 抖动，多给几次重试避免「还原静默失败退回 32 对齐尺寸」。
 */
export const DOWNLOAD_PART_ATTEMPTS = 4

/**
 * 同源下载：服务端分片取回结果图并拼成 data URL，规避跨子域 CORS 限制。
 * 平台 bug：cloud.fetch 后返回大 body 会被网关置 null，故每次调用只回一片（≤64KB）。
 * 2026-12-21 评审 H3：改为并发拉取（保序拼装 + 单片失败重试 1 次），结果页尺寸还原从 >30s 降到数秒。
 */
export async function fetchImageDataUrl(url: string): Promise<string> {
  interface Part {
    part: number
    totalParts: number
    chunk: string
    mime: string
    bytes: number
  }
  const first = await call<Part>('download', { url, part: 0 }, 30_000)
  if (!first.mime?.startsWith('image/') || first.totalParts < 1 || first.totalParts > 1000) {
    throw new Error('下载服务返回了非法图片数据')
  }
  const total = first.totalParts
  const chunks: string[] = new Array<string>(total)
  chunks[0] = first.chunk
  let nextPart = 1

  async function fetchPart(part: number): Promise<void> {
    let lastError: unknown
    for (let attempt = 0; attempt < DOWNLOAD_PART_ATTEMPTS; attempt += 1) {
      try {
        const res = await call<Part>('download', { url, part }, 30_000)
        if (res.part !== part || typeof res.chunk !== 'string') {
          throw new Error('下载分片返回不连续')
        }
        chunks[part] = res.chunk
        return
      } catch (err) {
        lastError = err
        // 指数退避后再试，避开网关瞬时 504 / 存储 502 抖动 / 实例切换
        if (attempt < DOWNLOAD_PART_ATTEMPTS - 1) {
          await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt))
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error('下载分片失败')
  }

  async function worker(): Promise<void> {
    while (nextPart < total) {
      const part = nextPart
      nextPart += 1
      await fetchPart(part)
    }
  }

  const workerCount = Math.min(DOWNLOAD_PART_CONCURRENCY, Math.max(1, total - 1))
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  if (chunks.some((chunk) => typeof chunk !== 'string')) {
    throw new Error('下载分片不完整')
  }
  return `data:${first.mime};base64,${chunks.join('')}`
}

/**
 * 客户端单飞缓存（评审 H3 三轮）：同一结果 URL 的取图 90 秒内只做一次。
 * 结果页预览 / 导出 / 历史页下载复用同一个 Promise，不再重复拉全部分片。
 */
const IMAGE_DATA_URL_TTL_MS = 90_000
const IMAGE_DATA_URL_MAX_URLS = 2
const imageDataUrlCache = new Map<string, Promise<string>>()

/** 仅测试用：清空取图缓存。 */
export function clearImageDataUrlCache(): void {
  imageDataUrlCache.clear()
}

export function loadImageDataUrl(url: string): Promise<string> {
  const hit = imageDataUrlCache.get(url)
  if (hit !== undefined) return hit
  const pending: Promise<string> = fetchImageDataUrl(url).catch((err: unknown) => {
    // 失败不缓存：用户重试 / 页面重新进入时应重新取图
    if (imageDataUrlCache.get(url) === pending) imageDataUrlCache.delete(url)
    throw err
  })
  imageDataUrlCache.set(url, pending)
  while (imageDataUrlCache.size > IMAGE_DATA_URL_MAX_URLS) {
    const oldest = imageDataUrlCache.keys().next().value
    if (oldest === undefined) break
    imageDataUrlCache.delete(oldest)
  }
  setTimeout(() => {
    if (imageDataUrlCache.get(url) === pending) imageDataUrlCache.delete(url)
  }, IMAGE_DATA_URL_TTL_MS)
  return pending
}

/** 后台预热（不阻塞、不抛错）；只处理 http(s) 结果直链。 */
export function prefetchImageDataUrl(url: string): void {
  if (!url.startsWith('https://') && !url.startsWith('http://')) return
  void loadImageDataUrl(url).catch(() => {})
}
