/**
 * 出图成功后写本机历史。抽成独立函数便于结果页/后续扩展复用同一份逻辑。
 * 失败一律吞掉：历史是增值能力，不该让已经成功的出图前功尽弃。
 */
import { shrinkDataUrl } from './image'
import { saveHistoryItem } from './store'
import type { EditResult, TaskState } from './types'

export async function archiveEditResult(task: TaskState, result: EditResult): Promise<void> {
  try {
    const firstImage = result.imageUrls[0] ?? result.images[0] ?? ''
    if (firstImage === '') return
    // 线上是对象存储直链（跨域 canvas 会污染，不能 toDataURL），直接存 URL；
    // 本地 data URL 才压成缩略图。
    const [sourceThumb, resultThumb] = await Promise.all([
      shrinkDataUrl(task.imageDataUrl, 640),
      firstImage.startsWith('data:') ? shrinkDataUrl(firstImage, 640) : Promise.resolve(firstImage),
    ])
    saveHistoryItem({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
      imageDataUrl: sourceThumb,
      resultDataUrl: resultThumb,
      imageWidth: task.imageWidth,
      imageHeight: task.imageHeight,
      imageName: task.imageName,
      original: task.original.trim(),
      replacement: task.replacement.trim(),
      instruction: task.instruction.trim(),
      n: task.n,
      seed: result.seed,
      elapsedMs: result.elapsedMs,
    })
  } catch {
    // 见文件头：历史写失败不影响主流程
  }
}
