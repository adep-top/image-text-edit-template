/** 业务错误码（稳定字段，前端按 code 分流；文案可变但码不变）。 */
export const ERR = {
  BAD_PARAMS: 'INVALID_PARAMS',
  BAD_IMAGE: 'INVALID_IMAGE',
  CONFIG_MISSING: 'CONFIG_MISSING',
  /** 上游鉴权失败 / 模型不可用（检查服务端环境变量中的密钥与模型名）。 */
  AI_CONFIG_INVALID: 'AI_CONFIG_INVALID',
  /** 上游账户余额或额度不足（检查服务商控制台余额/额度）。 */
  AI_QUOTA_INSUFFICIENT: 'AI_QUOTA_INSUFFICIENT',
  COMPLIANCE: 'COMPLIANCE_REJECTED',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  UPSTREAM_TIMEOUT: 'UPSTREAM_TIMEOUT',
  UPSTREAM_BUSY: 'UPSTREAM_BUSY',
  INTERNAL: 'INTERNAL_ERROR',
} as const

/** 带稳定码与 HTTP 状态的业务错误。 */
export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly meta?: Readonly<Record<string, string | number>>

  constructor(
    code: string,
    status: number,
    message: string,
    meta?: Readonly<Record<string, string | number>>
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.meta = meta
  }
}