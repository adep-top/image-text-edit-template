/**
 * GET /api/repo?repo=github.com/<owner>/<repo> —— GitHub 星数代理（同源）。
 *
 * 浏览器不直连 api.github.com：匿名接口 60 次/时/IP，访客共享出口 IP 很容易 403 → 控制台报错、徽标消失。
 * 由本函数统一拉取 + 项目级 KV 缓存 6 小时，上游失败时回退上次缓存（最长 30 天），
 * 都拿不到返回 { ok: true, stars: null } 不抛错（前端静默隐藏数字，按钮照常可点）。
 *
 * 模板的 REPO_URL 可在 data.yml 里配置，因此本代理不写死仓库：
 * 按请求里的 repo 参数（严格校验 github.com/owner/repo，只允许 GitHub 公开仓库）查询，
 * 并按 repo 分键缓存（repo:stars:v1:<owner>/<repo>），不做开放代理。
 */
export const timeoutMs = 10000

const KV_FRESH_PREFIX = 'repo:stars:v1:'
const KV_STALE_PREFIX = 'repo:stars:stale:v1:'
const TTL_FRESH_S = 6 * 3600
const TTL_STALE_S = 30 * 24 * 3600

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/

type FetchInit = { method?: string; headers?: Record<string, string>; signal?: AbortSignal }

function jsonResponse(status: number, body: unknown) {
  return {
    __adepHttp: {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' },
      body,
    },
  }
}

export interface RepoRef {
  owner: string
  repo: string
}

/**
 * 解析并严格校验 repo 参数：只接受 github.com/<owner>/<repo> 或 https://github.com/<owner>/<repo>(.git)。
 * 其它主机、多余路径段、凭据、查询串、`..` 等一律拒绝（返回 null）。
 */
export function parseRepoParam(raw: unknown): RepoRef | null {
  if (typeof raw !== 'string') return null
  let value = raw.trim()
  if (value === '') return null
  value = value.replace(/^https?:\/\//i, '').replace(/^www\./i, '')
  value = value.replace(/\/+$/, '').replace(/\.git$/i, '')
  const hostPrefix = 'github.com/'
  if (!value.toLowerCase().startsWith(hostPrefix)) return null
  const rest = value.slice(hostPrefix.length)
  const parts = rest.split('/')
  if (parts.length !== 2) return null
  const owner = parts[0] ?? ''
  const repo = parts[1] ?? ''
  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo)) return null
  if (repo === '.' || repo === '..' || repo.includes('..')) return null
  return { owner, repo }
}

/** 从 ctx.query.repo 取值（同名多值取第一个）。 */
function repoQueryOf(ctx: AdepContext): string | undefined {
  const raw = ctx.query?.repo
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) return typeof raw[0] === 'string' ? raw[0] : undefined
  return undefined
}

/** 先走平台受控出网 ctx.cloud.fetch；报错（未放行 FN_FETCH_FORBIDDEN 等）时回退 globalThis.fetch。 */
async function fetchJson(ctx: AdepContext, url: string): Promise<unknown | null> {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'image-text-edit-template' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs - 1000)
  try {
    let resp: { ok: boolean; text(): Promise<string> } | null = null
    const init: FetchInit = { method: 'GET', headers, signal: controller.signal }
    try {
      resp = await ctx.cloud.fetch(url, init)
    } catch {
      const gf = (globalThis as unknown as { fetch?: typeof fetch }).fetch
      if (!gf) return null
      resp = await gf(url, init)
    }
    if (!resp.ok) return null
    const text = await resp.text()
    return JSON.parse(text) as unknown
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function starsOf(data: unknown): number | null {
  if (data === null || typeof data !== 'object') return null
  const n = (data as { stargazers_count?: unknown }).stargazers_count
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null
}

export default async function repo(ctx: AdepContext) {
  if (ctx.method !== 'GET') return jsonResponse(405, { ok: false, error: 'METHOD_NOT_ALLOWED' })
  const parsed = parseRepoParam(repoQueryOf(ctx))
  if (parsed === null) return jsonResponse(400, { ok: false, stars: null, error: 'INVALID_REPO' })

  const slug = `${parsed.owner}/${parsed.repo}`.toLowerCase()
  const freshKey = KV_FRESH_PREFIX + slug
  const staleKey = KV_STALE_PREFIX + slug
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`

  const kv = (ctx.cloud as unknown as { kv?: AdepCloudKv }).kv
  if (kv) {
    try {
      const hit = await kv.get(freshKey)
      if (hit !== null && hit !== '' && Number.isFinite(Number(hit))) {
        return jsonResponse(200, { ok: true, stars: Number(hit), cached: true })
      }
    } catch {
      /* KV 异常不影响出数 */
    }
  }
  const stars = starsOf(await fetchJson(ctx, apiUrl))
  if (stars !== null) {
    if (kv) {
      try {
        await kv.put(freshKey, String(stars), { expirationTtlSeconds: TTL_FRESH_S })
        await kv.put(staleKey, String(stars), { expirationTtlSeconds: TTL_STALE_S })
      } catch {
        /* 忽略 */
      }
    }
    return jsonResponse(200, { ok: true, stars })
  }
  if (kv) {
    try {
      const stale = await kv.get(staleKey)
      if (stale !== null && stale !== '' && Number.isFinite(Number(stale))) {
        return jsonResponse(200, { ok: true, stars: Number(stale), cached: true })
      }
    } catch {
      /* 忽略 */
    }
  }
  return jsonResponse(200, { ok: true, stars: null })
}