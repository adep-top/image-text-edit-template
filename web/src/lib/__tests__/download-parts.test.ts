/**
 * 同源分片下载判据（评审 H3）：并发拉取、保序拼装、单片失败重试一次、乱序/缺片必须报错。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const invokeFunction = vi.fn()
vi.mock('@adep/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@adep/client')>()
  return { ...actual, invokeFunction: (...args: unknown[]) => invokeFunction(...args) }
})

import { DOWNLOAD_PART_CONCURRENCY, clearImageDataUrlCache, fetchImageDataUrl, loadImageDataUrl, prefetchImageDataUrl } from '../api'

function envelope(part: number, totalParts = 9) {
  return {
    code: 0,
    data: { part, totalParts, chunk: `c${part}`, mime: 'image/png', bytes: 2 },
    message: 'ok',
  }
}

describe('fetchImageDataUrl 分片下载', () => {
  beforeEach(() => {
    invokeFunction.mockReset()
  })

  it('并发拉取并严格按 part 顺序拼装', async () => {
    let inFlight = 0
    let maxInFlight = 0
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return envelope(args.part)
    })
    const dataUrl = await fetchImageDataUrl('https://cdn.example/result.png')
    expect(dataUrl).toBe('data:image/png;base64,c0c1c2c3c4c5c6c7c8')
    expect(maxInFlight).toBeGreaterThan(1)
    expect(maxInFlight).toBeLessThanOrEqual(DOWNLOAD_PART_CONCURRENCY)
    expect(invokeFunction).toHaveBeenCalledTimes(9)
  })

  it('单片临时失败（1 次）重试后仍能拼出完整图', async () => {
    const failedOnce = new Set<number>()
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => {
      if (args.part === 3 && !failedOnce.has(3)) {
        failedOnce.add(3)
        throw new Error('temporary')
      }
      return envelope(args.part)
    })
    await expect(fetchImageDataUrl('https://cdn.example/result.png')).resolves.toBe(
      'data:image/png;base64,c0c1c2c3c4c5c6c7c8'
    )
    expect(invokeFunction).toHaveBeenCalledTimes(10)
  })

  it('单片连续失败 3 次后第 4 次成功仍能拼出完整图（网关 504 / 存储 502 抖动场景）', async () => {
    let failures = 0
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => {
      if (args.part === 2 && failures < 3) { failures += 1; throw new Error('gateway 504') }
      return envelope(args.part)
    })
    await expect(fetchImageDataUrl('https://cdn.example/result.png')).resolves.toBe(
      'data:image/png;base64,c0c1c2c3c4c5c6c7c8'
    )
    expect(failures).toBe(3)
  })

  it('分片持续失败则整体报错，不返回缺失数据', async () => {
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => {
      if (args.part === 4) throw new Error('broken')
      return envelope(args.part)
    })
    await expect(fetchImageDataUrl('https://cdn.example/result.png')).rejects.toThrow('broken')
  })

  it('分片序号不连续时拒绝拼装', async () => {
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => ({
      code: 0,
      data: { part: args.part + 100, totalParts: 9, chunk: 'x', mime: 'image/png', bytes: 1 },
      message: 'ok',
    }))
    await expect(fetchImageDataUrl('https://cdn.example/result.png')).rejects.toThrow('不连续')
  })

  it('单分片（totalParts=1）直接返回', async () => {
    invokeFunction.mockImplementation(async () => envelope(0, 1))
    await expect(fetchImageDataUrl('https://cdn.example/small.png')).resolves.toBe(
      'data:image/png;base64,c0'
    )
  })
})

describe('loadImageDataUrl / prefetchImageDataUrl 单飞缓存（H3 三轮）', () => {
  beforeEach(() => {
    invokeFunction.mockReset()
    clearImageDataUrlCache()
  })

  it('同一 URL 并发与先后调用只拉取一次分片', async () => {
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => envelope(args.part, 3))
    const [a, b] = await Promise.all([
      loadImageDataUrl('https://cdn.example/one.png'),
      loadImageDataUrl('https://cdn.example/one.png'),
    ])
    const c = await loadImageDataUrl('https://cdn.example/one.png')
    expect(a).toBe('data:image/png;base64,c0c1c2')
    expect(b).toBe(a)
    expect(c).toBe(a)
    expect(invokeFunction).toHaveBeenCalledTimes(3)
  })

  it('失败不缓存：再次调用会重新拉取', async () => {
    invokeFunction.mockRejectedValueOnce(new Error('network'))
    await expect(loadImageDataUrl('https://cdn.example/two.png')).rejects.toThrow('network')
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => envelope(args.part, 2))
    await expect(loadImageDataUrl('https://cdn.example/two.png')).resolves.toBe('data:image/png;base64,c0c1')
  })

  it('单飞缓存至少保留 4 个结果图（n≤3 多候选时预热的后一张不会挤掉前一张）', async () => {
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => envelope(args.part, 1))
    const urls = ['https://cdn.example/a.png', 'https://cdn.example/b.png', 'https://cdn.example/c.png']
    for (const url of urls) prefetchImageDataUrl(url)
    for (const url of urls) await expect(loadImageDataUrl(url)).resolves.toBe('data:image/png;base64,c0')
    expect(invokeFunction).toHaveBeenCalledTimes(3)
  })

  it('prefetchImageDataUrl 后台预热后，结果页复用同一结果；data URL 不触发取图', async () => {
    invokeFunction.mockImplementation(async (_name: string, args: { part: number }) => envelope(args.part, 2))
    prefetchImageDataUrl('https://cdn.example/three.png')
    prefetchImageDataUrl('data:image/png;base64,xxx')
    await expect(loadImageDataUrl('https://cdn.example/three.png')).resolves.toBe('data:image/png;base64,c0c1')
    expect(invokeFunction).toHaveBeenCalledTimes(2)
  })
})
