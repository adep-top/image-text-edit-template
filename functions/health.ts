/**
 * GET /api/health —— 配置自检（不暴露令牌、不请求上游以免产生费用）。
 * 只检查环境变量是否齐备，部署后第一件事就是 curl 这个接口。
 */
import { readEnv } from './_shared/config'
import { fail, normalizeError, ok } from './_shared/response'

export default async (ctx: AdepContext) => {
  try {
    const checks = {
      ocrConfigured:
        readEnv(ctx, 'IMAGE_OCR_BASE_URL') !== '' &&
        readEnv(ctx, 'IMAGE_OCR_API_KEY') !== '' &&
        readEnv(ctx, 'IMAGE_OCR_MODEL') !== '',
      editConfigured:
        readEnv(ctx, 'IMAGE_EDIT_BASE_URL') !== '' && readEnv(ctx, 'IMAGE_EDIT_MODEL') !== '',
      fetchAllowlistConfigured: readEnv(ctx, 'FUNCTIONS_FETCH_ALLOWLIST') !== '',
    }
    return ok({
      status: checks.ocrConfigured && checks.editConfigured ? 'ready' : 'misconfigured',
      checks,
      serverTime: new Date().toISOString(),
    })
  } catch (err) {
    return fail(normalizeError(err))
  }
}