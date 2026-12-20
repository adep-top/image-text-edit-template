<script setup lang="ts">
/** 区块标题：渐变方点 + 标题 + 右侧可选徽标（如「12 行」）。 */
defineProps<{
  title: string
}>()
</script>

<template>
  <h2 class="section-title">
    <span class="title-dot" aria-hidden="true" />
    <span class="title-text">{{ title }}</span>
    <slot />
  </h2>
</template>

<style scoped>
.section-title {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 14px;
  font-size: 15px;
  font-weight: 700;
}
.title-dot {
  width: 8px;
  height: 8px;
  border-radius: 3px;
  background: var(--primary-grad);
  box-shadow: 0 2px 6px var(--primary-glow);
  flex-shrink: 0;
}
.title-text { flex-shrink: 0; }
</style>
