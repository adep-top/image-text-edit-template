/**
 * POST /api/download —— 同源转发平台文件直链，规避浏览器跨域下载限制。
 *
 * 背景：storage.getUrl 返回 adep.top 的项目文件端点，与站点 image-text-edit.adep.top
 * 跨子域且无 CORS 头，前端 fetch→blob 会被拦。本函数用服务端 cloud.fetch 取回图片，
 * 按分片回给前端拼装（同源），前端转 blob 触发真下载。
 *
 * ⚠️ 平台 bug（实测）：cloud.fetch + arrayBuffer 后，若函数返回的**总 body > 约 100KB**，
 * 网关把结果置 null（对照实验：无 fetch 的同尺寸响应正常；fetch 后只回小体也正常）。
 * 故每次调用只回一片（≤24KB），前端多次调用拼装。每次调用会重新取图（约 0.3s）。
 *
 * 安全：URL 只许本项目平台文件端点（validateDownloadUrl），不做开放代理。
 */
import { readEnv } from './_shared/config'
import { validateDownloadUrl } from './_shared/download-url'
import { ApiError, ERR } from './_shared/errors'
import { ok, fail, normalizeError } from './_shared/response'

/** 允许的 MIME（与项目上传约束一致），防回传非图片内容。 */
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp'])
/** 回传上限：6MB（平台 RPC 帧上限 8MB，留余量）。 */
const MAX_DOWNLOAD_BYTES = 6 * 1024 * 1024
/** 每片 base64 字符数：24KB，远低于触发 null 的阈值。 */
export const CHUNK_BASE64_LENGTH = 24 * 1024

interface FetchLike {
  cloud: {
    fetch(url: string, init?: { method?: string }): Promise<{
      ok: boolean
      status: number
      statusText: string
      headers: Record<string, string>
      arrayBuffer(): Promise<ArrayBuffer>
    }>
  }
}

/** Uint8Array → base64（分块避免爆栈），不依赖 Buffer。 */
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

export default async (ctx: AdepContext & FetchLike) => {
  try {
    const body = (ctx.body ?? {}) as { url?: unknown; part?: unknown }
    const projectId = readEnv(ctx, 'ADEP_PROJECT_ID')
    const url = validateDownloadUrl(body.url, projectId)
    const part = body.part === undefined ? 0 : Number(body.part)
    if (!Number.isInteger(part) || part < 0 || part > 1000) {
      throw new ApiError(ERR.BAD_PARAMS, 400, '分片序号不合法')
    }

    const response = await ctx.cloud.fetch(url, { method: 'GET' })
    if (!response.ok) {
      throw new ApiError(
        ERR.UPSTREAM_ERROR,
        response.status >= 500 ? 502 : 404,
        `结果图读取失败（${response.status}）`
      )
    }
    const contentType = (response.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
    if (!ALLOWED_MIME.has(contentType)) {
      throw new ApiError(ERR.UPSTREAM_ERROR, 502, '结果图格式不支持')
    }
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_DOWNLOAD_BYTES) {
      throw new ApiError(ERR.UPSTREAM_ERROR, 502, '结果图大小异常')
    }
    const base64 = bytesToBase64(new Uint8Array(buffer))
    const totalParts = Math.ceil(base64.length / CHUNK_BASE64_LENGTH)
    if (part >= totalParts) {
      throw new ApiError(ERR.BAD_PARAMS, 400, '分片序号超出范围')
    }
    // 只回一片：body 总量 ≤24KB，绕开 cloud.fetch 后大响应被置 null 的平台缺陷。
    return ok({
      part,
      totalParts,
      chunk: base64.slice(part * CHUNK_BASE64_LENGTH, (part + 1) * CHUNK_BASE64_LENGTH),
      mime: contentType,
      bytes: buffer.byteLength,
    })
  } catch (err) {
    return fail(normalizeError(err))
  }
}
