<script setup lang="ts">
import AppIcon from './AppIcon.vue';
</script>

<template>
  <span class="select-field">
    <slot />
    <AppIcon class="select-chevron" name="chevron-down" />
  </span>
</template>

<style scoped>
.select-field {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
}
:slotted(select) {
  -webkit-appearance: none;
  appearance: none;
  min-width: 0;
  padding-inline-end: 38px;
  text-overflow: ellipsis;
}
:slotted(select:enabled) { cursor: pointer; }
.select-chevron {
  position: absolute;
  inset-inline-end: 11px;
}
select:disabled + .select-chevron { opacity: .45; }
</style>
