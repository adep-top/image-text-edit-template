/** 出图实测约 44s；若平台有执行超时上限，请同步把上限配到 ≥180000ms（见 .env.example）。 */
export const timeoutMs = 180000

/**
 * POST /api/edit —— 同步改字出图。
 *
 * 请求：{ image, original, replacement, instruction?, n?, imageSensitive?,
 *        region?: { points: [[x,y]x4] }（0-1000 归一化四边形画布框选，可选）,
 *        originalWidth?, originalHeight?（原始文件像素尺寸，结果页据此还原输出比例） }
 * 响应：{ images: data:image/png;base64,...[], imageUrls: string[], size, seed, elapsedMs }
 *
 * 业务核心在 `_shared/edit-run.ts`：校验 → 合规门 → 尺寸 → 上游 → 落存储。
 * 合规门在调用上游之前执行：命中即 403 COMPLIANCE_REJECTED，不产生出图费用。
 */
export { base64ToBytes, extractImages, normalizeN } from './_shared/edit-run'
export type { EditPayload, EditRunResult } from './_shared/edit-run'
import { normalizeEditPayload, runEditJob } from './_shared/edit-run'
import { fail, normalizeError, ok } from './_shared/response'

export default async (ctx: AdepContext) => {
  const startedAt = Date.now()
  try {
    const payload = normalizeEditPayload(ctx.body)
    const result = await runEditJob(ctx, payload, { startedAt })
    return ok(result)
  } catch (err) {
    return fail(normalizeError(err))
  }
}