# 云函数（/api/*）

| 路由 | 文件 | 作用 |
| --- | --- | --- |
| `POST /api/ocr` | `ocr.ts` | 视觉模型读图：返回文字清单 + 行级坐标 + 敏感图判定 |
| `POST /api/edit` | `edit.ts` | 同步改字：入参原图 + 原文 + 新文字（n=1~3），返回结果图（图直链或 data URL） |
| `POST /api/download` | `download.ts` | 同源转发结果图直链（绕开跨域下载限制），只放行本项目存储域名 |
| `GET /api/health` | `health.ts` | 健康检查 |

业务核心在 `_shared/`（纯函数为主，便于单测）；`functions/__tests__/` 是配套单测。
上游地址与密钥全部来自环境变量（见根 `.env.example`），缺失时返回 `CONFIG_MISSING` 而不是静默回退。
