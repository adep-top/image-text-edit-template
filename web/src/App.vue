<script setup lang="ts">
import { onMounted, ref, watchEffect } from 'vue'
import { RouterView } from 'vue-router'
import { toastState } from './lib/toast'
import { APP_NAME } from './lib/env'
import { REPO_URL } from './lib/repo'
import RepoStar from './components/RepoStar.vue'
import ThemeToggle from './components/ThemeToggle.vue'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'

const toastHost = ref<HTMLDivElement | null>(null)
const showRepoLink = /^https?:\/\//i.test(REPO_URL)

watchEffect(() => {
  document.title = `${APP_NAME} · AI 无痕改字`
})

onMounted(() => {
  // toast 挂载点就绪（样式在全局 style 中定义）
  void toastHost
})
</script>

<template>
  <div class="app-shell">
    <div class="bg-decor" aria-hidden="true">
      <div class="bg-grid" />
      <div class="blob blob-1" />
      <div class="blob blob-2" />
      <div class="blob blob-3" />
    </div>

    <header class="app-header glass">
      <router-link to="/" class="brand" :aria-label="`${APP_NAME}首页`">
        <span class="brand-logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 19l7-7 3 3-7 7-3-3z" />
            <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
            <path d="M2 2l7.586 7.586" />
            <circle cx="11" cy="11" r="2" />
          </svg>
        </span>
        <span class="brand-name">{{ APP_NAME }}</span>
        <span class="brand-tag">AI</span>
      </router-link>
      <nav class="header-nav">
        <router-link to="/history" class="nav-history" aria-label="历史作品" title="历史作品">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="nav-icon">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
          <span class="nav-label">历史作品</span>
        </router-link>
        <ThemeToggle />
        <RepoStar />
      </nav>
    </header>

    <main class="page-host">
      <RouterView v-slot="{ Component }">
        <Transition name="page" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>

    <footer class="app-footer">
      <span>仅供合法创作与娱乐使用 · 严禁用于伪造证件、票据、合同、公章</span>
      <template v-if="showRepoLink">
        <span class="footer-sep" aria-hidden="true">·</span>
        <a :href="REPO_URL" class="footer-link" target="_blank" rel="noopener noreferrer">源码已开源</a>
      </template>
    </footer>

    <!-- 全局 toast -->
    <div ref="toastHost" class="toast-host">
      <TransitionGroup name="toast">
        <div
          v-for="item in toastState.items"
          :key="item.id"
          class="toast-item"
          :class="`toast-${item.type}`"
          @click="toastState.items.splice(toastState.items.findIndex((t) => t.id === item.id), 1)"
        >
          <span class="toast-dot" />
          <span class="toast-text">{{ item.text }}</span>
        </div>
      </TransitionGroup>
    </div>
  </div>
</template>

<style>
/* ============ 布局 ============ */
.app-shell {
  position: relative;
  max-width: 1180px;
  min-height: 100vh;
  margin: 0 auto;
  padding: 0 18px 36px;
  display: flex;
  flex-direction: column;
}

.app-header {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  margin: 14px 0 16px;
  border-radius: 14px;
  background: var(--glass);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(14px) saturate(1.4);
  -webkit-backdrop-filter: blur(14px) saturate(1.4);
  box-shadow: var(--shadow-sm);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  flex-shrink: 0;
  font-size: 18px;
  font-weight: 700;
  color: var(--text);
  text-decoration: none;
  letter-spacing: 0.3px;
  white-space: nowrap;
}
.brand-logo {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  color: #fff;
  background: var(--primary-grad);
  box-shadow: 0 3px 10px var(--primary-glow);
  transition: transform 320ms var(--ease-out);
}
.brand:hover .brand-logo { animation: logo-jelly 520ms var(--ease-out); }
@keyframes logo-jelly {
  0% { transform: scale(1); }
  30% { transform: scale(1.18) rotate(-6deg); }
  55% { transform: scale(0.92) rotate(4deg); }
  75% { transform: scale(1.06) rotate(-2deg); }
  100% { transform: scale(1); }
}
.brand-tag {
  display: inline-block;
  padding: 2px 7px;
  font-size: 10px;
  font-weight: 700;
  color: var(--primary);
  background: var(--primary-soft);
  border-radius: 5px;
  letter-spacing: 0.5px;
}

.header-nav {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.header-nav a {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  color: var(--muted);
  text-decoration: none;
  padding: 7px 13px;
  border-radius: 9px;
  white-space: nowrap;
  transition: all var(--animate-dur) var(--ease-out);
}
.nav-icon { opacity: 0.7; }
.header-nav a:hover { color: var(--primary); background: var(--primary-soft); }
.header-nav a.router-link-active {
  color: var(--primary);
  background: var(--primary-soft);
  box-shadow: inset 0 0 0 1px var(--primary-soft);
}

.page-host { flex: 1; }

.app-footer {
  margin-top: 28px;
  padding: 18px 4px 0;
  text-align: center;
  font-size: 11px;
  color: var(--muted);
  line-height: 1.7;
  border-top: 1px dashed var(--border-strong);
}
.footer-sep { margin: 0 6px; opacity: 0.6; }
.footer-link { display: inline-block; padding: 6px 6px; color: var(--muted); text-decoration: none; transition: color var(--animate-dur) var(--ease-out); }
.footer-link:hover { color: var(--primary); }

/* ============ 移动端（≤640px）：页头单行不折行、不溢出 ============ */
@media (max-width: 640px) {
  .app-header { padding: 10px 12px; gap: 6px; }
  .brand { font-size: 16px; gap: 6px; letter-spacing: 0; }
  .brand-logo { width: 28px; height: 28px; border-radius: 8px; }
  .brand-tag { display: none; }
  .header-nav { gap: 2px; }
  /* 历史入口收为纯图标（保留 aria-label / title），避免 4 字文案挤压右侧入口 */
  .header-nav a.nav-history { padding: 7px; }
  .header-nav a.nav-history .nav-label { display: none; }
}
@media (max-width: 400px) {
  .brand { font-size: 15px; }
}
@media (max-width: 480px) {
  .app-shell { padding: 0 12px 32px; }
}
</style>