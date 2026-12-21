<script setup lang="ts">
/**
 * 明暗主题切换：html[data-theme] 是唯一真相源（index.html 内联脚本预置，避免闪烁）。
 * 手动选择持久化到 localStorage('ite_theme')；未手动选择时跟随系统。
 */
import { onBeforeUnmount, ref, watch } from 'vue'

const theme = ref<'dark' | 'light'>(
  document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
)

const mq = window.matchMedia('(prefers-color-scheme: light)')
const onSystemChange = () => {
  // 只有用户从未手动选择时才跟随系统
  if (localStorage.getItem('ite_theme') === null) {
    theme.value = mq.matches ? 'light' : 'dark'
  }
}
mq.addEventListener('change', onSystemChange)
onBeforeUnmount(() => mq.removeEventListener('change', onSystemChange))

watch(
  theme,
  (value) => {
    document.documentElement.dataset.theme = value
    try {
      localStorage.setItem('ite_theme', value)
    } catch {
      /* 隐私模式写入失败可接受：本次会话内仍生效 */
    }
  },
  { immediate: true }
)

function toggle() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
}
</script>

<template>
  <button class="theme-toggle" type="button" :title="theme === 'dark' ? '切换到亮色' : '切换到暗色'" @click="toggle">
    <Transition name="tt" mode="out-in">
      <svg v-if="theme === 'dark'" key="moon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
      <svg v-else key="sun" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="4" />
        <line x1="12" y1="2" x2="12" y2="4" />
        <line x1="12" y1="20" x2="12" y2="22" />
        <line x1="4.93" y1="4.93" x2="6.34" y2="6.34" />
        <line x1="17.66" y1="17.66" x2="19.07" y2="19.07" />
        <line x1="2" y1="12" x2="4" y2="12" />
        <line x1="20" y1="12" x2="22" y2="12" />
        <line x1="4.93" y1="19.07" x2="6.34" y2="17.66" />
        <line x1="17.66" y1="6.34" x2="19.07" y2="4.93" />
      </svg>
    </Transition>
  </button>
</template>

<style scoped>
.theme-toggle {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  transition: all 200ms var(--ease-out);
  margin-left: 6px;
  flex-shrink: 0;
}
.theme-toggle:hover {
  color: var(--primary);
  border-color: var(--primary);
  background: var(--primary-soft);
  transform: rotate(15deg);
}
.tt-enter-active, .tt-leave-active { transition: all 180ms var(--ease-out); }
.tt-enter-from { opacity: 0; transform: scale(0.5) rotate(-90deg); }
.tt-leave-to { opacity: 0; transform: scale(0.5) rotate(90deg); }
@media (max-width: 640px) {
  .theme-toggle { width: 28px; height: 28px; margin-left: 2px; }
}
</style>
