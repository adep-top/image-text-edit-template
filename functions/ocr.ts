/** 出图实测约 44s；生产执行超时上限须同步配 FUNCTIONS_EXEC_TIMEOUT_MAX_MS >= 180000。 */
export const timeoutMs = 180000

/**
 * POST /api/ocr —— 视觉模型读图，返回图中文字清单 + 行级坐标。
 * 请求：{ image: data:image/...;base64,... }
 * 响应：{ texts: string[], lines: {text,box}[], sensitive: boolean, sensitiveReason: string|null }
 *
 * 业务核心在 `_shared/ocr-run.ts`。OCR 只读、不产生出图费用，识别一张图约 4s。
 */
import { fail, normalizeError, ok } from './_shared/response'
import { normalizeOcrPayload, runOcrJob } from './_shared/ocr-run'

export { extractLines, extractTexts } from './_shared/ocr-run'
export type { OcrLine, OcrPayload, OcrRunResult } from './_shared/ocr-run'

export default async (ctx: AdepContext) => {
  try {
    const payload = normalizeOcrPayload(ctx.body)
    const result = await runOcrJob(ctx, payload)
    return ok(result)
  } catch (err) {
    return fail(normalizeError(err))
  }
}
