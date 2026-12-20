import { describe, expect, it } from 'vitest'
import { computeEditSize, readImageDimensions, resolveEditSize, SIZE_ALIGN, SIZE_MAX_SIDE, SIZE_MIN_SIDE, SIZE_PIXEL_BUDGET } from '../_shared/size'

function toBase64(bytes: number[]): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function u16be(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff]
}

function u16le(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff]
}

function u32be(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]
}

function pngFixture(width: number, height: number): string {
  return toBase64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...u32be(13), 0x49, 0x48, 0x44, 0x52, ...u32be(width), ...u32be(height), 8, 6, 0, 0, 0])
}

function jpegFixture(width: number, height: number): string {
  // SOI + APP0 + SOF0（高在前、宽在后）
  return toBase64([
    0xff, 0xd8,
    0xff, 0xe0, ...u16be(16), 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
    0xff, 0xc0, ...u16be(11), 8, ...u16be(height), ...u16be(width), 1, 0x11, 0, 0x22, 0,
  ])
}

function webpVp8Fixture(width: number, height: number): string {
  // RIFF + WEBP + 'VP8 ' 帧：帧标记 3 字节 + 起始码 9d 01 2a + 宽高（14 位小端）
  return toBase64([
    0x52, 0x49, 0x46, 0x46, ...u32be(64), 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x20, ...u32be(24), 0, 0, 0, 0x9d, 0x01, 0x2a,
    ...u16le(width & 0x3fff), ...u16le(height & 0x3fff),
  ])
}

function webpVp8lFixture(width: number, height: number): string {
  // RIFF + WEBP + 'VP8L'：签名 0x2f + 打包的 宽-1 / 高-1（各 14 位，小端位流）
  const packed = (width - 1) | ((height - 1) << 14)
  return toBase64([
    0x52, 0x49, 0x46, 0x46, ...u32be(32), 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x4c, ...u32be(16), 0x2f,
    packed & 0xff, (packed >> 8) & 0xff, (packed >> 16) & 0xff, (packed >> 24) & 0xff, 0, 0,
  ])
}

function webpVp8xFixture(width: number, height: number): string {
  // RIFF + WEBP + 'VP8X'：画布 宽-1 / 高-1 各 24 位小端
  return toBase64([
    0x52, 0x49, 0x46, 0x46, ...u32be(40), 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x58, ...u32be(16), 0, 0, 0, 0,
    (width - 1) & 0xff, ((width - 1) >> 8) & 0xff, ((width - 1) >> 16) & 0xff,
    (height - 1) & 0xff, ((height - 1) >> 8) & 0xff, ((height - 1) >> 16) & 0xff,
  ])
}

describe('readImageDimensions', () => {
  it('PNG 从 IHDR 读出真实宽高（宽图 1024x576）', () => {
    expect(readImageDimensions('image/png', pngFixture(1024, 576))).toEqual({ width: 1024, height: 576 })
  })

  it('JPEG 从 SOF 帧头读出宽高（容忍 APP 段在前）', () => {
    expect(readImageDimensions('image/jpeg', jpegFixture(800, 600))).toEqual({ width: 800, height: 600 })
  })

  it('WebP 有损 / 无损 / 扩展三种 chunk 都能读出宽高', () => {
    expect(readImageDimensions('image/webp', webpVp8Fixture(640, 360))).toEqual({ width: 640, height: 360 })
    expect(readImageDimensions('image/webp', webpVp8lFixture(512, 256))).toEqual({ width: 512, height: 256 })
    expect(readImageDimensions('image/webp', webpVp8xFixture(960, 720))).toEqual({ width: 960, height: 720 })
  })

  it('垃圾 base64 / 未知 mime / 非图片字节一律返回 null，不抛错', () => {
    expect(readImageDimensions('image/png', btoa('not-an-image'))).toBeNull()
    expect(readImageDimensions('image/webp', '!!!不是合法 base64!!!')).toBeNull()
    expect(readImageDimensions('image/gif', pngFixture(10, 10))).toBeNull()
  })

  it('PNG 签名对但尺寸为 0 返回 null', () => {
    expect(readImageDimensions('image/png', pngFixture(0, 576))).toBeNull()
  })
})

