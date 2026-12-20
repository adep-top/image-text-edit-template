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
      return {
        code: 'NETWORK_ERROR',
        message: err.message || '网络连接失败，请检查网络后重试',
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
 * 同源下载：服务端分片取回结果图并拼成 data URL，规避跨子域 CORS 限制。
 * 平台 bug：cloud.fetch 后返回大 body 会被网关置 null，故每次调用只回一片（≤24KB）。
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
  const chunks = [first.chunk]
  for (let part = 1; part < first.totalParts; part += 1) {
    const next = await call<Part>('download', { url, part }, 30_000)
    if (next.part !== part || typeof next.chunk !== 'string') {
      throw new Error('下载分片返回不连续')
    }
    chunks.push(next.chunk)
  }
  return `data:${first.mime};base64,${chunks.join('')}`
}
