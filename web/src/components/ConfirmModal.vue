<script setup lang="ts">
/** 通用确认弹窗：遮罩 + 卡片 + 动画（HistoryPage 清空确认等处统一用）。 */
withDefaults(
  defineProps<{
    title: string
    confirmText?: string
    cancelText?: string
    danger?: boolean
  }>(),
  { confirmText: '确认', cancelText: '取消', danger: false }
)

const emit = defineEmits<{
  (e: 'confirm'): void
  (e: 'close'): void
}>()
</script>

<template>
  <Transition name="modal">
    <div class="modal-mask" @click.self="emit('close')">
      <div class="modal" role="dialog" aria-modal="true">
        <h3>{{ title }}</h3>
        <div class="modal-body">
          <slot />
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" type="button" @click="emit('close')">{{ cancelText }}</button>
          <button class="btn confirm-btn" :class="danger ? 'confirm-danger' : 'btn-primary'" type="button" @click="emit('confirm')">
            {{ confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(5, 8, 15, 0.6);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  padding: 24px;
}
html[data-theme='light'] .modal-mask { background: rgba(28, 35, 51, 0.45); }
.modal {
  background: var(--surface-solid);
  border: 1px solid var(--border-strong);
  border-radius: 18px;
  padding: 22px;
  width: 100%;
  max-width: 340px;
  box-shadow: var(--shadow-lg);
  animation: modal-pop 260ms var(--ease-out);
}
@keyframes modal-pop {
  from { opacity: 0; transform: scale(0.92) translateY(10px); }
}
.modal h3 { margin: 0 0 8px; font-size: 16px; }
.modal-body { font-size: 13px; }
.modal-actions { display: flex; gap: 10px; margin-top: 20px; }
.modal-actions .btn { flex: 1; min-height: 42px; font-size: 14px; }
.confirm-danger {
  background: var(--danger);
  color: #fff;
  box-shadow: 0 4px 14px rgba(251, 113, 133, 0.35);
}
.modal-enter-active, .modal-leave-active { transition: opacity 220ms; }
.modal-enter-from, .modal-leave-to { opacity: 0; }
</style>
