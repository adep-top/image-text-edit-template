<script setup lang="ts">
/**
 * 顶栏「开源 + Star」入口 pill（源自 adep-open-source 技能规范，naive-ui 换成纯 CSS 实现）。
 * 硬要求：星数取不到就静默隐藏数字，按钮照常可点；星数走 api.github.com + 6h 缓存。
 */
import { computed, onMounted, ref } from 'vue'
import { REPO_URL } from '../lib/env'

const REPO_URL_VALUE = REPO_URL
const REPO_STARS_CACHE = 'ite-template.repo.stars.v1'
const REPO_STARS_TTL = 6 * 60 * 60 * 1000

const githubUrl = computed(() => /^https?:\/\//i.test(REPO_URL_VALUE) ? REPO_URL_VALUE : '')
const repoApi = computed(() => {
  const matched = /^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(REPO_URL_VALUE)
  return matched === null ? '' : `https://api.github.com/repos/${matched[1]}/${matched[2]}`
})

const repoStars = ref<number | null>(null)
const repoStarsText = computed(() => {
  const n = repoStars.value
  if (typeof n !== 'number') return ''
  if (n < 1000) return String(n)
  return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}k`
})

async function loadRepoStars() {
  if (repoApi.value === '') return
  try {
    const cached = JSON.parse(localStorage.getItem(REPO_STARS_CACHE) || 'null') as { count?: number; at?: number } | null
    if (cached && typeof cached.count === 'number' && typeof cached.at === 'number' && Date.now() - cached.at < REPO_STARS_TTL) {
      repoStars.value = cached.count
      return
    }
  } catch {
    /* 缓存坏了按未命中处理 */
  }
  try {
    const resp = await fetch(repoApi.value, { headers: { accept: 'application/vnd.github+json' } })
    if (!resp.ok) return
    const data = (await resp.json()) as { stargazers_count?: number }
    if (typeof data.stargazers_count === 'number') {
      repoStars.value = data.stargazers_count
      localStorage.setItem(REPO_STARS_CACHE, JSON.stringify({ count: data.stargazers_count, at: Date.now() }))
    }
  } catch {
    /* 无网络 / GitHub 不可达：保持隐藏，不占位、不报错 */
  }
}

onMounted(() => {
  void loadRepoStars()
})
</script>

<template>
  <a
    v-if="githubUrl !== ''"
    class="repo-link"
    :href="githubUrl"
    target="_blank"
    rel="noopener noreferrer"
    :aria-label="repoStarsText ? `GitHub 开源仓库（${repoStarsText} 个 Star）` : 'GitHub 开源仓库'"
  >
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>
    <span class="repo-link-text">开源</span>
    <span v-if="repoStarsText" class="repo-stars">
      <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M8 1.6l1.9 3.85 4.25.62-3.08 3 .73 4.23L8 11.3l-3.8 2-.73-4.23-3.08-3 4.25-.62L8 1.6Z" /></svg>
      {{ repoStarsText }}
    </span>
    <span class="repo-tip" role="tooltip">
      <strong>喜欢就点个 Star ⭐</strong>
      <span v-if="repoStars === 0">还没有人点 Star，欢迎你来做第一个。</span>
      <span v-else-if="repoStarsText">已有 {{ repoStarsText }} 个 Star。</span>
      <span>如果这个模板帮到了你，去 GitHub 点一下 Star，给作者一点继续维护的动力。</span>
    </span>
  </a>
</template>

<style scoped>
.repo-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
  font-size: 12px;
  line-height: 1.4;
  white-space: nowrap;
  text-decoration: none;
  transition: color 0.15s, border-color 0.15s, background 0.15s;
}
.repo-link:hover { color: var(--primary); border-color: var(--primary); background: var(--primary-soft); }
.repo-stars {
  display: inline-flex; align-items: center; gap: 3px; margin-left: 5px;
  padding-left: 7px; border-left: 1px solid var(--border-strong); color: #e2a93b;
  font-variant-numeric: tabular-nums;
}
.repo-tip {
  position: absolute; top: calc(100% + 8px); right: 0; z-index: 40;
  display: flex; flex-direction: column; gap: 3px; width: 232px;
  padding: 10px 12px; border-radius: 10px;
  background: var(--surface-solid); border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-sm);
  font-size: 12px; line-height: 1.55; font-weight: 400; color: var(--muted);
  opacity: 0; visibility: hidden; transform: translateY(-4px);
  transition: opacity 0.15s, transform 0.15s, visibility 0.15s;
  pointer-events: none;
}
.repo-link:hover .repo-tip, .repo-link:focus-visible .repo-tip { opacity: 1; visibility: visible; transform: translateY(0); }
.repo-tip strong { color: #e2a93b; font-size: 12px; }
@media (max-width: 560px) {
  .repo-link { padding: 5px 7px; gap: 0; }
  .repo-link-text { display: none; }
  .repo-tip { display: none; }
}
</style>