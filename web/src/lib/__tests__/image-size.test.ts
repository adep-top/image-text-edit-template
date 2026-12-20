/**
 * Web 端发送尺寸对齐（lib/image.ts 的 snapToSendSize）与服务端
 * computeEditSize（functions/_shared/size.ts）的一致性判据。
 * 契约：snap 后的发送尺寸，服务端必须原样请求、上游原样输出，且宽高比与原图一致 ——
 * 任何一方漂移都会让「输出尺寸 == 输入尺寸」的后处理失去意义。
 */
import { describe, expect, it } from 'vitest'
import { snapToSendSize, SENT_ALIGN, SENT_MAX_SIDE, SENT_MIN_SIDE, SENT_PIXEL_BUDGET } from '../image'
import { computeEditSize } from '../../../../functions/_shared/size'

describe('snapToSendSize', () => {
  it('宽图保持宽幅比例（1920x1080 → 1024x576）', () => {
    expect(snapToSendSize(1920, 1080)).toEqual({ width: 1024, height: 576 })
    expect(snapToSendSize(1024, 576)).toEqual({ width: 1024, height: 576 })
  })

  it('过小图上采样到最短边 ≥512，保住宽高比（300x200 → 768x512）', () => {
    expect(snapToSendSize(300, 200)).toEqual({ width: 768, height: 512 })
    expect(snapToSendSize(8, 8)).toEqual({ width: 512, height: 512 })
  })

  it('最优比例搜索：长截图/宽幅不再被钳成 2:1（1080x2400 → 576x1280；1200x400 → 1536x512）', () => {
    expect(snapToSendSize(1080, 2400)).toEqual({ width: 576, height: 1280 })
    expect(snapToSendSize(1200, 400)).toEqual({ width: 1536, height: 512 })
    expect(snapToSendSize(4000, 1000)).toEqual({ width: 2048, height: 512 })
  })

  it('32 对齐不再引入明显比例漂移（744x916 → 832x1024，误差 <0.1%）', () => {
    expect(snapToSendSize(744, 916)).toEqual({ width: 832, height: 1024 })
    const { width, height } = snapToSendSize(744, 916)
    expect(Math.abs(width / height / (744 / 916) - 1)).toBeLessThan(0.005)
  })

  it('极端宽高比超出 4:1 时取预算内最接近比例（2048x256 → 2048x512）', () => {
    expect(snapToSendSize(2048, 256)).toEqual({ width: 2048, height: 512 })
    expect(snapToSendSize(256, 2048)).toEqual({ width: 512, height: 2048 })
  })

  it('非法尺寸回落 512x512', () => {
    expect(snapToSendSize(0, 100)).toEqual({ width: SENT_MIN_SIDE, height: SENT_MIN_SIDE })
    expect(snapToSendSize(Number.NaN, 100)).toEqual({ width: SENT_MIN_SIDE, height: SENT_MIN_SIDE })
  })

  it('与服务端 computeEditSize 恒等：snap 结果服务端会原样请求（不再漂移）', () => {
    const cases: Array<[number, number]> = [
      [1920, 1080], [1080, 1920], [744, 916], [300, 200], [8, 8],
      [1024, 576], [2000, 300], [300, 2000], [1024, 1024], [640, 480],
      [799, 600], [1200, 900], [4096, 2160], [1080, 2400], [1170, 2532],
      [1200, 400], [4000, 1000], [1000, 563], [1500, 1000],
    ]
    for (const [w, h] of cases) {
      const sent = snapToSendSize(w, h)
      expect(sent.width % SENT_ALIGN).toBe(0)
      expect(sent.height % SENT_ALIGN).toBe(0)
      expect(sent.width).toBeGreaterThanOrEqual(SENT_MIN_SIDE)
      expect(sent.height).toBeGreaterThanOrEqual(SENT_MIN_SIDE)
      expect(sent.width).toBeLessThanOrEqual(SENT_MAX_SIDE)
      expect(sent.height).toBeLessThanOrEqual(SENT_MAX_SIDE)
      expect(sent.width * sent.height).toBeLessThanOrEqual(SENT_PIXEL_BUDGET)
      expect(computeEditSize(sent.width, sent.height)).toBe(`${sent.width}x${sent.height}`)
    }
  })
})