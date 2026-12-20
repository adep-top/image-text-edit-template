/**
 * OCR 核心：视觉模型读图 → 文字清单 + 行级坐标 + 敏感图判定。
 */
import { loadConfig } from './config'
import { detectSensitiveDocument } from './compliance'
import { validateImageDataUrl } from './image'
import { buildOcrPrompt } from './prompt'
import { postJson } from './upstream'
import type { CloudLike } from './upstream'

interface OcrChoice {
  message?: { content?: unknown }
}
interface ChatResponse {
  choices?: OcrChoice[]
}

/** 从上游 content 中提取逐行文字；容忍字符串 / 多模态数组两种形态。 */
export function extractTexts(content: unknown): string[] {
  let raw = ''
  if (typeof content === 'string') {
    raw = content
  } else if (Array.isArray(content)) {
    raw = content
      .map((part) => {
        if (typeof part === 'object' && part !== null && 'text' in part) {
          return String((part as { text?: unknown }).text ?? '')
        }
        return ''
      })
      .join('\n')
  }
  return raw
    .split('\n')
    .map((line) => line.trim().replace(/^(?:[-*•]|\d+[.、)]?)\s*/, ''))
    .filter((line) => line !== '')
}

/** 行级坐标：0-1000 归一化 [左,上,右,下]。 */
export interface OcrLine {
  text: string
  box: [number, number, number, number]
}

/**
 * 从 content 提取行级 bbox：模型按要求回 JSON（可能被 ```json 包裹或夹带说明文字），
 * 提取第一个 JSON 对象解析；失败或畸形行静默丢弃，返回空数组（前端降级为无坐标模式）。
 */
export function extractLines(content: unknown): OcrLine[] {
  let raw = ''
  if (typeof content === 'string') {
    raw = content
  } else if (Array.isArray(content)) {
    raw = content
      .map((part) => (typeof part === 'object' && part !== null && 'text' in part ? String((part as { text?: unknown }).text ?? '') : ''))
      .join('\n')
  }
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.slice(start, end + 1))
  } catch {
    return []
  }
  const lines = (parsed as { lines?: unknown }).lines
  if (!Array.isArray(lines)) return []
  const out: OcrLine[] = []
  for (const entry of lines) {
    if (typeof entry !== 'object' || entry === null) continue
    const text = String((entry as { text?: unknown }).text ?? '').trim()
    const box = (entry as { box?: unknown }).box
    if (text === '' || !Array.isArray(box) || box.length !== 4) continue
    const nums = box.map((v) => Number(v))
    if (nums.some((v) => !Number.isFinite(v))) continue
    const x1 = Math.min(nums[0], nums[2])
    const x2 = Math.max(nums[0], nums[2])
    const y1 = Math.min(nums[1], nums[3])
    const y2 = Math.max(nums[1], nums[3])
    out.push({ text, box: [x1, y1, x2, y2] })
  }
  return out
}

export interface OcrPayload {
  image: string
}

export interface OcrRunResult {
  texts: string[]
  lines: OcrLine[]
  sensitive: boolean
  sensitiveReason: string | null
}

/** 校验 + 归一 OCR 入参（作业表 payload_json 存这个形状）。 */
export function normalizeOcrPayload(body: unknown): OcrPayload {
  const raw = (body ?? {}) as Record<string, unknown>
  const image = validateImageDataUrl(raw.image)
  return { image: `data:${image.mime};base64,${image.base64}` }
}

export async function runOcrJob(
  ctx: { env?: Readonly<Record<string, string>>; cloud?: unknown },
  payload: OcrPayload
): Promise<OcrRunResult> {
  const image = validateImageDataUrl(payload.image)
  const cfg = loadConfig(ctx)

  const response = await postJson<ChatResponse>(
    ctx as unknown as CloudLike,
    `${cfg.ocrBaseUrl}/chat/completions`,
    {
      model: cfg.ocrModel,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: buildOcrPrompt() },
            { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } },
          ],
        },
      ],
      // qwen4 等推理模型会先烧一段思考 token（实测约 640），1200 会截断 JSON 正文
      max_tokens: 4096,
      // 关闭思考模式：OCR 只需直出 JSON 正文，省掉思考 token 让响应更快更稳
      chat_template_kwargs: { enable_thinking: false },
    },
    cfg.ocrKey === '' ? {} : { authorization: `Bearer ${cfg.ocrKey}` }
  )

  const content = response.choices?.[0]?.message?.content
  const lines = extractLines(content)
  // 模型按 JSON 回行级坐标时，texts 直接取 lines.text，避免整段 JSON 混进文字列表
  const texts = lines.length > 0 ? lines.map((line) => line.text) : extractTexts(content)
  const sensitivity = detectSensitiveDocument(texts)

  return {
    texts,
    lines,
    sensitive: sensitivity.sensitive,
    sensitiveReason: sensitivity.reason,
  }
}
