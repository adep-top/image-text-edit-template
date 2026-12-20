# image-text-edit-template · 图片改字模板

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Vue 3](https://img.shields.io/badge/Vue-3-42b883?logo=vue.js&logoColor=white)](https://vuejs.org/)
[![adep](https://img.shields.io/badge/adep-fullstack-0B3A7E)](https://adep.top)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#-参与贡献)

**上传一张图 → 自动识别图里文字 → 选字改字（可框选局部）→ AI 无痕重绘 → 下载成品。**
一套可直接二次开发的全栈开源模板：Vue 3 SPA + adep 云函数（OCR / 改字 / 下载 / 健康检查），
不含小程序端、登录、积分、看广告、排队与后台管理等商业化模块——只保留最核心的改字链路。

[GitHub 仓库](https://github.com/adep-top/image-text-edit-template) · [Gitea 镜像（adep 平台可直连）](https://git.a.jajabjbj.top:6602/a/image-text-edit-template)

**[👉 点这里，把这个仓库变成你自己的在线应用](https://adep.top/dashboard?importRepo=https%3A%2F%2Fgit.a.jajabjbj.top%3A6602%2Fa%2Fimage-text-edit-template.git)**

没有账号？点上面的链接，系统会引导你注册，注册完成后自动弹出导入窗口——仓库地址已帮你填好，点「创建」即可。

**在线示例**：https://image-text-edit-template.adep.top

![上传页](docs/screenshots/upload.jpg)
![编辑页](docs/screenshots/edit.jpg)
![结果页](docs/screenshots/result.jpg)

## ✨ 功能

| 步骤 | 说明 |
| --- | --- |
| 📤 上传 | 拖拽 / 点击 / 粘贴剪贴板，支持 PNG / JPG / WEBP（≤10MB） |
| 🔍 识别 | 视觉模型读出图中所有文字与行级坐标；敏感图（票据/证件/合同/公章）直接拦截 |
| ✏️ 选字 | 点识别结果自动锁定原文，可手动修正 OCR 错字；支持"要改的字 → 改为 + 补充要求" |
| 🎯 框选局部 | 在画布上拖框只改框内文字（四边形模式可单独拖角点），框内 OCR 行联动高亮 |
| 🖼️ 出图 | 1~3 个候选并行生成，保持原图构图/字体/颜色；输出尺寸还原为输入尺寸 |
| 📥 结果 | 改前/改后滑块对比，下载 PNG / JPG / WEBP，复制到剪贴板 |
| 🕘 历史 | 本机 localStorage 保存最近 30 条作品（不上传服务器），可下载 / 再次编辑 |
| 🌗 主题 | 暗色 / 亮色切换，移动端自适应 |

## 🏗 架构

```
浏览器（Vue 3 SPA）
  │  POST /api/ocr        读图 → { texts, lines, sensitive }
  │  POST /api/edit       原图 + 原文 + 新字 + 可选框选 → { images | imageUrls }
  │  POST /api/download   同源分片转发结果图直链（绕开跨域下载）
  ▼
adep 云函数（functions/）
  ├─ ocr.ts        → 你的 OpenAI 兼容视觉模型（POST {BASE}/chat/completions）
  ├─ edit.ts       → 你的 OpenAI 兼容图片编辑模型（POST {BASE}/responses）
  ├─ download.ts   → 只放行本项目文件域名的回读代理
  └─ health.ts     → 健康检查
```

**为什么改字是「同步 /api/edit」而不是队列？** 模板刻意去掉了排队/积分插队/登录等系统复杂度：
一次改字直接同步返回（n=1~3）。出图实测约 40~60s，函数入口用 `export const timeoutMs = 180000`
声明执行预算，部署到 adep 平台时请把项目环境变量 `FUNCTIONS_EXEC_TIMEOUT_MAX_MS` 设到 ≥180000。

## 🚀 一键部署（推荐）

1. 打开上面的「导入仓库」链接（或 `https://adep.top/dashboard?importRepo=<你的仓库地址>`），用刚 fork 的仓库创建项目。
2. 在项目「环境变量」里填入上游配置（见 `.env.example`）：
   - `IMAGE_OCR_BASE_URL` / `IMAGE_OCR_API_KEY` / `IMAGE_OCR_MODEL`
   - `IMAGE_EDIT_BASE_URL` / `IMAGE_EDIT_API_KEY` / `IMAGE_EDIT_MODEL`
   - `FUNCTIONS_FETCH_ALLOWLIST`：你的两个上游主机名（逗号分隔）
   - `FUNCTIONS_FETCH_TIMEOUT_MS=180000`、`FUNCTIONS_EXEC_TIMEOUT_MAX_MS=180000`
   - `ADEP_PROJECT_ID`：本项目 id（项目设置/URL 中的 UUID）——`/api/download` 用它校验结果图直链归属，缺失时下载会报 `CONFIG_MISSING`
   - ⚠️ 建议把上面这些上游地址/模型/Key 都勾选为 **secret**：项目根有 `data.yml` 时，平台会把**非 secret** 的项目环境变量注入页面 `window.__ADEP_ENV__`；标成 secret 后只留在服务端，页面只拿到 `APP_NAME` / `REPO_URL` 两个模板参数。
3. 可选：在 `data.yml` 对应的模板参数里改 `APP_NAME`（应用名）与 `REPO_URL`（顶栏 GitHub 入口）。
4. 触发构建部署，打开 `https://<你的项目 slug>.adep.top` 即可使用。

> 上游只要是 **OpenAI 兼容协议** 的模型网关即可：OCR 走 `/chat/completions`（带图片输入），
> 改字走 `/responses`（`input_image` + `image_generation_call`）。本地/自建网关同样适用，
> 但要求可从 adep 云函数出网访问（并加入 `FUNCTIONS_FETCH_ALLOWLIST`）。

## 🛠 本地开发

前置：Node ≥20.19 或 Bun ≥1.0。

```bash
bun install            # 或 npm install / pnpm install
cp .env.example .env   # 填入你的上游地址与 Key
bun run dev            # vite dev（前端 + /api/* 云函数代理同跑）
```

> ⚠️ 本地 `vite dev` 与 `adep serve` 对云函数有 **10 秒硬编码执行超时**（CLI 开发态限制），
> 因此本地只能完整验证 `/api/ocr`、`/api/health`；`/api/edit` 的实际出图需部署到 adep 平台（或用 `adep export` 导出生产级自托管包）后再测。
> 本地开发时页面会按 `web/src/lib/env.ts` 的内置默认值回落（无需手工注入模板参数）。

```bash
bun run typecheck      # vue-tsc 类型检查
bun run test           # vitest（13 个测试文件 / 131 条用例）
bun run build          # 构建前端 → dist/
bun run serve          # adep serve 本地跑函数 + 静态（读取 .env）
```

## 🐳 Docker 一键运行

```bash
cp .env.example .env      # 填上游配置；APP_PORT 改端口
docker compose up --build # http://localhost:8787
```

容器内跑 `adep serve`（`bun run start`：函数 `/api/*` + `/healthz` + `dist/` 静态托管 + `data.yml` 模板参数注入）。
同样受 10s 执行超时限制：适合看界面与调试 OCR/健康检查，完整出图请部署平台。

## ⚙️ 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `IMAGE_OCR_BASE_URL` | ✅ | 视觉模型网关地址（OpenAI 兼容，含 `/v1`） |
| `IMAGE_OCR_API_KEY` | ✅ | 视觉模型 Key（仅服务端可见） |
| `IMAGE_OCR_MODEL` | ✅ | 视觉模型名 |
| `IMAGE_EDIT_BASE_URL` | ✅ | 图片编辑模型网关地址（OpenAI 兼容，含 `/v1`） |
| `IMAGE_EDIT_API_KEY` | ✅ | 图片编辑模型 Key |
| `IMAGE_EDIT_MODEL` | ✅ | 图片编辑模型名 |
| `FUNCTIONS_FETCH_ALLOWLIST` | ✅（生产） | 云函数允许出网的主机名，逗号分隔；缺了会返回 `FN_FETCH_FORBIDDEN` |
| `FUNCTIONS_FETCH_TIMEOUT_MS` | 推荐 | 单次上游请求超时，出图请设 `180000` |
| `FUNCTIONS_EXEC_TIMEOUT_MAX_MS` | 推荐（生产） | 云函数执行预算上限，设 `180000` 以匹配 `timeoutMs` 声明 |
| `ADEP_PROJECT_ID` | 生产（adep 平台） | adep 项目 UUID，`/api/download` 校验文件直链归属用；不配则下载接口报 `CONFIG_MISSING` |

模板参数（`data.yml`，运行时经 `window.__ADEP_ENV__` 注入，可留空走内置默认）：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `APP_NAME` | `图片改字` | 顶栏品牌名与页面标题 |
| `REPO_URL` | 本仓库 GitHub 地址 | 顶栏 GitHub Star 入口；留空则隐藏 |

## 📁 目录结构

```
image-text-edit-template/
├── web/                        # 前端（Vue 3 + vue-router + Vite）
│   ├── index.html              # 开发入口（平台 from-git 构建时会被摊平到根）
│   └── src/
│       ├── App.vue             # 布局：品牌 + GitHub Star + 主题切换 + 页脚
│       ├── pages/              # UploadPage / EditPage / ResultPage / HistoryPage
│       ├── components/         # RegionSelector 框选画布 / Stepper / RepoStar / ThemeToggle 等
│       └── lib/                # api / envelope / geometry / image / store / env …（含单测）
├── functions/                  # adep 云函数
│   ├── ocr.ts / edit.ts / download.ts / health.ts
│   ├── _shared/                # 合规门 / 尺寸 / 提示词 / 上游调用 / 响应信封 …
│   └── __tests__/              # 7 个单测文件
├── data.yml                    # 模板参数声明（导入时的表单）
├── adep.config.ts              # adep 项目配置
├── vite.config.ts              # 双形态入口自适应（仓库内 web/ ↔ 平台摊平根）
├── Dockerfile / compose.yaml / .env.example
└── README.md / LICENSE (MIT)
```

## 🔐 合规与安全

- **合规门在服务端**：改字请求先过 `functions/_shared/compliance.ts`——命中票据、证件、合同、公章等关键词直接 403 `COMPLIANCE_REJECTED`，不调用上游、不产生费用；敏感图片在 OCR 阶段即被标记，前端禁止提交。
- **密钥只放服务端**：所有上游 Key 只从云函数环境变量读取，前端永远拿不到；`.env` 已 gitignore，缺失配置时返回 `CONFIG_MISSING` 而不是静默回退。在 adep 平台部署时请把上游地址/模型/Key 等配置勾选为 secret，避免被 `window.__ADEP_ENV__` 注入到页面。
- **不开放代理**：`/api/download` 只放行本项目在 adep 平台的文件直链（HTTPS + 精确 host + 项目路径 + 无路径穿越）。
- **隐私**：图片只在本机与你的云函数/上游模型之间流转；本机历史存 localStorage，清除浏览器数据即删除。

## 🧩 二次开发提示

- **换品牌**：改 `data.yml` 的 `APP_NAME` 或 `web/src/lib/env.ts` 的默认值；`web/index.html` 的 `<title>` 与 meta description 也可同步改掉。
- **换模型**：只改环境变量即可，不用动代码。
- **加新页面**：在 `web/src/pages/` 新建 `.vue`，在 `web/src/router/index.ts` 注册路由；顶栏导航在 `web/src/App.vue`。
- **加新接口**：在 `functions/` 新建 `<name>.ts`（默认导出 `async (ctx: AdepContext) => Response`），路由自动映射为 `POST /api/<name>`；共享工具放 `functions/_shared/`。
- **接入自己的存储/下载**：若你的结果图不在 adep 平台域名下，可改 `functions/_shared/download-url.ts` 的 `ALLOWED_DOWNLOAD_HOSTS`，或让 `edit` 直接返回 data URL（小图场景）。

## 🤝 参与贡献

欢迎 Issue / PR：新功能请附带单测（`bun run test` 必过），改动行为时同步更新 README 对应段落。

## 📄 License

[MIT](./LICENSE) © 2026 adep