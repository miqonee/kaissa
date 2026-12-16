
<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { useMyTableStore } from '../stores/myTable';
const root = ref<HTMLElement | null>(null), table = useMyTableStore();
onMounted(() => { table.gameHost = root.value; });
onBeforeUnmount(() => { if (table.gameHost === root.value) table.gameHost = null; });
</script>
<template><span ref="root" class="my-table-game-host" /></template>

