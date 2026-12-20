/**
 * 沙箱受控 HTTP 封装：只用 ctx.cloud.fetch（body 仅字符串），JSON 收发。
 * 429 退避：Retry-After 秒数 + 抖动，最多 2 次；耗尽返回 UPSTREAM_BUSY。
 */
import { ApiError, ERR } from './errors'

const MAX_RETRIES = 2
const BASE_BACKOFF_MS = 1200

export interface CloudLike {
  cloud: {
    fetch(url: string, init?: {
      method?: string
      headers?: Record<string, string>
      body?: string
      signal?: AbortSignal
    }): Promise<{
      ok: boolean
      status: number
      statusText: string
      headers: Record<string, string>
      text(): Promise<string>
      json(): Promise<unknown>
    }>
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 解析 Retry-After（秒或 HTTP 日期）；非法值回落 1s。 */
export function parseRetryAfter(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 1
  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds, 60)
  const date = Date.parse(value)
  if (Number.isNaN(date)) return 1
  return Math.min(Math.max(0, Math.ceil((date - Date.now()) / 1000)), 60)
}

/**
 * POST JSON 到上游，返回解析后的 JSON。
 * @param extraHeaders 额外请求头（Bearer 等）
 */
export async function postJson<T>(
  ctx: CloudLike,
  url: string,
  payload: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  const headers = { 'content-type': 'application/json', ...extraHeaders }
  const body = JSON.stringify(payload)

  for (let attempt = 0; ; attempt++) {
    const response = await ctx.cloud.fetch(url, { method: 'POST', headers, body })
    if (response.status === 429 && attempt < MAX_RETRIES) {
      const waitMs = parseRetryAfter(response.headers['retry-after']) * 1000 + BASE_BACKOFF_MS
      await sleep(waitMs)
      continue
    }
    if (response.status === 429) {
      throw new ApiError(
        ERR.UPSTREAM_BUSY,
        429,
        '上游生成队列繁忙，请稍后重试',
        { attempts: attempt + 1 }
      )
    }
    if (!response.ok) {
      // 不回显上游原始错误体（可能含内部路径）；只保留状态码与简短类型
      throw new ApiError(
        ERR.UPSTREAM_ERROR,
        response.status >= 500 ? 502 : 400,
        `上游服务返回 ${response.status} ${response.statusText}`.trim(),
        { upstreamStatus: response.status }
      )
    }
    try {
      return (await response.json()) as T
    } catch {
      throw new ApiError(ERR.UPSTREAM_ERROR, 502, '上游响应不是合法 JSON')
    }
  }
}
