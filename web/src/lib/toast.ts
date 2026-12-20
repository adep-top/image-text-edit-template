/**
 * 轻量 toast 通知：单例响应式状态 + App.vue 里的 GlobalToasts 渲染。
 * 无第三方依赖；自动 2.6s 消失，支持手动关闭；最多同时 4 条。
 */
import { reactive } from 'vue'

export interface ToastItem {
  id: number
  type: 'success' | 'info' | 'error'
  text: string
}

export const toastState = reactive<{ items: ToastItem[] }>({ items: [] })

let seq = 0

function push(type: ToastItem['type'], text: string): number {
  const id = ++seq
  toastState.items.push({ id, type, text })
  if (toastState.items.length > 4) toastState.items.splice(0, 1)
  window.setTimeout(() => dismiss(id), 2600)
  return id
}

function dismiss(id: number) {
  const idx = toastState.items.findIndex((t) => t.id === id)
  if (idx !== -1) toastState.items.splice(idx, 1)
}

export const toast = {
  success: (text: string) => push('success', text),
  info: (text: string) => push('info', text),
  error: (text: string) => push('error', text),
  dismiss,
}