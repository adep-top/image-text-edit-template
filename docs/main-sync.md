# 主工程 → 模板同步清单

> 模板定位：只保留核心链路「上传 → OCR 选字 → AI 改字 → 下载」（Vue 3 SPA + adep 云函数，同步 `/api/edit`）。
> **不包含**登录、积分、看广告、排队、管理台、小程序端、个人 AI 配置与平台侧控制台；这些变更不同步进模板。

```yaml
last_synced_main_commit: 2e42077
last_synced_at: 2026-12-21
template_version: 0.3.0
```

> 说明：`ee82b09` 是 0.2.0 批次的业务基线；`last_synced_main_commit: 2e42077` 表示差异台账已逐条决策到该提交
> （**不代表全部代码同步**——待同步/不适用项见下方台账）。开源 Star 入口（同源 `/api/repo` 星数代理 + 悬停浮层）
> 在模板侧以 `10f2f43` / `e359996` 等价实现，与主工程同批修复（合规 H1、自动 OCR B1、移动端/下载/异常处理）
> 一并进入 `839cb97` / `v0.2.0`。

## 每次主工程大改动后的同步流程

1. **列差异**：在本文件顶部基线上跑
   `git -C <主工程> log --oneline <last_synced_main_commit>..HEAD -- functions web scripts README.md package.json`
   （或直接 `bun run sync:check -- --main-repo ../image-text-edit`，有未决策提交时脚本会返回非 0）。
2. **逐条定性**：在下方差异台账里为每条主工程改动标记 **已同步 / 待同步 / 不适用** 并写一句原因；
   只把核心链路（上传/OCR/合规/改字/结果/下载/本地历史/开源入口/移动端）的改动带进模板。
3. **移植并补测**：保持模板差异（env 变量名、同步 `/api/edit`、无账号体系、无持久化作业表），
   改行为必须带/补对应单测（`functions/__tests__` 或 `web/src/**/__tests__`）。
4. **更新读数与文档**：同步 README 的功能表、环境变量、目录结构、`bun run test` 的文件/用例数、
   「近期同步」差异记录，以及本文件的 `last_synced_main_commit` / `last_synced_at`；
   行为有变化时递增 `package.json` 版本并打 tag。
5. **过门禁**：
   `bun run typecheck && bun run test && bun run build && bun run sync:check`
   （带主工程路径时可附 `-- --main-repo ../image-text-edit`）。
6. **提交并推送双远端**：`origin`（Gitea：`https://git.a.jajabjbj.top:6602/a/image-text-edit-template.git`）
   与 `github`（`https://github.com/adep-top/image-text-edit-template.git`）保持 main 与 tag 一致；
   按独立单元拆分提交。

## 差异台账（自 ee82b09 起）

