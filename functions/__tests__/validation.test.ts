import { describe, expect, it } from 'vitest'
import { validateImageDataUrl } from '../_shared/image'
import { normalizeN } from '../edit'
import { extractLines, extractTexts } from '../ocr'
import { extractImages } from '../edit'
import { normalizeRegion } from '../_shared/region'
import { normalizeEditPayload } from '../_shared/edit-run'
import { parseRetryAfter } from '../_shared/upstream'
import { ApiError } from '../_shared/errors'

const PNG = `data:image/png;base64,${btoa('fake-png')}`

describe('参数校验', () => {
  it('接受合法 PNG data URL', () => {
    expect(validateImageDataUrl(PNG).mime).toBe('image/png')
  })

  it('拒绝 gif 与非 data URL', () => {
    expect(() => validateImageDataUrl('data:image/gif;base64,AAAA')).toThrowError(ApiError)
    expect(() => validateImageDataUrl('https://example.com/a.png')).toThrowError(ApiError)
  })

  it('候选数量只接受 1~3 的整数', () => {
    expect(normalizeN(undefined)).toBe(1)
    expect(normalizeN(3)).toBe(3)
    expect(() => normalizeN(0)).toThrowError(ApiError)
    expect(() => normalizeN(4)).toThrowError(ApiError)
    expect(() => normalizeN('two')).toThrowError(ApiError)
  })

  it('region 缺省为 null（全图模式），畸形 region 抛错不静默丢弃', () => {
    expect(normalizeRegion(undefined)).toBeNull()
    // 静默丢弃会让「框选了却全图改」成为用户不可见的语义跳变，必须 400
    expect(() => normalizeRegion({ points: 'bad' })).toThrowError(ApiError)
    expect(() => normalizeRegion({ points: [[0, 0], [100, 0], [100, 100]] })).toThrowError(ApiError)
    expect(() => normalizeRegion({ points: [[5, 5], [5000, 5], [5000, 500], [5, 500]] })).toThrowError(ApiError)
  })

  it('原始文件尺寸：成对正整数才保留（云端按它还原输出比例），缺一/非法归 null', () => {
    const base = { image: PNG, original: '旧', replacement: '新' }
    expect(normalizeEditPayload({ ...base, originalWidth: 1080, originalHeight: 2400 })).toMatchObject({
      originalWidth: 1080,
      originalHeight: 2400,
    })
    expect(normalizeEditPayload(base)).toMatchObject({ originalWidth: null, originalHeight: null })
    expect(normalizeEditPayload({ ...base, originalWidth: 1080 })).toMatchObject({ originalWidth: null, originalHeight: null })
    expect(normalizeEditPayload({ ...base, originalWidth: '1080', originalHeight: 2400 })).toMatchObject({
      originalWidth: 1080,
      originalHeight: 2400,
    })
    expect(normalizeEditPayload({ ...base, originalWidth: -1, originalHeight: 2400 })).toMatchObject({
      originalWidth: null,
      originalHeight: null,
    })
    expect(normalizeEditPayload({ ...base, originalWidth: 1.5, originalHeight: 2400 })).toMatchObject({
      originalWidth: null,
      originalHeight: null,
    })
  })
})

describe('上游响应解析', () => {
  it('OCR content 字符串按行拆分并去序号', () => {
    const texts = extractTexts('1. 第一行\n2 第二行\n- 第三行\n')
    expect(texts).toEqual(['第一行', '第二行', '第三行'])
  })

  it('extractLines 解析 JSON 行级坐标并归一 [x1,y1,x2,y2]', () => {
    const lines = extractLines('```json\n{"lines":[{"text":"HELLO","box":[483,142,122,311]},{"text":"W","box":[499,601,860,773]}]}\n```')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toEqual({ text: 'HELLO', box: [122, 142, 483, 311] })
    expect(lines[1]?.text).toBe('W')
  })

  it('extractLines 容忍夹带说明文字（取首个 JSON 对象）', () => {
    const lines = extractLines('识别结果如下：\n{"lines":[{"text":"A","box":[0,0,100,100]}]}\n以上。')
    expect(lines).toEqual([{ text: 'A', box: [0, 0, 100, 100] }])
  })

  it('extractLines 兼容模型直接回对象数组（无外层 lines 包裹）', () => {
    const content = '```json\n[{"text":"周末海边露营","box":[246,112,752,179]},{"text":"11月23日出发","box":[287,221,720,273]}]\n```'
    expect(extractLines(content)).toEqual([
      { text: '周末海边露营', box: [246, 112, 752, 179] },
      { text: '11月23日出发', box: [287, 221, 720, 273] },
    ])
    expect(extractTexts(content)).toEqual(['周末海边露营', '11月23日出发'])
  })

  it('extractTexts 对半截/畸形 JSON 返回空列表，不把 JSON 碎片当文字', () => {
    const broken = '```json\n[{"text":"周末海边露营","box":[246,112,752,179]},'
    expect(extractTexts(broken)).toEqual([])
    expect(extractTexts('{"lines":[{"text":"A"')).toEqual([])
  })

  it('extractLines 非法输入返回空数组（前端降级无坐标模式）', () => {
    expect(extractLines('没有 JSON')).toEqual([])
    expect(extractLines('{"lines":"bad"}')).toEqual([])
    expect(extractLines('{"lines":[{"text":"","box":[0,0,1,1]}]}')).toEqual([])
    expect(extractLines('{"lines":[{"text":"X","box":[0,0]}]}')).toEqual([])
    expect(extractLines('{"lines":[{"text":"X","box":[0,0,"a",1]}]}')).toEqual([])
  })

  it('旧 chat 形态只提取 data:image 开头的生成图', () => {
    const images = extractImages({
      choices: [{ message: { images: [{ image_url: { url: PNG } }, { image_url: { url: 'x' } }] } }],
    })
    expect(images).toEqual([PNG])
  })

  it('生成图为空时返回空数组（由调用方判死）', () => {
    expect(extractImages({ choices: [] })).toEqual([])
  })
})

describe('429 退避解析', () => {
  it('秒数与缺省值', () => {
    expect(parseRetryAfter('3')).toBe(3)
    expect(parseRetryAfter(undefined)).toBe(1)
    expect(parseRetryAfter('bad-date')).toBe(1)
  })

  it('上限 60 秒', () => {
    expect(parseRetryAfter('120')).toBe(60)
  })
})
