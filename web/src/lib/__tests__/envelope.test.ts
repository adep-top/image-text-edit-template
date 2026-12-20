/**
 * 响应信封拆包的判据（回归线上真实故障）。
 *
 * 背景：平台云函数返回 `{ code, data, message }`，而 @adep/client 只 JSON.parse 后
 * 原样返回、不拆信封。前端曾直接当业务对象用，导致：
 *   - OCR 拿不到 texts → 页面显示「未识别到文字」（实际服务端识别正常）；
 *   - 出图拿不到 imageUrls → 结果页无图，静默跳回编辑页。
 * 本文件锁死「拆包 + 业务错误转异常」两条契约。
 */
import { describe, expect, it } from 'vitest'
import { ApiBusinessError, unwrapEnvelope } from '../envelope'

describe('unwrapEnvelope', () => {
  it('拆平台信封：取 data 作为业务体', () => {
    const raw = { code: 0, data: { texts: ['no', 'VNC'], lines: [] }, message: 'ok' }
    const result = unwrapEnvelope<{ texts: string[] }>(raw)
    expect(result.texts).toEqual(['no', 'VNC'])
  })

  it('拆平台信封：出图结果能拿到 imageUrls', () => {
    const raw = { code: 0, data: { images: [], imageUrls: ['https://adep.top/x.png'], seed: null, elapsedMs: 31620 } }
    const result = unwrapEnvelope<{ imageUrls: string[] }>(raw)
    expect(result.imageUrls).toEqual(['https://adep.top/x.png'])
  })

  it('已是业务体时原样返回（开发态 CLI 已拆好）', () => {
    const raw = { texts: ['hello'], lines: [] }
    expect(unwrapEnvelope<{ texts: string[] }>(raw).texts).toEqual(['hello'])
  })

  it('剥掉外层 __adepHttp 再拆信封', () => {
    const raw = { __adepHttp: { status: 200, body: { code: 0, data: { texts: ['a'] }, message: 'ok' } } }
    expect(unwrapEnvelope<{ texts: string[] }>(raw).texts).toEqual(['a'])
  })

  it('业务失败抛 ApiBusinessError，并带稳定错误码与文案', () => {
    const raw = { code: 40400, data: null, message: '仅支持 PNG / JPG / WEBP 格式的 base64 图片', errorCode: 'INVALID_IMAGE' }
    expect(() => unwrapEnvelope(raw)).toThrowError(ApiBusinessError)
    try {
      unwrapEnvelope(raw)
    } catch (err) {
      const failure = err as ApiBusinessError
      expect(failure.code).toBe('INVALID_IMAGE')
      expect(failure.message).toBe('仅支持 PNG / JPG / WEBP 格式的 base64 图片')
    }
  })

  it('信封缺 errorCode 时兜底为 FUNCTION_ERROR', () => {
    const raw = { code: 50000, data: null, message: '服务内部错误' }
    try {
      unwrapEnvelope(raw)
      throw new Error('应当抛出')
    } catch (err) {
      expect((err as ApiBusinessError).code).toBe('FUNCTION_ERROR')
      expect((err as ApiBusinessError).message).toBe('服务内部错误')
    }
  })

  it('null / undefined 响应不炸，原样返回给上层判空', () => {
    expect(unwrapEnvelope(null)).toBeNull()
    expect(unwrapEnvelope(undefined)).toBeUndefined()
  })
})
