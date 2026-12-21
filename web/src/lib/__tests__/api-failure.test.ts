/**
 * 失败归一的判据：任何异常都要变成「稳定错误码 + 可读文案 + 状态码」，
 * 否则前端无法分流提示（用户只会看到「不报错也没结果」的静默失败）。
 */
import { describe, expect, it } from 'vitest'
import { FunctionInvokeError, FunctionTimeoutError } from '@adep/client'
import { ApiBusinessError } from '../envelope'
import { toApiFailure } from '../api'

describe('toApiFailure', () => {
  it('业务错误：取稳定错误码与文案', () => {
    const failure = toApiFailure(new ApiBusinessError('COMPLIANCE_REJECTED', '不支持修改票据类内容'))
    expect(failure.code).toBe('COMPLIANCE_REJECTED')
    expect(failure.message).toBe('不支持修改票据类内容')
  })

  it('HTTP 错误：取 errorCode 与 message', () => {
    const failure = toApiFailure(new FunctionInvokeError(400, 'ocr', { errorCode: 'INVALID_IMAGE', message: '图片过大' }))
    expect(failure.code).toBe('INVALID_IMAGE')
    expect(failure.message).toBe('图片过大')
    expect(failure.status).toBe(400)
  })

  it('HTTP 错误：错误体裹在 data 里也能取到错误码', () => {
    const failure = toApiFailure(new FunctionInvokeError(403, 'edit', { data: { errorCode: 'COMPLIANCE_REJECTED', message: '命中红线' } }))
    expect(failure.code).toBe('COMPLIANCE_REJECTED')
    expect(failure.message).toBe('命中红线')
  })

  it('客户端超时：映射为 UPSTREAM_TIMEOUT（可重试），不伪装成网络错误', () => {
    const failure = toApiFailure(new FunctionTimeoutError('edit', 180000))
    expect(failure.code).toBe('UPSTREAM_TIMEOUT')
    expect(failure.status).toBe(504)
    expect(failure.message).toContain('重试')
  })

  it('网络层失败：映射为 NETWORK_ERROR，且不透传浏览器英文报错（评审 M4）', () => {
    const failure = toApiFailure(new FunctionInvokeError(0, 'edit', undefined, 'Failed to fetch'))
    expect(failure.code).toBe('NETWORK_ERROR')
    expect(failure.status).toBe(0)
    expect(failure.message).toBe('网络连接失败，请检查网络后重试')
  })

  it('未知异常兜底为 NETWORK_ERROR 且有文案', () => {
    const failure = toApiFailure(new Error('boom'))
    expect(failure.code).toBe('NETWORK_ERROR')
    expect(failure.message).toBe('boom')
  })
})
