import { existsSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import adep from '@adep/cli/vite'

/**
 * 两种目录形态共用这一份配置：
 * - 仓库内本地开发：页面入口在 `web/index.html`（root = web，产物落仓库根 `dist/`）；
 * - adep 平台 from-git 构建：平台把前端草稿摊平到构建根（index.html 与 src/ 在根目录，没有 web/），
 *   此时 root = 仓库根、产物落 `dist/`。
 * 用 `web/index.html` 是否存在自动判别，平台构建无需任何特殊参数。
 */
const inRepoLayout = existsSync('web/index.html')

export default defineConfig({
  root: inRepoLayout ? 'web' : '.',
  plugins: [vue(), adep()],
  build: {
    outDir: inRepoLayout ? '../dist' : 'dist',
    emptyOutDir: true,
  },
})
