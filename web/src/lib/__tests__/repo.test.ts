/**
 * 开源入口判据：星数展示（0 星 / 千位缩写 / 非法值静默）、REPO_URL 解析与同源代理地址构造。
 */
import { describe, expect, it } from 'vitest'
import { formatStars, parseGitHubRepo, REPO_API, REPO_URL, repoApiUrl, repoCacheKey } from '../repo'

describe('formatStars', () => {
  it('0 星显示 0（让浮层能命中「第一个」文案），普通数字原样', () => {
    expect(formatStars(0)).toBe('0')
    expect(formatStars(7)).toBe('7')
    expect(formatStars(999)).toBe('999')
  })

  it('≥1000 缩写为 k：1.2k / 10k 不带小数', () => {
    expect(formatStars(1000)).toBe('1k')
    expect(formatStars(1200)).toBe('1.2k')
    expect(formatStars(9999)).toBe('10k')
    expect(formatStars(12345)).toBe('12k')
  })

  it('null / undefined / 负数 / NaN 返回空串（静默隐藏数字，按钮照常可点）', () => {
    expect(formatStars(null)).toBe('')
    expect(formatStars(undefined)).toBe('')
    expect(formatStars(-1)).toBe('')
    expect(formatStars(Number.NaN)).toBe('')
  })
})

describe('REPO_URL → 星数代理', () => {
  it('默认指向公开模板仓，解析出 owner/repo', () => {
    expect(REPO_URL).toBe('https://github.com/adep-top/image-text-edit-template')
    expect(parseGitHubRepo(REPO_URL)).toEqual({ owner: 'adep-top', repo: 'image-text-edit-template' })
  })

  it('代理地址按请求的 repo 参数构造（不写死本模板仓）', () => {
    expect(REPO_API).toBe('/api/repo')
    expect(repoApiUrl('https://github.com/Other-Org/cool-repo')).toBe(
      '/api/repo?repo=github.com%2FOther-Org%2Fcool-repo'
    )
    expect(repoApiUrl('https://github.com/foo/bar.git/')).toBe('/api/repo?repo=github.com%2Ffoo%2Fbar')
  })

  it('非 GitHub 仓库不请求星数（返回空串），本地缓存按 repo 分键', () => {
    expect(parseGitHubRepo('https://git.example.com/foo/bar')).toBeNull()
    expect(parseGitHubRepo('https://github.com/foo/../bar')).toBeNull()
    expect(repoApiUrl('https://git.example.com/foo/bar')).toBe('')
    expect(repoCacheKey('https://github.com/Other-Org/cool-repo')).not.toBe(
      repoCacheKey('https://github.com/adep-top/image-text-edit-template')
    )
  })
})