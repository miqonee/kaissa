<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{ backRank?: string }>(), { backRank:'RNBQKBNR' });
const cells = computed(() => Array.from({ length:64 }, (_, n) => {
  const x = n % 8, y = Math.floor(n / 8);
  const role = y === 0 || y === 7 ? props.backRank[x] : y === 1 || y === 6 ? 'P' : null;
  return { x, y, light:(x + y) % 2 === 0, piece:role ? (y < 2 ? 'b' : 'w') + role : null };
}));
</script>

<template>
  <svg viewBox="0 0 8 8">
    <g v-for="(cell, index) in cells" :key="index" :transform="`translate(${cell.x} ${cell.y})`">
      <rect width="1" height="1" :fill="cell.light ? 'var(--board-light)' : 'var(--board-dark)'" />
      <image v-if="cell.piece" :href="`/pieces/cburnett/${cell.piece}.svg`" x=".06" y=".06" width=".88" height=".88" />
    </g>
    <slot />
  </svg>
</template>
