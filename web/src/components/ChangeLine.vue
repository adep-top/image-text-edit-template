<script setup lang="ts">
/** 「改前 → 改后」一行摘要：ResultPage / HistoryPage 各复制过两三份，此为统一实现。 */
defineProps<{
  original: string
  replacement: string
}>()
</script>

<template>
  <p class="change-line">
    <span class="tag">改字</span>
    <span class="text-old">{{ original }}</span>
    <span class="arrow">
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></svg>
    </span>
    <span class="text-new">{{ replacement }}</span>
  </p>
</template>

<style scoped>
.change-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13px;
  margin: 12px 0 0;
  padding: 10px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
}
.tag {
  font-size: 11px;
  color: var(--primary);
  background: var(--primary-soft);
  padding: 2px 7px;
  border-radius: 20px;
  font-weight: 600;
  flex-shrink: 0;
}
.text-old { color: var(--muted); text-decoration: line-through; word-break: break-all; }
.arrow { color: var(--primary); opacity: 0.6; display: inline-flex; }
.text-new { color: var(--text); font-weight: 700; word-break: break-all; }
</style>
