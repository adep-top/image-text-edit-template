<script setup lang="ts">
/**
 * 撒花庆祝：改字成功后播放一次。
 * 用法：ref 拿到实例后调 play()；粒子为 DOM span + CSS 动画，播完自动清理。
 */
import { ref } from 'vue'

interface Piece {
  id: number
  x: number
  delay: number
  duration: number
  drift: number
  rotate: number
  color: string
  shape: 'rect' | 'dot'
  size: number
}

const host = ref<HTMLDivElement | null>(null)
const pieces = ref<Piece[]>([])
const playing = ref(false)
let nextId = 0

const PALETTE = ['#a594ff', '#22d3ee', '#34d399', '#fb7185', '#fbbf24']

function play() {
  if (playing.value) return
  playing.value = true
  const count = 30
  const batch: Piece[] = []
  for (let i = 0; i < count; i += 1) {
    batch.push({
      id: nextId++,
      x: 12 + Math.random() * 76, // 撒花源点横向位置（vw%）
      delay: Math.random() * 0.5,
      duration: 1.9 + Math.random() * 1.4,
      drift: (Math.random() - 0.5) * 26, // 水平漂移 px 幅度
      rotate: (Math.random() - 0.5) * 900,
      color: PALETTE[Math.floor(Math.random() * PALETTE.length)] ?? '#a594ff',
      shape: Math.random() > 0.4 ? 'rect' : 'dot',
      size: 7 + Math.random() * 6,
    })
  }
  pieces.value = batch
  // 全部动画结束后清空（最长 duration+delay ≈ 3.8s）
  window.setTimeout(() => {
    pieces.value = []
    playing.value = false
  }, 4000)
}

defineExpose({ play })
</script>

<template>
  <div v-if="pieces.length > 0" ref="host" class="confetti-host" aria-hidden="true">
    <span
      v-for="piece in pieces"
      :key="piece.id"
      class="piece"
      :class="piece.shape"
      :style="{
        left: `${piece.x}vw`,
        animationDelay: `${piece.delay}s`,
        animationDuration: `${piece.duration}s`,
        background: piece.color,
        width: piece.shape === 'rect' ? `${piece.size * 0.55}px` : `${piece.size}px`,
        height: `${piece.size}px`,
        ['--drift' as string]: `${piece.drift}px`,
        ['--rot' as string]: `${piece.rotate}deg`,
      }"
    />
  </div>
</template>

<style scoped>
.confetti-host {
  position: fixed;
  inset: 0;
  top: -40px;
  z-index: 90;
  pointer-events: none;
  overflow: hidden;
}
.piece {
  position: absolute;
  top: 0;
  border-radius: 2px;
  opacity: 0;
  animation: confetti-fall cubic-bezier(0.3, 0.6, 0.7, 1) forwards;
}
.piece.dot { border-radius: 50%; }
@keyframes confetti-fall {
  0% { opacity: 0; transform: translate3d(0, 0, 0) rotate(0deg); }
  6% { opacity: 1; }
  100% {
    opacity: 0;
    transform: translate3d(var(--drift, 0px), 105vh, 0) rotate(var(--rot, 540deg));
  }
}
</style>