describe('computeEditSize', () => {
  it('宽图保持宽幅比例：16:9 完整保留为 1024x576，不再被压成正方形', () => {
    expect(computeEditSize(1024, 576)).toBe('1024x576')
    expect(computeEditSize(1920, 1080)).toBe('1024x576')
    expect(computeEditSize(576, 1024)).toBe('576x1024')
  })

  it('超长边先压到像素预算内再派生（4096x2160 → 1152x608，比例误差 <0.1%）', () => {
    expect(computeEditSize(4096, 2160)).toBe('1152x608')
  })

  it('长截图不再被钳成 2:1：1080x2400 → 576x1280（比例误差 0%）', () => {
    expect(computeEditSize(1080, 2400)).toBe('576x1280')
    expect(computeEditSize(1080, 2340)).toBe('576x1248')
    expect(computeEditSize(1170, 2532)).toBe('576x1248')
  })

  it('宽幅横幅可突破长边 1024（像素预算内）：1200x400 → 1536x512，4:1 → 2048x512', () => {
    expect(computeEditSize(1200, 400)).toBe('1536x512')
    expect(computeEditSize(4000, 1000)).toBe('2048x512')
  })

  it('32 对齐不再引入明显比例漂移（1000x563 → 1024x576；744x916 → 832x1024）', () => {
    expect(computeEditSize(1000, 563)).toBe('1024x576')
    expect(computeEditSize(744, 916)).toBe('832x1024')
    expect(computeEditSize(1000, 750)).toBe('1024x768')
  })

  it('极端宽高比在像素预算内取最接近比例（4:1 / 1:4 为可精确还原的上限）', () => {
    expect(computeEditSize(2048, 256)).toBe('2048x512')
    expect(computeEditSize(256, 2048)).toBe('512x2048')
    expect(computeEditSize(2000, 300)).toBe('2048x512')
  })

  it('正方形原图保持 512x512（历史行为不回归）', () => {
    expect(computeEditSize(512, 512)).toBe('512x512')
  })

  it('过小图不压成正方形：按比例选最小可行组合（200x100 → 1024x512，300x200 → 768x512）', () => {
    expect(computeEditSize(200, 100)).toBe('1024x512')
    expect(computeEditSize(8, 8)).toBe('512x512')
    expect(computeEditSize(300, 200)).toBe('768x512')
  })

  it('非法尺寸回落 512x512', () => {
    expect(computeEditSize(0, 100)).toBe('512x512')
    expect(computeEditSize(-10, 100)).toBe('512x512')
    expect(computeEditSize(Number.NaN, 100)).toBe('512x512')
  })

  it('任意合法输入都满足可行域：32 对齐、每边 ≥512、总像素 ≤预算、长边 ≤SIZE_MAX_SIDE', () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 2400], [1200, 400], [1024, 1024], [7, 3], [2048, 256], [640, 480]]) {
      const [sw, sh] = computeEditSize(w, h).split('x').map(Number)
      expect(sw % SIZE_ALIGN).toBe(0)
      expect(sh % SIZE_ALIGN).toBe(0)
      expect(sw).toBeGreaterThanOrEqual(SIZE_MIN_SIDE)
      expect(sh).toBeGreaterThanOrEqual(SIZE_MIN_SIDE)
      expect(sw).toBeLessThanOrEqual(SIZE_MAX_SIDE)
      expect(sh).toBeLessThanOrEqual(SIZE_MAX_SIDE)
      expect(sw * sh).toBeLessThanOrEqual(SIZE_PIXEL_BUDGET)
    }
  })

  it('比例在 1:4 ~ 4:1 内的常见尺寸，输出比例误差 ≤ ~2%', () => {
    const cases: Array<[number, number]> = [
      [1920, 1080], [1080, 1920], [1080, 2400], [1170, 2532], [1200, 400], [4000, 1000],
      [744, 916], [1000, 563], [1000, 750], [900, 600], [800, 500], [700, 500],
      [1284, 729], [4928, 3280], [1600, 900], [1080, 1350], [300, 200], [400, 300],
    ]
    for (const [w, h] of cases) {
      const [sw, sh] = computeEditSize(w, h).split('x').map(Number)
      const ratioError = Math.abs(sw / sh / (w / h) - 1)
      expect(ratioError, `${w}x${h} → ${sw}x${sh}`).toBeLessThanOrEqual(0.02)
    }
  })
})

describe('resolveEditSize', () => {
  it('能解析时按原图比例派生', () => {
    expect(resolveEditSize('image/png', pngFixture(1024, 576))).toBe('1024x576')
    expect(resolveEditSize('image/jpeg', jpegFixture(512, 512))).toBe('512x512')
    expect(resolveEditSize('image/png', pngFixture(1080, 2400))).toBe('576x1280')
  })

  it('解析失败回落 512x512（不阻断出图）', () => {
    expect(resolveEditSize('image/png', btoa('junk'))).toBe('512x512')
  })
})
