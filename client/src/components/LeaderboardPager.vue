<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../stores/i18n';

const props = defineProps<{ page: number; pageSize: number; total: number; bottom?: boolean }>();
defineEmits<{ change: [page: number] }>();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const pages = computed(() => Math.ceil(props.total / props.pageSize));
const first = computed(() => (props.page - 1) * props.pageSize + 1);
const last = computed(() => Math.min(props.page * props.pageSize, props.total));
const visible = computed(() => {
  const start = Math.max(1, Math.min(props.page - 2, pages.value - 4));
  return Array.from({ length: Math.min(5, pages.value) }, (_, i) => start + i);
});
</script>

<template>
  <div class="standings-bar">
    <span :role="bottom ? undefined : 'status'">
      <template v-if="pages > 1">
        {{ en ? 'Players' : 'Игроки' }}
        <strong>{{ first === last ? first : first + '–' + last }}</strong> {{ en ? 'of' : 'из' }} <strong>{{ total }}</strong>
      </template>
      <template v-else>{{ en ? 'Total players' : 'Всего игроков' }} <strong>{{ total }}</strong></template>
    </span>
    <nav v-if="pages > 1" :aria-label="en ? 'Leaderboard pages' : 'Страницы рейтинга'">
      <button type="button" :disabled="page === 1" :aria-label="en ? 'Previous page' : 'Предыдущая страница'" @click="$emit('change', page - 1)">‹</button>
      <button v-for="n of visible" :key="n" type="button" :class="{ primary: n === page }"
        :aria-label="(en ? 'Page ' : 'Страница ') + n" :aria-current="n === page ? 'page' : undefined"
        @click="n !== page && $emit('change', n)">{{ n }}</button>
      <button type="button" :disabled="page === pages" :aria-label="en ? 'Next page' : 'Следующая страница'" @click="$emit('change', page + 1)">›</button>
    </nav>
  </div>
</template>

<style scoped>
.standings-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--gap-xs);
  padding: var(--gap-s) var(--panel-pad);
  border-top: 1px solid var(--line);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: var(--ink-2);
}
strong { color: var(--ink); }
nav { display: flex; flex-wrap: wrap; gap: var(--gap-xxs); }
button { min-width: var(--control-size); min-height: var(--control-size); padding: 4px 8px; }
button:first-child, button:last-child { font-size: 22px; line-height: 1; }
@media (max-width: 640px) {
  .standings-bar { justify-content: center; }
  nav { justify-content: center; }
  button { min-width: clamp(32px, 10.5vw, 44px); }
}
</style>