| 主工程提交 / 变更 | 主题 | 模板处理 | 说明 |
| --- | --- | --- | --- |
| `9501be5` + `ed54f53` | `/api/repo` 星数同源代理 + 开源 Star 入口 | 已同步（等价实现 `10f2f43` + `e359996`） | 模板侧按自身目录实现，含 11+6 条单测；`FUNCTIONS_FETCH_ALLOWLIST` 需含 `api.github.com`（缺了只静默隐藏星数） |
| `ea1398a` 等评审批次（合规 H1 / OCR B1 / 移动端 / 下载 H3 / 异常 M1–M6） | Web 评审修复 | 已同步（`839cb97` / `v0.2.0`） | 见 README「近期同步（2026-12-21）」 |
| `7ac4c33` / `769002c` / `6bc55d6` | 插队失败自动退分、公众号奖励分值 25/2 | 不适用 | 模板无积分、排队与广告模块 |
| `05a9d7e` / `e3d74fc` / `df7e45c` | M5 平台配置收口、积分/任务文档 | 不适用 | 平台部署配置与内部文档，不影响模板代码 |
| `2e0cbd1` | Web 匿名用户切访客令牌走队列（A4） | 不适用 | 模板无登录/访客令牌/队列，改字固定走同步 `/api/edit` |
| `d2922be` | 结果页冷启动并行预热全部分片 + 还原中提示 | 已同步（`0.3.0`） | `ResultPage.vue:normalizeImages` 挂载即并行预热全部结果图；单飞缓存上限 2→4；还原中 spinner + `aria-busy` + `prefers-reduced-motion`；`download-parts.test.ts` 补缓存容量用例 |
| `ee324d9` | 结果页对比滑块容器按原图尺寸收缩居中 | 已具备 | 模板 `ResultPage.vue` 的 `.ba-frame` 已是 `width: fit-content; max-width: 100%; margin: 0 auto`（随 0.2.0 同步） |
| `171f930`（建议 4） | 个人 AI 配置「测试连接」、编辑页剩余次数、上游错误细分（余额不足/Key 无效/限流） | 部分不适用；上游错误细分已同步（`0.3.0`） | 个人 AI 配置与每日额度属于账号/商业化模块，不同步；上游错误细分以 `AI_CONFIG_INVALID` / `AI_QUOTA_INSUFFICIENT` 同步到模板 `functions/_shared/upstream.ts` 与 `EditPage.vue` 失败卡，429 额度用尽不重试，补 4 条单测 |
| `09fadf6`（建议 5a） | `payload_json` 原图 7 天清理与重跑降级 | 不适用 | 模板无 `payload_json` 持久化作业表（同步出图，结果直接返回/走平台文件） |
| `fa8f060`（建议 5b） | 服务端视觉整图判定离线 PoC 报告/样本/脚本 | 暂不同步 | PoC 未上线（7 张样本 TP=3/FN=0/FP=0/TN=4，需扩样 100–200 张且召回 ≥95%/误杀 ≤1% 再评估）；模板合规仍以 OCR 字段词整图拒绝 + 前端场景拦截为准 |
| 主工程 2026-12-21 建议 6（adep `115308a3` / `7175eaf0`） | adep 控制台公众号奖励分值面板、平台免费 AI 配额概览 | 不适用 | adep 平台侧管理功能，不属模板范围 |
| `ad2f7ec`（建议 7 收口文档） | PRD §14–§15 / STATUS / 评审 §10 / p6 任务单回填 | 不适用 | 主工程内部文档与读数，不影响模板代码 |
| `0f6cb51` | 主工程文档回填模板 v0.3.0 读数 | 不适用 | 主工程内部文档；模板已同步 v0.3.0 两项改动并更新测试读数 |
| `a0a611e` | 主工程文档回填线上 AI 测试连接实测读数与截图 | 不适用 | 主工程内部文档与截图，不影响模板代码 |
| `a5ee4ee` | 视觉合规模板外离线 PoC 扩样 62 张合成样本 + 脚本并发参数 | 不适用 | 模板不包含离线 PoC 脚本与视觉整图判定；仅主工程合规研究资产 |
| `2e42077` | 主工程文档回填平台控制台验收与视觉 PoC 读数 | 不适用 | 主工程内部文档/截图，不影响模板代码 |

## 巡检脚本能保证什么 / 不能保证什么

`bun run sync:check` 会检查：

- 本清单存在且带 `last_synced_main_commit` / `last_synced_at`；
- 0.2.0/0.3.0 批次的关键同步锚点仍在模板里（合规发票/合同词与 `COMPLIANCE_REJECTED`、下载 64KB 分片、路由 `scrollBehavior`、结果页 `width: fit-content`、`RepoStar` 的 `prefers-reduced-motion`、`/api/repo` 缓存键前缀）；
- README 里的「测试文件数」与实际 `*.test.ts` 文件数一致（用例总数仍需 `bun run test` 人工/CI 读数）；
- 传入 `--main-repo <path>` 且存在基线之后的新提交时返回非 0，提醒按上面的流程逐条决策。

它**不能**自动判断新提交的业务取舍（同步 / 不适用），所以每次主工程大改动后仍需人工更新本台账与 README 差异记录。