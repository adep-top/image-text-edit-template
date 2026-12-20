/**
 * 出图核心：校验 → 合规 → 尺寸 → 上游 → 落对象存储。
 * 不做 HTTP 包装（那是 edit.ts 的事），方便单测与复用。
 */
import { loadConfig } from './config'
import { assertCompliant } from './compliance'
import { ApiError, ERR } from './errors'
import { validateImageDataUrl } from './image'
import { buildEditPrompt } from './prompt'
import { normalizeRegion } from './region'
import type { QuadRegion } from './region'
import { resolveEditSize } from './size'
import { postJson } from './upstream'
import type { CloudLike } from './upstream'

interface EditImagePart {
  image_url?: { url?: string }
}
interface EditChoice {
  message?: { images?: EditImagePart[] }
}
interface EditOutputPart {
  type?: string
  /** Responses API 的 image_generation_call 输出：裸 base64（无 data: 前缀）或 data URL。 */
  result?: string
}
/**
 * 出图上游响应：正式形态是 Responses API（`output[].result`），
 * 兼容旧版 chat.completions 的 `choices[].message.images[]`（升级前的桥返回）。
 */
export interface EditUpstreamResponse {
  output?: EditOutputPart[]
  choices?: EditChoice[]
  seed?: number
  created?: number
  created_at?: number
}

/** 从上游响应提取图片 data URL 列表。 */
export function extractImages(response: EditUpstreamResponse): string[] {
  const fromResponses = (response.output ?? [])
    .filter((part) => part.type === undefined || part.type === 'image_generation_call')
    .map((part) => part.result ?? '')
    .filter((result) => result !== '')
    .map((result) => (result.startsWith('data:image/') ? result : `data:image/png;base64,${result}`))
  if (fromResponses.length > 0) return fromResponses
  const images = response.choices?.[0]?.message?.images ?? []
  return images
    .map((part) => part.image_url?.url ?? '')
    .filter((url) => url.startsWith('data:image/'))
}

/** 校验 n 取值（1~3），缺省 1。 */
export function normalizeN(value: unknown): number {
  if (value === undefined) return 1
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n) || n < 1 || n > 3) {
    throw new ApiError(ERR.BAD_PARAMS, 400, '候选数量 n 须为 1~3 的整数')
  }
  return n
}

/** 归一后的出图入参。 */
export interface EditPayload {
  image: string
  original: string
  replacement: string
  instruction: string
  n: number
  seed: number | null
  imageSensitive: boolean
  region: QuadRegion | null
  /**
   * 原始文件（用户看到的、已按 EXIF 方向归正的）像素尺寸。
   * 发送给上游的图已按 32 对齐重绘，尺寸/比例与原文件略有差异；客户端在结果页
   * 把输出图还原回原始尺寸时以此为准，保证「输出比例 == 原图比例」。
   */
  originalWidth: number | null
  originalHeight: number | null
}

export interface EditRunResult {
  images: string[]
  imageUrls: string[]
  size: string
  seed: number | null
  elapsedMs: number
}

/** 读取可选的「原始文件尺寸」：仅接受正整数且 ≤100000，缺失/非法一律归 null。 */
function readOriginalDim(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(n) && n > 0 && n <= 100000 ? n : null
}

/** 校验 + 归一 + **合规门**（合规必须在调用上游之前判掉，不产生出图费用）。 */
export function normalizeEditPayload(body: unknown): EditPayload {
  const raw = (body ?? {}) as Record<string, unknown>
  const original = typeof raw.original === 'string' ? raw.original.trim() : ''
  const replacement = typeof raw.replacement === 'string' ? raw.replacement.trim() : ''
  if (original === '' || replacement === '') {
    throw new ApiError(ERR.BAD_PARAMS, 400, '原文与新文字均不能为空')
  }
  if (original.length > 200 || replacement.length > 200) {
    throw new ApiError(ERR.BAD_PARAMS, 400, '原文与新文字须在 200 字以内')
  }
  const n = normalizeN(raw.n)
  const image = validateImageDataUrl(raw.image)
  const instruction = typeof raw.instruction === 'string' ? raw.instruction.slice(0, 500) : ''
  // 画布框选区域：畸形直接 400，不静默丢弃（静默会让「框选了却全图改」变成用户不可见的语义跳变）
  const region = normalizeRegion(raw.region)
  const imageSensitive = raw.imageSensitive === true
  const originalWidth = readOriginalDim(raw.originalWidth)
  const originalHeight = readOriginalDim(raw.originalHeight)
  // 宽高必须成对有效；缺任一视为未提供（旧客户端 / 非法输入不参与尺寸还原）
  const hasOriginalSize = originalWidth !== null && originalHeight !== null

  // 合规门：必须在任何出图请求之前
  assertCompliant({ original, replacement, instruction, imageSensitive })

  const seed = typeof raw.seed === 'number' && Number.isInteger(raw.seed) ? raw.seed : null

  return {
    image: `data:${image.mime};base64,${image.base64}`,
    original,
    replacement,
    instruction,
    n,
    seed,
    imageSensitive,
    region,
    originalWidth: hasOriginalSize ? originalWidth : null,
    originalHeight: hasOriginalSize ? originalHeight : null,
  }
}

