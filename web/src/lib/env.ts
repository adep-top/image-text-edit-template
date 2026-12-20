/**
 * 模板参数（data.yml 声明 → 平台 `adep serve` 在响应期注入 `window.__ADEP_ENV__`）。
 * 本地直接 `vite` 打开时不会注入，因此每个参数都必须有内置默认值（模板的地板线）。
 */
interface AdepEnvWindow extends Window {
  __ADEP_ENV__?: Record<string, string>
}

export function readEnv(key: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const env = (window as AdepEnvWindow).__ADEP_ENV__
  const value = env?.[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

/** 应用名（顶栏品牌 + 页面标题）。 */
export const APP_NAME = readEnv('APP_NAME', '图片改字')

/** 开源仓库地址（顶栏 GitHub Star 入口；留空则隐藏入口）。 */
export const REPO_URL = readEnv('REPO_URL', 'https://github.com/adep-top/image-text-edit-template')