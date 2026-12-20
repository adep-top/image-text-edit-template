<script setup lang="ts">
/**
 * 三步流程条（上传 → 改字 → 完成）。
 * EditPage / ResultPage 之前各复制一份，此为统一实现。
 */
const props = defineProps<{
  /** 当前步骤：1 上传 / 2 改字 / 3 完成。 */
  step: number
  /** 第三步标签。 */
  thirdLabel?: string
}>()
</script>

<template>
  <div class="stepper">
    <div class="step-item" :class="{ done: props.step > 1, active: props.step === 1 }">
      <span class="step-badge">
        <svg v-if="props.step > 1" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        <template v-else>1</template>
      </span>
      <span class="step-label">上传</span>
    </div>
    <div class="step-line" :class="{ filled: props.step > 1 }" />
    <div class="step-item" :class="{ done: props.step > 2, active: props.step === 2 }">
      <span class="step-badge">
        <svg v-if="props.step > 2" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        <template v-else>2</template>
      </span>
      <span class="step-label">改字</span>
    </div>
    <div class="step-line" :class="{ filled: props.step > 2 }" />
    <div class="step-item" :class="{ active: props.step === 3 }">
      <span class="step-badge">
        <template v-if="props.step < 3">3</template>
        <svg v-else viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
      </span>
      <span class="step-label">{{ props.thirdLabel ?? '完成' }}</span>
    </div>
  </div>
</template>

<style scoped>
.stepper {
  display: flex;
  align-items: center;
  margin: 4px 0 16px;
  padding: 12px 16px;
  background: var(--surface-solid);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: var(--shadow-sm);
}
.step-item { display: flex; align-items: center; gap: 6px; }
.step-badge {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 700;
  color: var(--muted);
  background: var(--primary-soft);
  transition: all 240ms var(--ease-out);
}
.step-item.active .step-badge {
  color: #fff;
  background: var(--primary-grad);
  box-shadow: 0 3px 10px var(--primary-glow);
}
.step-item.done .step-badge { color: var(--success); background: var(--success-soft); }
.step-label { font-size: 12px; color: var(--muted); transition: color 240ms; }
.step-item.active .step-label { color: var(--text); font-weight: 600; }
.step-line { flex: 1; height: 2px; margin: 0 8px; border-radius: 2px; background: var(--border); }
.step-line.filled { background: var(--primary); opacity: 0.4; }
</style>
