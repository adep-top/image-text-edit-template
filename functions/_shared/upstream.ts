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
 * 读取上游错误体（可能为空/非 JSON），只用于识别错误类别，**绝不原样回传或写日志**。
 * 同步自主工程 171f930 的上游错误细分（简化版：模板无个人 AI 配置，文案面向部署者排查服务端 env）。
 */
async function readErrorSignal(response: { text(): Promise<string> }): Promise<string> {
  try {
    const raw = await response.text()
    if (raw === '') return ''
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const err = (parsed.error ?? {}) as Record<string, unknown>
      const parts = [
        parsed.code,
        parsed.type,
        parsed.message,
        err.code,
        err.type,
        err.message,
      ].filter((v): v is string => typeof v === 'string')
      return parts.join(' ').toLowerCase()
    } catch {
      return raw.slice(0, 600).toLowerCase()
    }
  } catch {
    return ''
  }
}

/** 上游错误体关键词 → 更具体的可排查错误（不回显原始错误体）。 */
function classifyUpstreamError(status: number, statusText: string, signal: string): ApiError {
  if (
    status === 401 ||
    status === 403 ||
    /invalid[_-]?api[_-]?key|incorrect api key|api key.*invalid|authentication_error|unauthorized|无效.*密钥|密钥无效/.test(signal)
  ) {
    return new ApiError(
      ERR.AI_CONFIG_INVALID,
      502,
      `AI 服务鉴权失败（HTTP ${status}）：API Key 无效或无权限，请检查服务端环境变量中的上游密钥`,
      { upstreamStatus: status }
    )
  }
  if (
    /insufficient[_-]?(quota|balance)|exceeded your current quota|arrearage|billing[_-]?(hard_limit|not_active)|freetieronly|allocationquota|account.*good standing|余额不足|欠费|额度不足|可用额度/.test(
      signal
    )
  ) {
    return new ApiError(
      ERR.AI_QUOTA_INSUFFICIENT,
      402,
      `AI 服务账户余额或额度不足（HTTP ${status}）：请到服务商控制台查看余额/额度`,
      { upstreamStatus: status }
    )
  }
  if (status === 400 || status === 404) {
    if (/model.*(not[ _-]?found|does not exist|not exist|unavailable|not found)|unknown model|invalid model|模型.*不存在|模型.*不可用/.test(signal)) {
      return new ApiError(
        ERR.AI_CONFIG_INVALID,
        502,
        `AI 服务模型不可用（HTTP ${status}）：请检查服务端环境变量中的模型名称`,
        { upstreamStatus: status }
      )
    }
  }
  if (status === 429 || /rate[ _-]?limit|throttl|too many requests|限流|请求过于频繁/.test(signal)) {
    return new ApiError(
      ERR.UPSTREAM_BUSY,
      429,
      `上游请求过于频繁或繁忙（HTTP ${status}），请稍后重试`,
      { upstreamStatus: status }
    )
  }
  return new ApiError(
    ERR.UPSTREAM_ERROR,
    status >= 500 ? 502 : 400,
    `上游服务返回 ${status} ${statusText}`.trim(),
    { upstreamStatus: status }
  )
}

/**
 * POST JSON 到上游，返回解析后的 JSON。
 * 429 退避：Retry-After 秒数 + 抖动，最多 2 次；额度用尽的 429 不重试；耗尽返回 UPSTREAM_BUSY。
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
    if (response.status === 429) {
      const signal = await readErrorSignal(response)
      // 429 也可能是服务商「额度用尽」，重试无意义：先判类别，再决定是否退避重试
      const quotaOnly = /insufficient[_-]?quota|exceeded your current quota|arrearage|freetieronly|allocationquota|余额不足|欠费|额度不足/.test(signal)
      if (quotaOnly) throw classifyUpstreamError(429, response.statusText, signal)
      if (attempt < MAX_RETRIES) {
        const waitMs = parseRetryAfter(response.headers['retry-after']) * 1000 + BASE_BACKOFF_MS
        await sleep(waitMs)
        continue
      }
      throw new ApiError(
        ERR.UPSTREAM_BUSY,
        429,
        '上游生成队列繁忙，请稍后重试',
        { attempts: attempt + 1 }
      )
    }
    if (!response.ok) {
      const signal = await readErrorSignal(response)
      throw classifyUpstreamError(response.status, response.statusText, signal)
    }
    try {
      return (await response.json()) as T
    } catch {
      throw new ApiError(ERR.UPSTREAM_ERROR, 502, '上游响应不是合法 JSON')
    }
  }
}
