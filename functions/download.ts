/**
 * POST /api/download —— 同源转发平台文件直链，规避浏览器跨域下载限制。
 *
 * 背景：storage.getUrl 返回 adep.top 的项目文件端点，与站点 image-text-edit.adep.top
 * 跨子域且无 CORS 头，前端 fetch→blob 会被拦。本函数用服务端 cloud.fetch 取回图片，
 * 按分片回给前端拼装（同源），前端转 blob 触发真下载。
 *
 * ⚠️ 平台 bug（实测）：cloud.fetch + arrayBuffer 后，若函数返回的**总 body > 约 100KB**，
 * 网关把结果置 null（对照实验：无 fetch 的同尺寸响应正常；fetch 后只回小体也正常）。
 * 故每次调用只回一片（≤64KB），前端并发多次调用拼装；取图结果在同实例内缓存 2 分钟（见 loadImage）。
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
/**
 * 每片 base64 字符数：64KB。平台缺陷阈值约 100KB（含信封），64KB 留足余量；
 * 相比 24KB 把分片数从 ~30 降到 ~11，冷启动/冷缓存下首屏还原时间成倍缩短（评审 H3 三轮）。
 */
export const CHUNK_BASE64_LENGTH = 64 * 1024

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

interface CachedImage {
  mime: string
  base64: string
  bytes: number
}

/**
 * 服务端取图缓存（评审 H3 二轮）：一次改字结果约 0.5–1MB，切片下载要 20–40 次调用；
 * 每次调用都 cloud.fetch 整图（实测单片 0.3–9s，还偶发 504），串起来仍要 40s。
 * 在同一函数实例内把整图缓存 2 分钟（并合并并发中的同 URL 请求），后续分片直接从内存切片。
 */
const IMAGE_CACHE_TTL_MS = 120_000
const IMAGE_CACHE_MAX_URLS = 2
const imageCache = new Map<string, Promise<CachedImage>>()

/** 仅测试用：清空取图缓存。 */
export function clearDownloadCache(): void {
  imageCache.clear()
}

async function fetchImage(ctx: FetchLike, url: string): Promise<CachedImage> {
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
  return { mime: contentType, base64: bytesToBase64(new Uint8Array(buffer)), bytes: buffer.byteLength }
}

function loadImage(ctx: FetchLike, url: string): Promise<CachedImage> {
  const hit = imageCache.get(url)
  if (hit !== undefined) return hit
  const pending: Promise<CachedImage> = fetchImage(ctx, url).catch((err: unknown) => {
    // 失败不进缓存：下一次调用（前端重试）应重新取图
    if (imageCache.get(url) === pending) imageCache.delete(url)
    throw err
  })
  imageCache.set(url, pending)
  while (imageCache.size > IMAGE_CACHE_MAX_URLS) {
    const oldest = imageCache.keys().next().value
    if (oldest === undefined) break
    imageCache.delete(oldest)
  }
  setTimeout(() => {
    if (imageCache.get(url) === pending) imageCache.delete(url)
  }, IMAGE_CACHE_TTL_MS)
  return pending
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

    const image = await loadImage(ctx, url)
    const totalParts = Math.ceil(image.base64.length / CHUNK_BASE64_LENGTH)
    if (part >= totalParts) {
      throw new ApiError(ERR.BAD_PARAMS, 400, '分片序号超出范围')
    }
    // 只回一片：body 总量 ≤64KB，绕开 cloud.fetch 后大响应被置 null 的平台缺陷。
    return ok({
      part,
      totalParts,
      chunk: image.base64.slice(part * CHUNK_BASE64_LENGTH, (part + 1) * CHUNK_BASE64_LENGTH),
      mime: image.mime,
      bytes: image.bytes,
    })
  } catch (err) {
    return fail(normalizeError(err))
  }
}
