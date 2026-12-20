import { ApiError, ERR } from './errors'

/** 上游配置：ctx.env（线上注入）优先，process.env（本地 dev/serve）回落。 */
export interface UpstreamConfig {
  ocrBaseUrl: string
  ocrKey: string
  ocrModel: string
  editBaseUrl: string
  editKey: string
  editModel: string
}

type EnvSource = Readonly<Record<string, string>> | undefined

/** 读环境变量：ctx.env 优先，其次 process.env（本地 sim）。 */
export function readEnv(ctx: { env?: EnvSource }, key: string): string {
  const fromCtx = ctx.env?.[key]
  if (fromCtx !== undefined && fromCtx !== '') return fromCtx
  const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process
  const fromProc = proc?.env?.[key]
  return fromProc ?? ''
}

/** 去掉末尾斜杠，避免 `BASE_URL/v1/` 拼出 `//chat/completions`。 */
function trimBaseUrl(value: string): string {
  return value.replace(/\/+$/, '')
}

/**
 * 配置缺失即 fail loud（错误码 CONFIG_MISSING），不静默降级到错误地址。
 *
 * 两个上游都是 OpenAI 兼容接口（见 README「环境变量」）：
 * - OCR：`<IMAGE_OCR_BASE_URL>/chat/completions`（视觉模型读图）
 * - 出图：`<IMAGE_EDIT_BASE_URL>/responses`（Responses API 的图片生成/编辑）
 */
export function loadConfig(ctx: { env?: EnvSource }): UpstreamConfig {
  const cfg: UpstreamConfig = {
    ocrBaseUrl: trimBaseUrl(readEnv(ctx, 'IMAGE_OCR_BASE_URL')),
    ocrKey: readEnv(ctx, 'IMAGE_OCR_API_KEY'),
    ocrModel: readEnv(ctx, 'IMAGE_OCR_MODEL'),
    editBaseUrl: trimBaseUrl(readEnv(ctx, 'IMAGE_EDIT_BASE_URL')),
    editKey: readEnv(ctx, 'IMAGE_EDIT_API_KEY'),
    editModel: readEnv(ctx, 'IMAGE_EDIT_MODEL'),
  }
  const missing: string[] = []
  if (cfg.ocrBaseUrl === '') missing.push('IMAGE_OCR_BASE_URL')
  if (cfg.ocrKey === '') missing.push('IMAGE_OCR_API_KEY')
  if (cfg.ocrModel === '') missing.push('IMAGE_OCR_MODEL')
  if (cfg.editBaseUrl === '') missing.push('IMAGE_EDIT_BASE_URL')
  if (cfg.editModel === '') missing.push('IMAGE_EDIT_MODEL')
  if (missing.length > 0) {
    throw new ApiError(
      ERR.CONFIG_MISSING,
      500,
      `缺少上游配置：${missing.join('、')}（请在项目环境变量或 .env 中设置）`
    )
  }
  return cfg
}