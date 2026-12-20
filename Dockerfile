# 本地一键运行镜像（docker compose up --build）
# 运行时 = adep serve：函数 /api/{fn} + /healthz + 静态托管 + SQLite（Bun 原生，缺省降级 sim）
# 模板参数（项目根有 data.yml 时）由 serve 在**响应期**注入 window.__ADEP_ENV__，
# 与平台静态托管同一机制 —— 镜像里不需要另放注入脚本，也不改写工作区里的 HTML。
FROM oven/bun:1

WORKDIR /app

# 安装依赖（含 @adep/cli —— serve 的同源运行时）
COPY package.json ./
RUN bun install

# 应用代码（.dockerignore 已排除 node_modules / .env / 构建产物）
COPY . .

# 前端构建：仅当本模板声明了 build 脚本时执行（纯云函数模板没有前端产物）。
# ⚠️ 刻意「先判脚本存在再执行」，而不是 `bun run build || true` —— 后者会把**构建失败**一起吞掉，
# 于是镜像构建成功、容器起来后前端却是空的（最难查的那类假绿）。
RUN if bun -e "process.exit(JSON.parse(require('fs').readFileSync('package.json','utf8')).scripts?.build ? 0 : 1)"; then bun run build; else echo "[docker] 本模板无 build 脚本，跳过前端构建"; fi

EXPOSE 8787

# 容器内必须绑非回环才可达（serve 的 HOST 环境变量语义）
ENV HOST=0.0.0.0 PORT=8787

# 健康检查（与 compose healthcheck 同一个 /healthz）
# 探针用 bun 自身：oven/bun 基础镜像不带任何 HTTP 客户端工具（实测踩过），bun 自带 fetch 零外部依赖。
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD bun -e "await fetch('http://localhost:' + (process.env.PORT ?? '8787') + '/healthz').then(r => { if (!r.ok) process.exit(1) })" || exit 1

# 启动 = package.json 的 scripts.start：静态目录（--static）/ --schema / --spa 都在那里定档，
# 同一件事只留一个真相源（CMD 里再写一遍就会与 scripts.start 漂移——2026-10-08 收敛）。
CMD ["bun", "run", "start"]
