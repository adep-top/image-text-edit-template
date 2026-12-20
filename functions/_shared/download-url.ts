/**
 * /api/download 的 URL 白名单判定（纯函数，可单测）。
 *
 * 只允许回读「本项目在平台的文件端点」：https://adep.top/api/v1/projects/<projectId>/files/...
 * 理由：download 函数用 cloud.fetch 代替浏览器跨域取图，等于把「用户给的 URL」变成服务端出网；
 * 不钉死 host + 项目前缀就会变成开放代理（SSRF）。
 */
import { ApiError, ERR } from './errors'

/** 允许的平台主机（与 storage.getUrl 实际返回的 host 一致）。 */
export const ALLOWED_DOWNLOAD_HOSTS = ['adep.top'] as const
/** 项目 id 从文件 URL 路径中解析，格式为 /api/v1/projects/<id>/files/<path>。 */
const PROJECT_PREFIX = '/api/v1/projects/'
const FILES_SEGMENT = '/files/'

/**
 * 校验下载 URL 并返回规范化后的字符串；不合法抛 ApiError(400)。
 * 规则：https + host 精确匹配 + 路径命中本项目 + 无路径穿越 + 无凭据/userinfo。
 */
export function validateDownloadUrl(raw: unknown, projectId: string): string {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new ApiError(ERR.BAD_PARAMS, 400, '缺少下载 URL')
  }
  if (projectId === '') {
    throw new ApiError(ERR.CONFIG_MISSING, 500, '缺少项目配置，无法校验下载 URL')
  }

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new ApiError(ERR.BAD_PARAMS, 400, '下载 URL 格式不合法')
  }

  if (url.protocol !== 'https:') {
    throw new ApiError(ERR.BAD_PARAMS, 400, '下载 URL 必须使用 HTTPS')
  }
  if (!(ALLOWED_DOWNLOAD_HOSTS as readonly string[]).includes(url.hostname)) {
    throw new ApiError(ERR.BAD_PARAMS, 400, '下载 URL 主机不在允许范围内')
  }
  if (url.username !== '' || url.password !== '') {
    throw new ApiError(ERR.BAD_PARAMS, 400, '下载 URL 不允许包含凭据')
  }
  // 规范化路径：解码 %2f 后再判穿越，避免 %2e%2e 绕过。
  const normalized = decodeSafe(url.pathname).replaceAll(/%2f/gi, '/')
  if (normalized.includes('..')) {
    throw new ApiError(ERR.BAD_PARAMS, 400, '下载 URL 路径不合法')
  }
  const expected = `${PROJECT_PREFIX}${projectId}${FILES_SEGMENT}`
  if (!normalized.startsWith(expected) || normalized.length <= expected.length) {
    throw new ApiError(ERR.BAD_PARAMS, 400, '下载 URL 路径不属于本项目文件')
  }
  return url.toString()
}

/** 安全解码：畸形转义保留原串（交给后续路径判定拒绝），不抛异常。 */
function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
