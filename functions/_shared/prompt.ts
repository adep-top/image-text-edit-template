/** 拼装改字提示词 —— 纯函数，便于单测。 */

import type { QuadRegion } from './region'
import { renderRegionForPrompt } from './region'

export interface EditPromptInput {
  original: string
  replacement: string
  instruction?: string
  /** 画布框选区域（0-1000 归一化四边形）；有区域时提示词只允许改框内。 */
  region?: QuadRegion | null
}

/**
 * 出图指令模板：把「只改这一处、其它不动」写成硬约束。
 * 有框选区域时第一句带坐标段（实测纯坐标提示词即可精准定位，
 * 2026-11-29 实验：坐标提示词与红框标记图两种方式均有效，取链路更简单的坐标方式）。
 * 用户补充要求为空时不留空行，避免模型读到悬空的第 4 条。
 */
export function buildEditPrompt(input: EditPromptInput): string {
  const regionText = input.region ? renderRegionForPrompt(input.region) : ''
  const target = input.region
    ? `图中区域 ${regionText}（归一化坐标 0-1000，[左,上,右,下]）内显示的文字「${input.original}」`
    : `图中显示的文字「${input.original}」`
  const lines = [
    '请对这张图片做精确的文字替换：把',
    `${target}改为「${input.replacement}」。`,
    '严格要求：',
  ]
  if (input.region) {
    lines.push(`1. 只修改指定区域内的目标文字，区域外的所有内容（包括其它文字）严禁改动；`)
  }
  lines.push(
    input.region ? '2. 保持原图的构图、背景、光影、色彩完全不变；' : '1. 保持原图的构图、背景、光影、色彩以及其它所有文字完全不变；',
    input.region ? '3. 新文字的位置、字体风格、字号、颜色尽量与原文字一致；' : '2. 新文字的位置、字体风格、字号、颜色尽量与原文字一致；',
    input.region ? '4. 不要添加、删除或改动除目标文字以外的任何内容；' : '3. 不要添加、删除或改动除目标文字以外的任何内容；',
  )
  const extra = (input.instruction ?? '').trim()
  if (extra !== '') lines.push(`${input.region ? 5 : 4}. 用户补充要求：${extra}`)
  return lines.join('\n')
}

/** 拼装 OCR 提示词：要求逐行原文 + 外接框坐标，不解释、不翻译、不补充。 */
export function buildOcrPrompt(): string {
  return [
    '请识别这张图片中显示的所有文字。',
    '对每一行文字，给出该行的外接矩形框坐标。',
    '严格按以下 JSON 格式输出，不要输出任何其它内容：',
    '{"lines":[{"text":"行文字","box":[x1,y1,x2,y2]}]}',
    '坐标为 0-1000 的归一化像素值，格式 [左,上,右,下]。',
    '不要翻译、不要解释、不要补充图片里没有的内容。',
  ].join('\n')
}
