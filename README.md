# image-text-edit-template · 图片改字模板

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Vue 3](https://img.shields.io/badge/Vue-3-42b883?logo=vue.js&logoColor=white)](https://vuejs.org/)
[![adep](https://img.shields.io/badge/adep-fullstack-0B3A7E)](https://adep.top)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#-参与贡献)

**上传一张图 → 自动识别图里文字 → 选字改字（可框选局部）→ AI 无痕重绘 → 下载成品。**
一套可直接二次开发的全栈开源模板：Vue 3 SPA + adep 云函数（OCR / 改字 / 下载 / 星数代理 / 健康检查），
不含小程序端、登录、积分、看广告、排队与后台管理等商业化模块——只保留最核心的改字链路。

[GitHub 仓库](https://github.com/adep-top/image-text-edit-template) · [Gitea 镜像（adep 平台可直连）](https://git.a.jajabjbj.top:6602/a/image-text-edit-template)

**[👉 点这里，把这个仓库变成你自己的在线应用](https://adep.top/dashboard?importRepo=https%3A%2F%2Fgit.a.jajabjbj.top%3A6602%2Fa%2Fimage-text-edit-template.git)**

没有账号？点上面的链接，系统会引导你注册，注册完成后自动弹出导入窗口——仓库地址已帮你填好，点「创建」即可。

**在线示例**：[https://image-text-edit.adep.top](https://image-text-edit.adep.top)（主项目「妙笔改字」）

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
| 📥 结果 | 改前/改后滑块对比，并行分片取图并还原原图尺寸（还原中有提示、导出有进度），下载 PNG / JPG / WEBP，复制到剪贴板 |
| 🕘 历史 | 本机 localStorage 保存最近 30 条作品（不上传服务器），可下载 / 再次编辑（自动重新 OCR） |
| ⭐ 开源入口 | 顶栏 GitHub 星数 pill 走同源 `/api/repo` 代理（KV 缓存 6h + 30 天陈旧回退），悬停显示求 Star 浮层；页脚「源码已开源」 |
| 🌗 主题 / 移动端 | 暗色 / 亮色切换；手机端页头单行不折行、导出区按钮不换行、路由切换自动回到页首 |

> 模板定位：只保留核心「上传 → OCR 选字 → AI 改字 → 下载」链路，**不包含**登录、积分、看广告、排队、管理台、小程序端与个人 AI 配置（这些商业化/扩展模块依赖账号体系与项目库，不在模板范围内）。

## 🏗 架构

```
浏览器（Vue 3 SPA）
  │  POST /api/ocr        读图 → { texts, lines, sensitive }
  │  POST /api/edit       原图 + 原文 + 新字 + 可选框选 → { images | imageUrls }
  │  POST /api/download   同源分片转发结果图直链（绕开跨域下载；64KB 分片 + 实例内取图缓存 2 分钟）
  │  GET  /api/repo       GitHub 星数代理（?repo=github.com/<owner>/<repo>，KV 缓存 6h + 30 天陈旧回退）
  ▼
adep 云函数（functions/）
  ├─ ocr.ts        → 你的 OpenAI 兼容视觉模型（POST {BASE}/chat/completions）
  ├─ edit.ts       → 你的 OpenAI 兼容图片编辑模型（POST {BASE}/responses）
  ├─ download.ts   → 只放行本项目文件域名的回读代理
  ├─ repo.ts       → GitHub 星数同源代理（严格校验仓库名、按 repo 分键缓存）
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
   - `FUNCTIONS_FETCH_ALLOWLIST`：你的两个上游主机名 + `api.github.com`（星数代理用，逗号分隔；缺 api.github.com 只是星数静默隐藏，其它功能不受影响）
   - `FUNCTIONS_FETCH_TIMEOUT_MS=180000`、`FUNCTIONS_EXEC_TIMEOUT_MAX_MS=180000`
   - `ADEP_PROJECT_ID`：本项目 id（项目设置/URL 中的 UUID）——`/api/download` 用它校验结果图直链归属，缺失时下载会报 `CONFIG_MISSING`
   - ⚠️ 建议把上面这些上游地址/模型/Key 都勾选为 **secret**：项目根有 `data.yml` 时，平台会把**非 secret** 的项目环境变量注入页面 `window.__ADEP_ENV__`；标成 secret 后只留在服务端，页面只拿到 `APP_NAME` / `REPO_URL` 两个模板参数。
3. 可选：在 `data.yml` 对应的模板参数里改 `APP_NAME`（应用名）与 `REPO_URL`（顶栏 GitHub 入口；改成你自己的 `github.com/owner/repo` 后星数代理会按该仓库查询）。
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
bun run test           # vitest（17 个测试文件 / 180 条用例）
bun run sync:check     # 主工程→模板同步锚点巡检（可加 -- --main-repo ../image-text-edit）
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
| `FUNCTIONS_FETCH_ALLOWLIST` | ✅（生产） | 云函数允许出网的主机名，逗号分隔；**需包含你的上游主机与 `api.github.com`**（星数代理；平台级白名单也要同步加入）。缺上游会返回 `FN_FETCH_FORBIDDEN`，缺 `api.github.com` 只会让星数静默隐藏 |
| `FUNCTIONS_FETCH_TIMEOUT_MS` | 推荐 | 单次上游请求超时，出图请设 `180000` |
| `FUNCTIONS_EXEC_TIMEOUT_MAX_MS` | 推荐（生产） | 云函数执行预算上限，设 `180000` 以匹配 `timeoutMs` 声明 |
| `ADEP_PROJECT_ID` | 生产（adep 平台） | adep 项目 UUID，`/api/download` 校验文件直链归属用；不配则下载接口报 `CONFIG_MISSING` |

模板参数（`data.yml`，运行时经 `window.__ADEP_ENV__` 注入，可留空走内置默认）：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `APP_NAME` | `图片改字` | 顶栏品牌名与页面标题 |
| `REPO_URL` | 本仓库 GitHub 地址 | 顶栏 GitHub 入口与页脚「源码已开源」链接；改成 `github.com/owner/repo` 后星数走 `/api/repo` 按该仓库查询，非 GitHub 地址只保留外链不显示星数 |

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

- **合规门在服务端**：改字请求先过 `functions/_shared/compliance.ts`——发票（增值税发票/发票号码/开票日期/价税合计/购买方…）与合同（合同编号/签订日期/违约金…）强字段组合在 OCR 阶段即标记为敏感图，服务端对敏感图**整图拒绝**（403 `COMPLIANCE_REJECTED`，不调用上游、不产生费用）；普通海报改日期/菜名、免责声明文案不误伤。
- **密钥只放服务端**：所有上游 Key 只从云函数环境变量读取，前端永远拿不到；`.env` 已 gitignore，缺失配置时返回 `CONFIG_MISSING` 而不是静默回退。在 adep 平台部署时请把上游地址/模型/Key 等配置勾选为 secret，避免被 `window.__ADEP_ENV__` 注入到页面。
- **不开放代理**：`/api/download` 只放行本项目在 adep 平台的文件直链（HTTPS + 精确 host + 项目路径 + 无路径穿越）；`/api/repo` 只接受严格校验过的 `github.com/<owner>/<repo>` 公开仓库名，并按 repo 分键缓存，失败静默返回 `stars: null`。
- **隐私**：图片只在本机与你的云函数/上游模型之间流转；本机历史存 localStorage，清除浏览器数据即删除。

## 🧩 二次开发提示

- **换品牌**：改 `data.yml` 的 `APP_NAME` 或 `web/src/lib/env.ts` 的默认值；`web/index.html` 的 `<title>` 与 meta description 也可同步改掉。
- **换模型**：只改环境变量即可，不用动代码。
- **加新页面**：在 `web/src/pages/` 新建 `.vue`，在 `web/src/router/index.ts` 注册路由；顶栏导航在 `web/src/App.vue`。
- **加新接口**：在 `functions/` 新建 `<name>.ts`（默认导出 `async (ctx: AdepContext) => Response`），路由自动映射为 `POST /api/<name>`；共享工具放 `functions/_shared/`。
- **接入自己的存储/下载**：若你的结果图不在 adep 平台域名下，可改 `functions/_shared/download-url.ts` 的 `ALLOWED_DOWNLOAD_HOSTS`，或让 `edit` 直接返回 data URL（小图场景）。

## 🔄 近期同步（2026-12-21）

与主工程「图片改字」Web 评审同批修复同步到模板（不含依赖账号/项目库的模块）：

- **合规 H1**：发票 / 合同字段词纳入敏感图判定，敏感图整图拒绝任意改字。
- **自动 OCR B1**：修复 `ocr: null` 被归一化成空结果导致首次上传 / 历史「再次编辑」不自动识别的问题，并补 `loadTask` 单测。
- **移动端 H2 / M2 / L2**：页头单行不折行、不溢出；历史入口窄屏收为图标；结果页导出区格式独占一行、下载/复制不折行；页脚链接热区加大。
- **结果图下载 H3 / L4**：`/api/download` 分片 24KB→64KB + 实例内取图缓存 2 分钟并合并并发请求；前端并发 2 拉取、单片最多 4 次指数退避重试、90s 单飞缓存；结果页还原中提示与「导出中… / 复制中…」反馈。
- **路由与异常 M1 / M3–M6 / L1 / L5**：路由切换回到页首；网络错误统一中文文案；OCR 失败文案不再自相矛盾；未勾选声明时「点击选择」不绕开门禁；上传页尺寸提示改为「自动优化上传尺寸，结果按原图尺寸还原」；提交失败失败卡自动滚入视口；429 补「操作过于频繁」标题。
- **开源入口**：新增 `/api/repo` 星数同源代理（按 `repo` 参数校验并分键缓存，KV 6h + 30 天陈旧回退），RepoStar 升级为悬停求 Star 浮层与动效（尊重 `prefers-reduced-motion`），页脚文案改为「源码已开源」。
- **0.3.0 第二批（`d2922be` / `171f930` 等价同步）**：
  - 结果页多候选并行预热全部分片：挂载即并行 `prefetchImageDataUrl` 全部结果图，90s 单飞缓存上限 2→4（n≤3 多候选不再互相挤掉），还原中提示加 spinner + `aria-busy` 并尊重 `prefers-reduced-motion`。
  - 上游错误细分：401/403、模型不存在 → `AI_CONFIG_INVALID`（提示检查服务端密钥/模型名）；余额/额度不足（含 429 额度用尽不重试）→ `AI_QUOTA_INSUFFICIENT`；普通 429 继续退避重试后 → `UPSTREAM_BUSY`；编辑页失败卡同步中文标题与排查建议。

### 主工程后续变更差异（未/不适用同步）

主工程在 0.2.0 之后继续演进的功能，按模板定位逐条登记在 [`docs/main-sync.md`](./docs/main-sync.md)（含同步流程与差异台账），不会静默遗忘：

- **不同步（商业化/平台模块）**：Web 匿名访客令牌排队（A4，模板无队列与登录，仍走同步 `/api/edit`）、公众号奖励分值、积分插队退分、adep 控制台奖励/配额面板、`payload_json` 原图保留期清理（模板无持久化作业表）。
- **暂不适用/待评估**：个人 AI 配置「测试连接」与每日免费额度 UI（无账号体系）；服务端视觉整图判定 PoC（未上线，模板仍以 OCR 字段词整图拒绝 + 前端场景拦截为准）。
- **已在 0.3.0 同步**：结果页多候选并行预热全部分片（主工程 `d2922be`）；上游错误细分文案与错误码（主工程 `171f930` 的通用部分，余额不足 / Key 无效 / 模型不可用 / 限流）。
- **同步巡检**：`bun run sync:check` 校验关键修复锚点与 README 测试文件数；带 `-- --main-repo ../image-text-edit` 时若主工程基线后有未决策提交会返回非 0，提醒先更新同步台账。

## 🤝 参与贡献

欢迎 Issue / PR：新功能请附带单测（`bun run test` 必过），改动行为时同步更新 README 对应段落。

## 📄 License

[MIT](./LICENSE) © 2026 adep