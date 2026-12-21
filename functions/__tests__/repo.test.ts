/**
 * /api/repo 星数代理判据：repo 参数严格校验、按 repo 分键缓存、GET-only、KV 命中不打上游、
 * 成功写新鲜+陈旧缓存、上游失败回退陈旧缓存、全失败返回 stars:null 不抛错、
 * FN_FETCH_FORBIDDEN 时回退 globalThis.fetch。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import repoHandler, { parseRepoParam, timeoutMs } from '../repo'

interface HttpResult {
  status: number
  body: { ok: boolean; stars?: number | null; cached?: boolean; error?: string }
}

function unwrap(res: unknown): HttpResult {
  return (res as { __adepHttp: HttpResult }).__adepHttp
}

function makeKv(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    async get(key: string) { return store.has(key) ? store.get(key)! : null },
    async put(key: string, value: string) { store.set(key, value) },
    async delete(key: string) { store.delete(key) },
    async list() { return [] },
  }
}

function makeCtx(opts: {
  method?: string
  query?: Record<string, string>
  kv?: ReturnType<typeof makeKv> | null
  fetchImpl?: (url: string) => Promise<unknown>
} = {}) {
  return {
    method: opts.method ?? 'GET',
    path: '/repo',
    query: opts.query ?? { repo: 'github.com/adep-top/image-text-edit-template' },
    headers: {},
    body: undefined,
    files: [],
    cloud: {
      ...(opts.kv === null ? {} : { kv: opts.kv ?? makeKv() }),
      fetch: opts.fetchImpl ?? (async () => { throw new Error('FN_FETCH_FORBIDDEN') }),
    },
    user: null,
  } as unknown as AdepContext
}

const okResp = (stars: number) => ({ ok: true, status: 200, text: async () => JSON.stringify({ stargazers_count: stars }) })
const SLUG = 'adep-top/image-text-edit-template'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('parseRepoParam', () => {
  it('接受 github.com/owner/repo 与 https 完整地址（含 .git / 尾部斜杠）', () => {
    expect(parseRepoParam('github.com/adep-top/image-text-edit-template')).toEqual({
      owner: 'adep-top', repo: 'image-text-edit-template',
    })
    expect(parseRepoParam('https://github.com/adep-top/image-text-edit-template.git/')).toEqual({
      owner: 'adep-top', repo: 'image-text-edit-template',
    })
    expect(parseRepoParam('http://www.github.com/foo/bar_2.0')).toEqual({ owner: 'foo', repo: 'bar_2.0' })
  })

  it('拒绝非 GitHub 主机、多余路径、凭据、穿越与非法仓库名', () => {
    for (const bad of [
      '', '   ', 'gitlab.com/foo/bar', 'github.com.evil.com/foo/bar', 'https://evil.com/github.com/foo/bar',
      'github.com/foo', 'github.com/foo/bar/baz', 'github.com/foo/../bar', 'github.com/foo/..',
      'javascript:alert(1)', 'github.com/foo/bar?x=1', 'github.com/foo/bar#x', 'github.com/-bad/bar',
      'api.github.com/repos/foo/bar', 'github.com/foo/bar%2Fbaz',
    ]) {
      expect(parseRepoParam(bad), bad).toBeNull()
    }
    expect(parseRepoParam(undefined)).toBeNull()
    expect(parseRepoParam(['github.com/foo/bar'])).toBeNull()
  })
})

describe('/api/repo', () => {
  it('超时预算单行导出且小于网关门限', () => {
    expect(timeoutMs).toBe(10000)
  })

  it('非 GET 返回 405', async () => {
    const res = unwrap(await repoHandler(makeCtx({ method: 'POST' })))
    expect(res.status).toBe(405)
    expect(res.body.error).toBe('METHOD_NOT_ALLOWED')
  })

  it('缺少或非法 repo 参数返回 400 INVALID_REPO，且不打上游', async () => {
    const fetchImpl = vi.fn()
    const missing = unwrap(await repoHandler(makeCtx({ query: {}, fetchImpl })))
    expect(missing.status).toBe(400)
    expect(missing.body.error).toBe('INVALID_REPO')
    const bad = unwrap(await repoHandler(makeCtx({ query: { repo: 'https://evil.com/a/b' }, fetchImpl })))
    expect(bad.status).toBe(400)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('KV 新鲜缓存命中（按 repo 分键）：直接返回且不调上游', async () => {
    const fetchImpl = vi.fn()
    const kv = makeKv({ [`repo:stars:v1:${SLUG}`]: '42' })
    const res = unwrap(await repoHandler(makeCtx({ kv, fetchImpl })))
    expect(res.body).toEqual({ ok: true, stars: 42, cached: true })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('上游成功：按请求 repo 查询并写入该 repo 的新鲜 6h + 陈旧 30 天缓存', async () => {
    const kv = makeKv()
    const seen: string[] = []
    const res = unwrap(await repoHandler(makeCtx({
      query: { repo: 'github.com/Other-Org/cool-repo' },
      kv,
      fetchImpl: async (url) => { seen.push(url); return okResp(7) },
    })))
    expect(res.body).toEqual({ ok: true, stars: 7 })
    expect(seen).toEqual(['https://api.github.com/repos/Other-Org/cool-repo'])
    expect(kv.store.get('repo:stars:v1:other-org/cool-repo')).toBe('7')
    expect(kv.store.get('repo:stars:stale:v1:other-org/cool-repo')).toBe('7')
  })

  it('不同 repo 缓存互不串用', async () => {
    const kv = makeKv({ [`repo:stars:v1:${SLUG}`]: '42' })
    const res = unwrap(await repoHandler(makeCtx({
      query: { repo: 'github.com/other-org/cool-repo' },
      kv,
      fetchImpl: async () => okResp(7),
    })))
    expect(res.body).toEqual({ ok: true, stars: 7 })
  })

  it('上游失败：回退该 repo 的陈旧缓存（stars 仍可用）', async () => {
    const kv = makeKv({ [`repo:stars:stale:v1:${SLUG}`]: '9' })
    const res = unwrap(await repoHandler(makeCtx({
      kv,
      fetchImpl: async () => ({ ok: false, status: 403, text: async () => '' }),
    })))
    expect(res.body).toEqual({ ok: true, stars: 9, cached: true })
  })

  it('上游与缓存都失败：返回 { ok:true, stars:null } 不抛错', async () => {
    const kv = makeKv()
    const res = unwrap(await repoHandler(makeCtx({
      kv,
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'not-json' }),
    })))
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ok: true, stars: null })
  })

  it('cloud.fetch 抛 FN_FETCH_FORBIDDEN 时回退 globalThis.fetch', async () => {
    const gf = vi.fn(async () => new Response(JSON.stringify({ stargazers_count: 5 }), { status: 200 }))
    vi.stubGlobal('fetch', gf)
    const res = unwrap(await repoHandler(makeCtx({
      kv: makeKv(),
      fetchImpl: async () => { throw new Error('FN_FETCH_FORBIDDEN') },
    })))
    expect(res.body).toEqual({ ok: true, stars: 5 })
    expect(gf).toHaveBeenCalledTimes(1)
  })
})