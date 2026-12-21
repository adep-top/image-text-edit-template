#!/usr/bin/env node
/**
 * 主工程 → 模板最小同步巡检（零依赖，docs/main-sync.md 的配套脚本）。
 *
 * 用法：
 *   bun run sync:check
 *   bun run sync:check -- --main-repo ../image-text-edit
 *   MAIN_REPO_PATH=../image-text-edit bun run sync:check
 * 选项：
 *   --main-repo <path>   额外检查主工程自 last_synced_main_commit 以来是否有未决策提交（有则 exit 1）
 *   --warn-only          有未决策提交时只警告不失败
 *
 * 检查内容：
 *   1) docs/main-sync.md 存在且带 last_synced_main_commit / last_synced_at；
 *   2) 模板内关键同步锚点仍存在（合规词、整图拒、64KB 分片、路由回页首、滑块贴原图、Star 代理缓存键等）；
 *   3) README 的「测试文件数」与实际 *.test.ts 文件数一致；
 *   4) 可选：主工程基线之后有新提交 → 提示并（非 --warn-only）失败，逼一次台账决策。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const warnings = []

function fail(msg) {
  failures.push(msg)
}

function read(rel) {
  const file = path.join(ROOT, rel)
  if (!existsSync(file)) {
    fail(`缺少文件：${rel}`)
    return ''
  }
  return readFileSync(file, 'utf8')
}

function parseArgs(argv) {
  const out = { mainRepo: process.env.MAIN_REPO_PATH || '', warnOnly: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--') continue
    if (arg === '--warn-only') out.warnOnly = true
    else if (arg === '--main-repo') {
      out.mainRepo = argv[i + 1] ?? ''
      i += 1
    } else if (arg.startsWith('--main-repo=')) out.mainRepo = arg.slice('--main-repo='.length)
  }
  return out
}

function listTestFiles(dir) {
  const out = []
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) out.push(...listTestFiles(full))
    else if (name.endsWith('.test.ts')) out.push(full)
  }
  return out
}

const args = parseArgs(process.argv.slice(2))

// 1) 同步清单与基线字段
const syncDoc = read('docs/main-sync.md')
const baseMatch = syncDoc.match(/last_synced_main_commit:\s*([0-9a-f]{7,40})/i)
if (!baseMatch) fail('docs/main-sync.md 缺少 last_synced_main_commit')
if (!/last_synced_at:\s*\d{4}-\d{2}-\d{2}/.test(syncDoc)) {
  fail('docs/main-sync.md 缺少 last_synced_at: YYYY-MM-DD')
}
for (const heading of ['同步流程', '差异台账']) {
  if (!syncDoc.includes(heading)) fail(`docs/main-sync.md 缺少「${heading}」章节`)
}

// 2) 关键同步锚点
const anchors = [
  ['functions/_shared/compliance.ts', '增值税发票', '合规词：发票'],
  ['functions/_shared/compliance.ts', '合同编号', '合规词：合同'],
  ['functions/_shared/compliance.ts', 'COMPLIANCE_REJECTED', '整图拒绝错误码'],
  ['functions/_shared/edit-run.ts', 'assertCompliant', '改字前合规门调用（edit-run）'],
  ['functions/download.ts', 'CHUNK_BASE64_LENGTH = 64 * 1024', '下载 64KB 分片'],
  ['functions/repo.ts', 'repo:stars:v1:', 'Star 代理缓存键前缀'],
  ['web/src/router/index.ts', 'scrollBehavior', '路由切换回页首'],
  ['web/src/pages/ResultPage.vue', 'width: fit-content', '结果页滑块容器贴合原图'],
  ['web/src/components/RepoStar.vue', 'prefers-reduced-motion', 'Star 动效尊重减弱动画'],
  ['web/src/lib/api.ts', 'prefetchImageDataUrl', '结果图单飞缓存/预热 API'],
]
for (const [rel, needle, label] of anchors) {
  const content = read(rel)
  if (content !== '' && !content.includes(needle)) {
    fail(`同步锚点丢失：${label}（${rel} 中未找到 \`${needle}\`）`)
  }
}

// 3) README 测试文件数与实际一致
const readme = read('README.md')
for (const needle of ['近期同步', 'main-sync.md', 'sync:check']) {
  if (!readme.includes(needle)) fail(`README 缺少同步说明：${needle}`)
}
const readmeCount = readme.match(/（(\d+)\s*个测试文件\s*\/\s*(\d+)\s*条用例）/)
const actualTestFiles = [
  ...listTestFiles(path.join(ROOT, 'functions')),
  ...listTestFiles(path.join(ROOT, 'web', 'src')),
]
if (!readmeCount) {
  fail('README 未找到测试读数「（N 个测试文件 / M 条用例）」')
} else if (Number(readmeCount[1]) !== actualTestFiles.length) {
  fail(
    `README 测试文件数已过期：README=${readmeCount[1]}，实际=${actualTestFiles.length}（用例数请在 bun run test 后同步）`
  )
}

// 4) 可选：主工程自基线以来是否有未决策提交
if (args.mainRepo !== '') {
  const mainRepo = path.resolve(process.cwd(), args.mainRepo)
  if (!existsSync(path.join(mainRepo, '.git'))) {
    fail(`--main-repo 不是 git 仓库：${mainRepo}`)
  } else if (baseMatch) {
    const base = baseMatch[1]
    try {
      execFileSync('git', ['-C', mainRepo, 'cat-file', '-e', `${base}^{commit}`], { stdio: 'ignore' })
    } catch {
      fail(`主工程仓库中找不到基线提交 ${base}`)
    }
    try {
      const out = execFileSync(
        'git',
        ['-C', mainRepo, 'log', '--oneline', `${base}..HEAD`, '--', 'functions', 'web', 'scripts', 'README.md', 'package.json'],
        { encoding: 'utf8' }
      ).trim()
      if (out !== '') {
        const lines = out.split('\n')
        const message =
          `主工程自 ${base} 以来有 ${lines.length} 条改动未在 docs/main-sync.md 决策：\n` +
          lines.map((l) => `  - ${l}`).join('\n') +
          '\n请逐条标记「已同步 / 待同步 / 不适用」，再更新 last_synced_main_commit。'
        if (args.warnOnly) warnings.push(message)
        else fail(message)
      }
    } catch (err) {
      fail(`读取主工程提交失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }
}

for (const warning of warnings) console.warn(`[WARN] ${warning}`)
if (failures.length > 0) {
  for (const msg of failures) console.error(`[FAIL] ${msg}`)
  console.error(`\nsync:check 失败：${failures.length} 项`)
  process.exit(1)
}
console.log(
  `[OK] sync:check 通过：锚点 ${anchors.length} 项，测试文件 ${actualTestFiles.length} 个，` +
    `基线 ${baseMatch?.[1] ?? 'n/a'}${args.mainRepo === '' ? '（未传 --main-repo，跳过主工程提交差量检查）' : ''}`
)