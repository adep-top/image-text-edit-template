import { describe, expect, it } from 'vitest'
import { validateDownloadUrl } from '../_shared/download-url'
import { bytesToBase64, CHUNK_BASE64_LENGTH } from '../download'
import { ApiError } from '../_shared/errors'

const PID = '38f36ecc-d3b0-4d41-834a-fadf8822d8da'
const GOOD = `https://adep.top/api/v1/projects/${PID}/files/image-text-edit%2Fabc.png`

describe('validateDownloadUrl', () => {
  it('接受本项目平台文件端点', () => {
    expect(validateDownloadUrl(GOOD, PID)).toContain('/files/')
  })

  it('拒绝非 https', () => {
    expect(() => validateDownloadUrl(GOOD.replace('https:', 'http:'), PID)).toThrowError(ApiError)
  })

  it('拒绝外部主机（开放代理 / SSRF）', () => {
    expect(() => validateDownloadUrl(GOOD.replace('adep.top', 'evil.example.com'), PID)).toThrowError(ApiError)
  })

  it('拒绝其它项目的文件 URL', () => {
    expect(() => validateDownloadUrl(GOOD.replace(PID, 'other-project'), PID)).toThrowError(ApiError)
  })

  it('拒绝路径穿越（含编码形态）', () => {
    expect(() => validateDownloadUrl(`${GOOD}%2F..%2F..%2Fetc`, PID)).toThrowError(ApiError)
  })

  it('拒绝 userinfo 凭据', () => {
    expect(() => validateDownloadUrl(GOOD.replace('https://', 'https://user:pass@'), PID)).toThrowError(ApiError)
  })

  it('缺少项目配置时 fail loud', () => {
    expect(() => validateDownloadUrl(GOOD, '')).toThrowError(ApiError)
  })
})

describe('bytesToBase64 与分片', () => {
  it('编解码往返无损（含超过单块的 2048 字节）', () => {
    const bytes = new Uint8Array(4096).map((_, i) => i % 256)
    const encoded = bytesToBase64(bytes)
    const decoded = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
    expect(Array.from(decoded)).toEqual(Array.from(bytes))
  })

  it('按 CHUNK_BASE64_LENGTH 切片：每片不超阈值且拼接无损', () => {
    const bytes = new Uint8Array(60000).map((_, i) => i % 251)
    const base64 = bytesToBase64(bytes)
    const totalParts = Math.ceil(base64.length / CHUNK_BASE64_LENGTH)
    const chunks: string[] = []
    for (let part = 0; part < totalParts; part += 1) {
      chunks.push(base64.slice(part * CHUNK_BASE64_LENGTH, (part + 1) * CHUNK_BASE64_LENGTH))
    }
    expect(totalParts).toBeGreaterThan(1)
    expect(chunks.every((c) => c.length <= CHUNK_BASE64_LENGTH)).toBe(true)
    expect(chunks.join('')).toBe(base64)
  })
})
