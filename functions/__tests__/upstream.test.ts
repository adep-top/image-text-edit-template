/**
 * 429 退避判据。
 * 必须真走到重试分支：mock 用连续状态码序列，断言调用次数与 attempts。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../_shared/errors'
import { parseRetryAfter, postJson } from '../_shared/upstream'

interface FakeResponse {
  ok: boolean
  status: number
  statusText: string
  headers: Record<string, string>
  text(): Promise<string>
  json(): Promise<unknown>
}

/** 每次 fetch 按序返回 statuses[i]，越界则复用最后一个；bodyText 可选（用于错误分类测试）。 */
function fakeContext(
  statuses: number[],
  headers: Record<string, string> = {},
  bodyText: string = '{}'
) {
  let calls = 0
  const ctx = {
    cloud: {
      fetch: async (): Promise<FakeResponse> => {
        const status = statuses[Math.min(calls, statuses.length - 1)] ?? 200
        calls += 1
        return {
          ok: status >= 200 && status < 300,
          status,
          statusText:
            status === 401
              ? 'Unauthorized'
              : status === 402
                ? 'Payment Required'
                : status === 404
                  ? 'Not Found'
                  : status === 429
                    ? 'Too Many Requests'
                    : status === 500
                      ? 'Internal Error'
                      : 'OK',
          headers: { ...headers },
          text: async () => bodyText,
          json: async () => ({ accepted: true }),
        }
      },
    },
  }
  return { ctx, callCount: () => calls }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('parseRetryAfter', () => {
  it('缺省与非法值回落 1 秒', () => {
    expect(parseRetryAfter(undefined)).toBe(1)
    expect(parseRetryAfter('')).toBe(1)
    expect(parseRetryAfter('not-a-date')).toBe(1)
  })

  it('秒数解析并封顶 60 秒', () => {
    expect(parseRetryAfter('3')).toBe(3)
    expect(parseRetryAfter('0')).toBe(0)
    expect(parseRetryAfter('999')).toBe(60)
  })

  it('HTTP 日期按当前时间换算且封顶 60 秒', () => {
    const soon = new Date(Date.now() + 4000).toUTCString()
    const value = parseRetryAfter(soon)
    expect(value).toBeGreaterThanOrEqual(3)
    expect(value).toBeLessThanOrEqual(5)
    expect(parseRetryAfter(new Date(Date.now() + 999_000).toUTCString())).toBe(60)
  })
})

describe('postJson 429 退避', () => {
  it('连续两次 429 后重试成功，共发 3 次请求', async () => {
    vi.useFakeTimers()
    const { ctx, callCount } = fakeContext([429, 429, 200], { 'retry-after': '0' })
    const pending = postJson<{ accepted: boolean }>(ctx, 'http://upstream.test/v1', { a: 1 })
    await vi.runAllTimersAsync()
    await expect(pending).resolves.toEqual({ accepted: true })
    expect(callCount()).toBe(3)
  })

  it('重试耗尽抛 UPSTREAM_BUSY，meta.attempts 为 3', async () => {
    vi.useFakeTimers()
    const { ctx, callCount } = fakeContext([429], { 'retry-after': '0' })
    const pending = postJson(ctx, 'http://upstream.test/v1', {}).catch((err: unknown) => err)
    await vi.runAllTimersAsync()
    const err = await pending
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe('UPSTREAM_BUSY')
    expect((err as ApiError).status).toBe(429)
    expect((err as ApiError).meta?.attempts).toBe(3)
    expect(callCount()).toBe(3)
  })

  it('非 429 错误不重试，一次即失败', async () => {
    const { ctx, callCount } = fakeContext([500])
    const err = await postJson(ctx, 'http://upstream.test/v1', {}).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe('UPSTREAM_ERROR')
    expect(callCount()).toBe(1)
  })

  it('429 后又 500，按上游错误返回且不继续重试', async () => {
    vi.useFakeTimers()
    const { ctx, callCount } = fakeContext([429, 500], { 'retry-after': '0' })
    const pending = postJson(ctx, 'http://upstream.test/v1', {}).catch((e: unknown) => e)
    await vi.runAllTimersAsync()
    const err = await pending
    expect((err as ApiError).code).toBe('UPSTREAM_ERROR')
    expect(callCount()).toBe(2)
  })
})

describe('上游错误细分（同步自主工程 171f930）', () => {
  it('401/403 鉴权失败 → AI_CONFIG_INVALID，不重试', async () => {
    const { ctx, callCount } = fakeContext([401], {}, '{"error":{"message":"Incorrect API key provided"}}')
    const err = await postJson(ctx, 'http://upstream.test/v1', {}).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe('AI_CONFIG_INVALID')
    expect((err as ApiError).status).toBe(502)
    expect((err as ApiError).message).toContain('鉴权失败')
    expect(callCount()).toBe(1)
  })

  it('余额/额度不足 → AI_QUOTA_INSUFFICIENT，不重试', async () => {
    const { ctx, callCount } = fakeContext([402], {}, '{"code":"Arrearage","message":"账户余额不足"}')
    const err = await postJson(ctx, 'http://upstream.test/v1', {}).catch((e: unknown) => e)
    expect((err as ApiError).code).toBe('AI_QUOTA_INSUFFICIENT')
    expect((err as ApiError).status).toBe(402)
    expect((err as ApiError).message).toContain('余额或额度不足')
    expect(callCount()).toBe(1)
  })

  it('429 额度用尽不重试，普通 429 才退避', async () => {
    const quota = fakeContext([429], {}, '{"error":{"code":"insufficient_quota"}}')
    const err = await postJson(quota.ctx, 'http://upstream.test/v1', {}).catch((e: unknown) => e)
    expect((err as ApiError).code).toBe('AI_QUOTA_INSUFFICIENT')
    expect(quota.callCount()).toBe(1)

    vi.useFakeTimers()
    const busy = fakeContext([429, 200], { 'retry-after': '0' }, '{"error":{"message":"rate limit exceeded"}}')
    const pending = postJson<{ accepted: boolean }>(busy.ctx, 'http://upstream.test/v1', {})
    await vi.runAllTimersAsync()
    await expect(pending).resolves.toEqual({ accepted: true })
    expect(busy.callCount()).toBe(2)
  })

  it('模型不存在 → AI_CONFIG_INVALID（提示检查模型名）', async () => {
    const { ctx } = fakeContext([404], {}, '{"error":{"message":"model not found"}}')
    const err = await postJson(ctx, 'http://upstream.test/v1', {}).catch((e: unknown) => e)
    expect((err as ApiError).code).toBe('AI_CONFIG_INVALID')
    expect((err as ApiError).message).toContain('模型不可用')
  })
})
