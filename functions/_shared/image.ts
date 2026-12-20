import { ApiError, ERR } from './errors'

/** 图片 data URL 上限：原图 ≤10MB（base64 膨胀约 4/3，留 14MB）。 */
export const MAX_IMAGE_DATA_URL_CHARS = 14 * 1024 * 1024

const DATA_URL_RE = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/

/** 校验 data URL 形态与体积；失败抛 INVALID_IMAGE。 */
export function validateImageDataUrl(value: unknown): { mime: string; base64: string } {
  if (typeof value !== 'string') {
    throw new ApiError(ERR.BAD_IMAGE, 400, '图片参数缺失或格式错误')
  }
  const matched = DATA_URL_RE.exec(value)
  if (matched === null) {
    throw new ApiError(ERR.BAD_IMAGE, 400, '仅支持 PNG / JPG / WEBP 格式的 base64 图片')
  }
  if (value.length > MAX_IMAGE_DATA_URL_CHARS) {
    throw new ApiError(ERR.BAD_IMAGE, 400, '图片过大，请压缩至 10MB 以内')
  }
  const [, mime, base64] = matched
  if (base64 === undefined || base64.length === 0) {
    throw new ApiError(ERR.BAD_IMAGE, 400, '图片内容为空')
  }
  return { mime: mime === 'image/jpg' ? 'image/jpeg' : mime, base64 }
}

/** 把 data URL 归一为上游要的完整 URL（保留原 data: 前缀）。 */
export function toImageUrl(value: string): string {
  return value
}