/** 上游调用 + 结果落存储。`startedAt` 由调用方传入（用于计算耗时）。 */
export async function runEditJob(
  ctx: { env?: Readonly<Record<string, string>>; cloud?: unknown },
  payload: EditPayload,
  options: { startedAt?: number } = {}
): Promise<EditRunResult> {
  const startedAt = options.startedAt ?? Date.now()
  const image = validateImageDataUrl(payload.image)

  // 合规门在这里**再判一次**：这里是真正要向上游付费出图的那一步，规则收紧后不依赖上游校验
  assertCompliant({
    original: payload.original,
    replacement: payload.replacement,
    instruction: payload.instruction,
    imageSensitive: payload.imageSensitive,
  })

  const cfg = loadConfig(ctx)
  const seed = payload.seed ?? undefined

  // 尺寸随原图比例派生（解析失败回落 512x512）：固定正方形会把宽图压扁、丢失两侧内容。
  const size = resolveEditSize(image.mime, image.base64)

  // 走 /responses 而不是 /chat/completions：带参考图的图片编辑走 Responses API 的
  // `input_image` + `image_generation_call` 输出。若你的上游只有 chat 形态，
  // 可参考 `extractImages` 里兼容的 `choices[].message.images[]` 分支自行调整请求体。
  const response = await postJson<EditUpstreamResponse>(
    ctx as unknown as CloudLike,
    `${cfg.editBaseUrl}/responses`,
    {
      model: cfg.editModel,
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: buildEditPrompt({
                original: payload.original,
                replacement: payload.replacement,
                instruction: payload.instruction,
                region: payload.region,
              }),
            },
            { type: 'input_image', image_url: `data:${image.mime};base64,${image.base64}` },
          ],
        },
      ],
      size,
      n: payload.n,
      ...(seed === undefined ? {} : { seed }),
    },
    cfg.editKey === '' ? {} : { authorization: `Bearer ${cfg.editKey}` }
  )

  const images = extractImages(response)
  if (images.length === 0) {
    throw new ApiError(ERR.UPSTREAM_ERROR, 502, '上游未返回图片，请重试')
  }
  const resolvedSeed = response.seed ?? payload.seed ?? null

  // adep 平台：函数返回值 body 过大（实测 ~420KB base64 图）会被截断成 null。
  // 线上把 PNG 写入项目文件存储，只回小 URL；本地 dev 无 cloud.storage 时回落 data URL。
  const storage = (ctx as { cloud?: { storage?: AdepCloudStorage } }).cloud?.storage
  if (storage === undefined) {
    return { images, imageUrls: [], size, seed: resolvedSeed, elapsedMs: Date.now() - startedAt }
  }
  const imageUrls: string[] = []
  for (let index = 0; index < images.length; index += 1) {
    const dataUrl = images[index] ?? ''
    const mime = dataUrl.slice(dataUrl.indexOf(':') + 1, dataUrl.indexOf(';'))
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
    const bytes = base64ToBytes(base64)
    const path = `text-edit/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${index + 1}.png`
    await storage.upload(path, bytes, {
      contentType: mime === '' ? 'image/png' : mime,
      visibility: 'public',
    })
    imageUrls.push((await storage.getUrl(path)).url)
  }
  // 不回大 base64：线上结果图只给 URL，避免函数结果被截断成 null。
  return { images: [], imageUrls, size, seed: resolvedSeed, elapsedMs: Date.now() - startedAt }
}

/** data URL 的 base64 段 → Uint8Array（不依赖 Buffer / node 内置模块）。 */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export type { EditUpstreamResponse as EditChatResponse }