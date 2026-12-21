<script setup lang="ts">
/**
 * 顶栏「开源 + Star」入口 pill（参照 music-reel / adep-open-source 技能规范，用项目主题令牌实现）。
 *
 * - GitHub mark + 「开源」+ 星数徽标，悬停/聚焦出「喜欢就点个 Star」浮层；
 * - 星数来自同源 /api/repo?repo=...（服务端 KV 缓存 6h，浏览器再 localStorage 缓存 6h，按 repo 分键）；
 * - REPO_URL 可配置（data.yml）：非 GitHub 地址时只保留跳转入口、不请求星数；
 * - 硬要求：星数取不到就静默隐藏数字，按钮照常可点；0 星文案写「欢迎你来做第一个」；
 * - 窄屏（≤640px）隐藏「开源」文字只留图标 + 星数；极窄屏只留图标；
 * - 尊重 prefers-reduced-motion：关掉位移与星星弹跳动画。
 */
import { computed, onMounted, ref } from 'vue'
import { formatStars, REPO_STARS_TTL, REPO_URL, repoApiUrl, repoCacheKey } from '../lib/repo'

const githubUrl = /^https?:\/\//i.test(REPO_URL) ? REPO_URL : ''
const repoApi = repoApiUrl(REPO_URL)

const repoStars = ref<number | null>(null)
const starsText = computed(() => formatStars(repoStars.value))

async function loadRepoStars(): Promise<void> {
  if (repoApi === '') return
  const cacheKey = repoCacheKey(REPO_URL)
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null') as { count?: number; at?: number } | null
    if (cached && typeof cached.count === 'number' && typeof cached.at === 'number' && Date.now() - cached.at < REPO_STARS_TTL) {
      repoStars.value = cached.count
      return
    }
  } catch {
    /* 缓存坏了按未命中处理 */
  }
  try {
    const resp = await fetch(repoApi, { headers: { accept: 'application/json' } })
    if (!resp.ok) return
    const data = (await resp.json()) as { stars?: unknown }
    if (typeof data?.stars === 'number') {
      repoStars.value = data.stars
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ count: data.stars, at: Date.now() }))
      } catch {
        /* 隐私模式写不了缓存：忽略 */
      }
    }
  } catch {
    /* 无网络 / 上游不可达：保持隐藏 */
  }
}

onMounted(() => {
  void loadRepoStars()
})
</script>

<template>
  <span v-if="githubUrl !== ''" class="repo-wrap">
    <a
      class="repo-pill"
      :href="githubUrl"
      target="_blank"
      rel="noopener noreferrer"
      :aria-label="starsText ? `GitHub 开源仓库（${starsText} 个 Star）` : 'GitHub 开源仓库'"
    >
      <svg class="repo-mark" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <path
          fill="currentColor"
          d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
        />
      </svg>
      <span class="repo-pill-text">开源</span>
      <span v-if="starsText !== ''" class="repo-stars">
        <svg class="repo-star-icon" viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
          <path fill="currentColor" d="M8 1.6l1.9 3.85 4.25.62-3.08 3 .73 4.23L8 11.3l-3.8 2-.73-4.23-3.08-3 4.25-.62L8 1.6Z" />
        </svg>
        <span class="repo-stars-num">{{ starsText }}</span>
      </span>
    </a>
    <span class="repo-tip" role="tooltip">
      <strong class="repo-tip-title">喜欢就点个 Star ⭐</strong>
      <span v-if="repoStars === 0">还没有人点 Star，欢迎你来做第一个。</span>
      <span v-else-if="starsText !== ''">已有 {{ starsText }} 个 Star。</span>
      <span>如果这个模板帮到了你，去 GitHub 点一下 Star，给作者一点继续维护的动力。</span>
    </span>
  </span>
</template>

<style scoped>
.repo-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}
/* 覆盖 .header-nav a 的通用链接样式，做成独立 pill（次级操作，不抢主按钮注意力） */
.header-nav a.repo-pill,
.repo-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  transition:
    color var(--animate-dur) var(--ease-out),
    border-color var(--animate-dur) var(--ease-out),
    background var(--animate-dur) var(--ease-out),
    transform var(--animate-dur) var(--ease-out),
    box-shadow var(--animate-dur) var(--ease-out);
}
.header-nav a.repo-pill:hover,
.header-nav a.repo-pill:focus-visible,
.repo-pill:hover,
.repo-pill:focus-visible {
  color: var(--text);
  border-color: var(--primary);
  background: var(--primary-soft);
  transform: translateY(-1px);
  box-shadow: 0 4px 14px var(--primary-glow);
  outline: none;
}
.repo-mark {
  opacity: 0.82;
  transition: opacity var(--animate-dur) var(--ease-out), transform var(--animate-dur) var(--ease-out);
}
.repo-wrap:hover .repo-mark {
  opacity: 1;
  transform: rotate(-8deg) scale(1.06);
}
.repo-stars {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 2px;
  padding-left: 7px;
  border-left: 1px solid var(--border-strong);
  color: var(--star-gold);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.repo-star-icon {
  transform-origin: center;
}
.repo-wrap:hover .repo-star-icon {
  animation: repo-star-pop 650ms var(--ease-out);
}
@keyframes repo-star-pop {
  0% { transform: scale(1) rotate(0deg); }
  35% { transform: scale(1.4) rotate(-16deg); }
  70% { transform: scale(0.95) rotate(10deg); }
  100% { transform: scale(1) rotate(0deg); }
}

/* 求 Star 浮层：贴右边缘向下展开，带淡入 + 轻微下滑缩放动画 */
.repo-tip {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 70;
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 238px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: var(--surface-solid);
  box-shadow: var(--shadow-lg);
  color: var(--muted);
  font-size: 12px;
  line-height: 1.55;
  text-align: left;
  white-space: normal;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateY(-6px) scale(0.98);
  transform-origin: top right;
  transition:
    opacity 180ms var(--ease-out),
    transform 180ms var(--ease-out),
    visibility 180ms;
}
.repo-wrap:hover .repo-tip,
.repo-wrap:focus-within .repo-tip {
  opacity: 1;
  visibility: visible;
  transform: translateY(0) scale(1);
}
.repo-tip-title {
  color: var(--star-gold);
  font-size: 12px;
  font-weight: 700;
}

/* 窄屏：隐藏「开源」文字，只留图标 + 星数；极窄屏只留图标 */
@media (max-width: 640px) {
  .header-nav a.repo-pill,
  .repo-pill {
    height: 28px;
    min-width: 30px;
    padding: 0 8px;
    gap: 4px;
    justify-content: center;
  }
  .repo-pill-text {
    display: none;
  }
  .repo-stars {
    margin-left: 0;
    padding-left: 5px;
  }
  .repo-tip {
    width: 216px;
  }
}
@media (max-width: 375px) {
  .header-nav a.repo-pill,
  .repo-pill {
    padding: 0 7px;
  }
}
/* 极窄屏：收起星数只留 GitHub 图标，避免页头横向溢出 */
@media (max-width: 340px) {
  .repo-stars {
    display: none;
  }
  .header-nav a.repo-pill,
  .repo-pill {
    padding: 0 4px;
    min-width: 26px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .repo-pill,
  .repo-mark,
  .repo-tip {
    transition: none;
  }
  .repo-wrap:hover .repo-pill {
    transform: none;
  }
  .repo-wrap:hover .repo-mark,
  .repo-wrap:hover .repo-star-icon {
    animation: none;
    transform: none;
  }
}
</style>