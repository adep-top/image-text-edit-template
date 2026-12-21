/**
 * 开源仓库入口的常量与纯函数（顶栏「开源 + Star」pill 与页脚「源码已开源」共用）。
 *
 * 模板的 REPO_URL 可在 data.yml 里配置：只要指向 github.com/<owner>/<repo>，
 * 星数就通过同源 /api/repo?repo=... 代理获取（服务端 KV 缓存 6h，浏览器再 localStorage 缓存 6h）；
 * 不直连 api.github.com（匿名限流 60 次/时/IP，访客共享出口 IP 很容易 403）。
 */
import { readEnv } from './env'

export const REPO_URL = readEnv('REPO_URL', 'https://github.com/adep-top/image-text-edit-template')
/** 同源云函数代理：GET /api/repo?repo=github.com/<owner>/<repo>。 */
export const REPO_API = '/api/repo'
export const REPO_STARS_CACHE = 'ite-template.repo.stars.v1'
export const REPO_STARS_TTL = 6 * 60 * 60 * 1000

export interface GitHubRepoRef {
  owner: string
  repo: string
}

/** 从 REPO_URL 解析 github.com/<owner>/<repo>；非 GitHub 地址返回 null（隐藏星数徽标）。 */
export function parseGitHubRepo(url: string): GitHubRepoRef | null {
  const matched = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/i.exec(url.trim())
  if (matched === null) return null
  const owner = matched[1] ?? ''
  const repo = matched[2] ?? ''
  if (repo === '.' || repo === '..' || repo.includes('..')) return null
  return { owner, repo }
}

/** 同源星数代理 URL；非 GitHub 仓库返回空串（不请求）。 */
export function repoApiUrl(url: string): string {
  const parsed = parseGitHubRepo(url)
  if (parsed === null) return ''
  return `${REPO_API}?repo=${encodeURIComponent(`github.com/${parsed.owner}/${parsed.repo}`)}`
}

/** 浏览器本地缓存键：按 repo 分键，避免切换 REPO_URL 后读到旧仓库星数。 */
export function repoCacheKey(url: string): string {
  const parsed = parseGitHubRepo(url)
  if (parsed === null) return REPO_STARS_CACHE
  return `${REPO_STARS_CACHE}:${parsed.owner}/${parsed.repo}`.toLowerCase()
}

/** 星数展示：0–999 原样，≥1000 取 k（1 位小数，整数省 .0）；null/非法返回空串（静默隐藏数字）。 */
export function formatStars(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return ''
  if (n < 1000) return String(Math.floor(n))
  return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}k`
}