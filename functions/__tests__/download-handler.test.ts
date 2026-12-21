/**
 * /api/download 处理器判据（评审 H3 二轮）：同实例内取图缓存 + 并发请求合并 + 失败不缓存 + 分片越界拒绝。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import downloadHandler, { CHUNK_BASE64_LENGTH, clearDownloadCache } from '../download'

const PID = '38f36ecc-d3b0-4d41-834a-fadf8822d8da'
const URL_A = `https://adep.top/api/v1/projects/${PID}/files/image-text-edit%2Fa.png`
const URL_B = `https://adep.top/api/v1/projects/${PID}/files/image-text-edit%2Fb.png`

const bytes = (n: number) => new Uint8Array(n).map((_, i) => i % 256)

function makeCtx(url: string, part: number, fetchImpl: () => Promise<unknown>) {
  return {
    method: 'POST',
    path: '/',
    query: {},
    headers: {},
    body: { url, part },
    files: [],
    cloud: { fetch: fetchImpl },
    env: { ADEP_PROJECT_ID: PID },
    user: null,
  } as never
}

function makeResponse(data: Uint8Array, mime = 'image/png') {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': mime },
    arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  }
}

function dataOf(res: unknown): { part: number; totalParts: number; chunk: string; mime: string; bytes: number } {
  const env = res as { __adepHttp?: { body?: { data?: unknown } }; data?: unknown }
  return (env.__adepHttp?.body?.data ?? env.data) as { part: number; totalParts: number; chunk: string; mime: string; bytes: number }
}

describe('/api/download 处理器：取图缓存', () => {
  beforeEach(() => clearDownloadCache())

  it('同一 URL 的多个分片只取图一次，拼接还原完整 base64', async () => {
    const raw = bytes(CHUNK_BASE64_LENGTH + 2000) // 跨 2 片
    let fetches = 0
    const fetchImpl = async () => {
      fetches += 1
      await new Promise((r) => setTimeout(r, 5))
      return makeResponse(raw)
    }
    // 并发两个分片：应合并到同一次取图
    const [p0, p1] = await Promise.all([
      downloadHandler(makeCtx(URL_A, 0, fetchImpl)),
      downloadHandler(makeCtx(URL_A, 1, fetchImpl)),
    ])
    const d0 = dataOf(p0)
    const d1 = dataOf(p1)
    expect(fetches).toBe(1)
    expect(d0.totalParts).toBe(2)
    expect(d1.part).toBe(1)
    expect(d0.chunk.length).toBe(CHUNK_BASE64_LENGTH)
    expect(d1.chunk.length).toBeGreaterThan(0)
    const decoded = Uint8Array.from(atob(d0.chunk + d1.chunk), (c) => c.charCodeAt(0))
    expect(Array.from(decoded)).toEqual(Array.from(raw))
    // 再取一次仍命中缓存
    await downloadHandler(makeCtx(URL_A, 0, fetchImpl))
    expect(fetches).toBe(1)
  })

  it('不同 URL 各自取图', async () => {
    let fetches = 0
    const fetchImpl = async () => { fetches += 1; return makeResponse(bytes(100)) }
    await downloadHandler(makeCtx(URL_A, 0, fetchImpl))
    await downloadHandler(makeCtx(URL_B, 0, fetchImpl))
    expect(fetches).toBe(2)
  })

  it('取图失败不进缓存：重试会重新调用 fetch', async () => {
    let fetches = 0
    const failing = async () => { fetches += 1; throw new Error('boom') }
    const first = await downloadHandler(makeCtx(URL_A, 0, failing))
    expect(fetches).toBe(1)
    expect((first as { __adepHttp?: { status?: number }; status?: number }).__adepHttp?.status ?? 500).toBe(500)
    const okFetch = async () => { fetches += 1; return makeResponse(bytes(100)) }
    const second = await downloadHandler(makeCtx(URL_A, 0, okFetch))
    expect(fetches).toBe(2)
    expect(dataOf(second).bytes).toBe(100)
  })

  it('分片序号越界 → 400 INVALID_PARAMS', async () => {
    const fetchImpl = async () => makeResponse(bytes(10))
    const res = (await downloadHandler(makeCtx(URL_A, 5, fetchImpl))) as { __adepHttp?: { status?: number; body?: { errorCode?: string } } }
    expect(res.__adepHttp?.status).toBe(400)
    expect(res.__adepHttp?.body?.errorCode).toBe('INVALID_PARAMS')
  })
})
