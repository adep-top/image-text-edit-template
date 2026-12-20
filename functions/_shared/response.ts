import { ApiError, ERR } from './errors'

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' }

/** 平台 HTTP 信封（与 @adep/runtime/response 同形，自包含避免生产容器无 npm 解析面）。 */
function envelope(body: unknown, status: number, extraHeaders: Record<string, string> = {}) {
  return {
    __adepHttp: {
      status,
      headers: { ...JSON_HEADERS, ...extraHeaders },
      body,
    },
  }
}

/** 成功：200 + `{ code: 0, data, message }`。 */
export function ok<T>(data: T, message = 'ok') {
  return envelope({ code: 0, data, message }, 200)
}

/**
 * 成功 + 自定义响应头。
 *
 * 用于需要自定义响应头（如缓存控制）的成功响应；`__adepHttp.headers` 会由平台网关原样透传。
 */
export function okWith<T>(
  data: T,
  init: { status?: number; headers?: Record<string, string>; message?: string } = {}
) {
  return envelope(
    { code: 0, data, message: init.message ?? 'ok' },
    init.status ?? 200,
    init.headers ?? {}
  )
}

/** 失败：`{ code, data: null, message, errorCode }`，HTTP 状态取 ApiError.status。 */
export function fail(err: ApiError) {
  return envelope(
    {
      code: err.status >= 500 ? 50000 : 40000 + err.status,
      data: null,
      message: err.message,
      errorCode: err.code,
      ...(err.meta === undefined ? {} : { meta: err.meta }),
    },
    err.status
  )
}

/** 把任意异常归一为 ApiError（不向上游泄漏原始错误体）。 */
export function normalizeError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  const message = err instanceof Error ? err.message : String(err)
  // FN_FETCH_* 是沙箱门错误码，转译为对外可读的业务错误，避免内部路径泄漏
  if (message.includes('FN_FETCH_FORBIDDEN')) {
    return new ApiError(ERR.UPSTREAM_ERROR, 502, '上游主机未加入出网白名单，请联系管理员配置')
  }
  if (message.includes('FN_FETCH_TIMEOUT') || message.includes('aborted')) {
    return new ApiError(ERR.UPSTREAM_TIMEOUT, 504, '上游响应超时，请稍后重试')
  }
  return new ApiError(ERR.INTERNAL, 500, '服务内部错误，请稍后重试')
}
