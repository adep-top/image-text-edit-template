// web/src/lib/adep.ts —— @adep/client 浏览器端封装（IDE-032）。
// 开发态（vite dev + @adep/vite-plugin）：invokeFunction 走 fetch('/api/*')，
//   由 vite 插件拦截到本地云函数执行（CLI）或经 postMessage 转发到 IDE 主线程（Web IDE）。
// 生产态（已部署站点）：fetch('/api/*') 由平台网关路由到已发布云函数。
import { createAdepClient } from '@adep/client'

export const adep = createAdepClient()

export const { invokeFunction } = adep
