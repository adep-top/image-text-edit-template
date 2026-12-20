/**
 * 历史作品存储的判据：上限截断、坏数据隔离、删除、配额降级不破坏旧数据。
 * localStorage 用内存 mock，避免依赖浏览器环境。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HISTORY_LIMIT, loadHistory, removeHistoryItem, saveHistoryItem } from '../store'
import type { HistoryItem } from '../types'

const KEY = 'image-text-edit-template:history:v1'
const store = new Map<string, string>()
let failNextSets = 0

vi.stubGlobal('localStorage', {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (failNextSets > 0) {
      failNextSets -= 1
      throw new Error('QuotaExceededError')
    }
    store.set(key, value)
  },
  removeItem: (key: string) => {
    store.delete(key)
  },
})

function item(id: string): HistoryItem {
  return {
    id,
    createdAt: Date.now(),
    imageDataUrl: 'data:image/jpeg;base64,AAAA',
    resultDataUrl: 'data:image/jpeg;base64,BBBB',
    imageName: `${id}.png`,
    original: '旧文字',
    replacement: '新文字',
    instruction: '',
    n: 1,
    seed: null,
    elapsedMs: 1200,
  }
}

beforeEach(() => {
  store.clear()
  failNextSets = 0
})

describe('历史作品存储', () => {
  it('空态返回空列表', () => {
    expect(loadHistory()).toEqual([])
  })

  it('新作品排在前面，超过上限截断最旧项', () => {
    for (let i = 0; i < HISTORY_LIMIT + 3; i += 1) saveHistoryItem(item(`id-${i}`))
    const history = loadHistory()
    expect(history).toHaveLength(HISTORY_LIMIT)
    expect(history[0]?.id).toBe(`id-${HISTORY_LIMIT + 2}`)
    expect(history[history.length - 1]?.id).toBe('id-3')
  })

  it('坏数据整条丢弃，合法项仍可读', () => {
    store.set(KEY, JSON.stringify([item('ok'), { id: 'bad' }, null, item('ok2')]))
    expect(loadHistory().map((entry) => entry.id)).toEqual(['ok', 'ok2'])
  })

  it('非数组内容返回空列表', () => {
    store.set(KEY, JSON.stringify({ id: 'not-an-array' }))
    expect(loadHistory()).toEqual([])
  })

  it('删除指定项不影响其它作品', () => {
    saveHistoryItem(item('a'))
    saveHistoryItem(item('b'))
    saveHistoryItem(item('c'))
    removeHistoryItem('b')
    expect(loadHistory().map((entry) => entry.id)).toEqual(['c', 'a'])
  })

  it('配额一次不足时丢最旧项重试，新作品仍写入', () => {
    saveHistoryItem(item('a'))
    saveHistoryItem(item('b'))
    failNextSets = 1
    expect(saveHistoryItem(item('c'))).toBe(true)
    // [c,b,a] 一次写不下 → pop 掉最旧 a → [c,b] 写入成功
    expect(loadHistory().map((entry) => entry.id)).toEqual(['c', 'b'])
  })

  it('配额彻底不足时返回 false 且不破坏旧历史', () => {
    saveHistoryItem(item('a'))
    failNextSets = 99
    expect(saveHistoryItem(item('b'))).toBe(false)
    expect(loadHistory().map((entry) => entry.id)).toEqual(['a'])
  })
})