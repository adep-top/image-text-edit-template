/**
 * 云函数响应信封拆包（关键：前端拿到的不是业务数据本身）。
 *
 * 平台云函数统一返回信封 `{ code, data, message }`（成功 code=0）；
 * 而 `@adep/client` 的 invokeFunction 只做 `JSON.parse(text)` 并**原样返回**，
 * 不替调用方拆信封。若前端直接当业务对象用：
 *   - OCR：`result.texts` 为 undefined → 页面显示「未识别到文字」；
 *   - 出图：`result.imageUrls` 为 undefined → 结果页无图可显示；
 *   - 下载：`part.mime` 为 undefined → 分片拼装直接失败。
 * 所以所有云函数响应都必须先经 `unwrapEnvelope` 拆包再交给业务层。
 *
 * 兼容两种形态（开发态 CLI 与生产网关都可能给出）：
 *   1. 已拆好的业务体：{ texts: [...] } / { imageUrls: [...] }（无 code 字段）
 *   2. 平台信封：{ code: 0, data: {...}, message } 或外层再裹一层 __adepHttp
 */

export interface EnvelopeBody {
  code?: number
  data?: unknown
  message?: string
  errorCode?: string
  meta?: Record<string, string | number>
}

/** 判断是否平台信封：有 code 字段且 data 存在即为信封。 */
function isEnvelope(value: unknown): value is EnvelopeBody {
  if (typeof value !== 'object' || value === null) return false
  const body = value as EnvelopeBody
  return typeof body.code === 'number' && 'data' in body
}

/** 剥掉可能存在的 __adepHttp 外层（部分宿主直接回信封对象而非 HTTP body）。 */
function stripHttpEnvelope(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const wrapper = (value as { __adepHttp?: { body?: unknown } }).__adepHttp
  if (wrapper !== undefined && wrapper !== null && typeof wrapper === 'object' && 'body' in wrapper) {
    return wrapper.body
  }
  return value
}

/**
 * 拆信封：成功返回业务数据，失败抛出带稳定错误码的 ApiBusinessError。
 * 传入已是业务体（无 code）时原样返回——开发态 CLI 有时已拆好。
 */
export function unwrapEnvelope<T>(raw: unknown): T {
  const value = stripHttpEnvelope(raw)
  if (!isEnvelope(value)) return value as T
  if (value.code === 0) return value.data as T
  throw new ApiBusinessError(
    value.errorCode ?? 'FUNCTION_ERROR',
    value.message ?? '请求失败，请稍后重试',
    typeof value.meta === 'object' && value.meta !== null ? value.meta : undefined
  )
}

/** 业务错误：与服务端错误码对齐，供前端按码分流提示。 */
export class ApiBusinessError extends Error {
  readonly code: string
  readonly meta?: Record<string, string | number>

  constructor(code: string, message: string, meta?: Record<string, string | number>) {
    super(message)
    this.name = 'ApiBusinessError'
    this.code = code
    this.meta = meta
  }
}
