<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ fen: string }>();
const pieces = computed(() => {
  // The live card only displays piece placement. Turn, castling, and
  // crazyhouse reserves belong to the real board, not this thumbnail.
  const rows = (props.fen.trim().split(/\s/, 1)[0] ?? '').split('[', 1)[0].replaceAll('~', '').split('/');
  if (rows.length !== 8) return [];
  const result: { x: number; y: number; name: string }[] = [];
  for (const [y, row] of rows.entries()) {
    let x = 0;
    for (const char of row) {
      if (/^[1-8]$/.test(char)) {
        x += Number(char);
      } else if (/^[prnbqk]$/i.test(char) && x < 8) {
        const role = char.toUpperCase();
        result.push({ x, y, name: (char === role ? 'w' : 'b') + role });
        x++;
      } else return [];
    }
    if (x !== 8) return [];
  }
  return result;
});
</script>

<template>
  <svg class="home-board-preview" viewBox="0 0 8 8" aria-hidden="true" focusable="false">
    <image
      v-for="{ x, y, name } in pieces"
      :key="y * 8 + x"
      :href="`/pieces/cburnett/${name}.svg`"
      :x="x" :y="y" width="1" height="1"
    />
  </svg>
</template>

<style scoped>
.home-board-preview {
  display: block;
  width: 100%;
  min-width: 0;
  aspect-ratio: 1;
  border-radius: 4px;
  overflow: hidden;
  pointer-events: none;
  background-color: var(--board-light);
  background-image: repeating-conic-gradient(var(--board-dark) 0% 25%, var(--board-light) 0% 50%);
  background-size: 25% 25%;
}
</style>
