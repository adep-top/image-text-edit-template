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

/** 归一上游 content（字符串 / 多模态数组）为纯文本。 */
function rawContentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'object' && part !== null && 'text' in part) {
          return String((part as { text?: unknown }).text ?? '')
        }
        return ''
      })
      .join('\n')
  }
  return ''
}

/**
 * 从 content 解析 OCR JSON。模型偶尔会：
 *  - 用 ```json 代码块包裹
 *  - 夹带说明文字
 *  - 漏掉 {"lines": ...} 外层，直接回一个对象数组
 * 三种形态都尽量还原，失败返回 null。
 */
function parseOcrJson(raw: string): unknown {
  const stripped = raw.replace(/```(?:json)?/gi, '').trim()
  const attempts: string[] = [stripped]
  const objStart = stripped.indexOf('{')
  const objEnd = stripped.lastIndexOf('}')
  if (objStart >= 0 && objEnd > objStart) attempts.push(stripped.slice(objStart, objEnd + 1))
  const arrStart = stripped.indexOf('[')
  const arrEnd = stripped.lastIndexOf(']')
  if (arrStart >= 0 && arrEnd > arrStart) attempts.push(stripped.slice(arrStart, arrEnd + 1))
  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate)
    } catch {
      // 继续尝试下一种边界
    }
  }
  return null
}

function entriesFromParsed(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed
  if (typeof parsed === 'object' && parsed !== null) {
    const holder = parsed as { lines?: unknown; texts?: unknown }
    if (Array.isArray(holder.lines)) return holder.lines
    if (Array.isArray(holder.texts)) return holder.texts
  }
  return []
}

/** 从上游 content 中提取逐行文字；容忍字符串 / 多模态数组 / JSON 数组三种形态。 */
export function extractTexts(content: unknown): string[] {
  const raw = rawContentText(content)
  const parsed = parseOcrJson(raw)
  if (parsed !== null) {
    const entries = entriesFromParsed(parsed)
    if (entries.length > 0) {
      const out = entries
        .map((entry) => {
          if (typeof entry === 'string') return entry.trim()
          if (typeof entry === 'object' && entry !== null && 'text' in entry) {
            return String((entry as { text?: unknown }).text ?? '').trim()
          }
          return ''
        })
        .filter((line) => line !== '')
      if (out.length > 0) return out
    }
  }
  // 非 JSON 响应（纯文本清单）：按行拆分并去列表序号。
  // 若 content 本身是解析失败的半截 JSON，退化为空列表，绝不把 JSON 碎片当文字展示。
  if (/^```|^[\[{]/.test(raw.trim())) return []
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
 * 从 content 提取行级 bbox：模型按要求回 JSON（可能被 ```json 包裹或夹带说明文字，
 * 也可能直接回对象数组），解析后统一整理；失败或畸形行静默丢弃，返回空数组
 * （前端降级为无坐标模式）。
 */
export function extractLines(content: unknown): OcrLine[] {
  const raw = rawContentText(content)
  const parsed = parseOcrJson(raw)
  if (parsed === null) return []
  const lines = entriesFromParsed(parsed)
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
