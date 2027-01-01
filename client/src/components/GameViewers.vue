<script setup lang="ts">
import { computed, ref, useId, watch, type CSSProperties } from 'vue';
import { getSocket } from '../api/socket';
import { useConnectionStore } from '../stores/connection';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ gameId: number; inline?: boolean }>();
const conn = useConnectionStore();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const label = computed(() => en.value ? 'Spectators' : 'Зрители');
const count = computed(() => conn.viewers[props.gameId]);
const names = ref<string[] | null>();
const guests = computed(() => count.value - (names.value?.length ?? 0));
const root = ref<HTMLElement>();
const listId = useId();
const position = ref<CSSProperties>();
const open = computed(() => !!position.value);

function show() {
  const box = root.value?.getBoundingClientRect();
  if (!box || box.bottom < 0 || box.top > window.innerHeight) return close();
  position.value = {
    '--trigger-left': box.left + 'px',
    ...(box.top > window.innerHeight / 2
      ? { bottom: window.innerHeight - box.top + 'px' }
      : { top: box.bottom + 'px' }),
  };
}

function close() { position.value = undefined; }
function focus(event: FocusEvent) {
  if ((event.target as HTMLElement).matches(':focus-visible')) show();
}
function outside(event: Event) {
  if (!root.value?.contains(event.target as Node)) close();
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape') close();
}

watch(open, (visible, _, onCleanup) => {
  if (!visible) return;
  const controller = new AbortController();
  const { signal } = controller;
  document.addEventListener('pointerdown', outside, { signal });
  document.addEventListener('focusin', outside, { signal });
  document.addEventListener('keydown', escape, { signal });
  window.addEventListener('resize', close, { signal });
  if (props.inline) window.addEventListener('scroll', show, { signal, capture: true, passive: true });
  onCleanup(() => controller.abort());
});

// Fetch only while visible. Ignore late replies after closing or a roster change.
watch([open, count, () => props.gameId], ([visible, total, id], _, onCleanup) => {
  names.value = undefined;
  if (total == null) return close();
  if (!visible || !total) return;
  let current = true;
  onCleanup(() => { current = false; });
  getSocket().timeout(4000).emit('game:viewer-names', id, (error, result) => {
    if (current) names.value = error ? null : result;
  });
});
</script>

<template>
  <Teleport to="body" :disabled="inline">
    <div v-if="count != null" ref="root" class="viewers" :class="{ inline }"
      @pointerenter="$event.pointerType === 'mouse' && show()"
      @pointerleave="$event.pointerType === 'mouse' && close()">
      <button type="button" class="viewer-trigger" :aria-label="`${label}: ${count}`"
        :aria-expanded="open" :aria-describedby="open ? listId : undefined"
        @focus="focus"
        @click="open ? close() : show()">
        <AppIcon name="eye" :size="16" />{{ count }}
      </button>
      <div v-if="open" class="viewer-popover" :style="position">
        <div :id="listId" class="viewer-list" role="tooltip" aria-live="polite">
          <strong>{{ label }}</strong>
          <span v-if="!count">{{ en ? 'No spectators yet' : 'Пока нет зрителей' }}</span>
          <span v-else-if="names === undefined">{{ en ? 'Loading…' : 'Загрузка…' }}</span>
          <span v-else-if="names === null">{{ en ? 'List unavailable' : 'Список недоступен' }}</span>
          <ul v-else>
            <li v-for="name in names" :key="name" dir="auto">{{ name }}</li>
            <li v-if="guests > 0" class="dim">{{ en ? 'Guests' : 'Гости' }} · {{ guests }}</li>
          </ul>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.viewers {
  position: fixed;
  bottom: calc(12px + env(safe-area-inset-bottom));
  left: max(12px, env(safe-area-inset-left));
  z-index: 12;
  display: flex;
  flex: none;
}
.viewers.inline { position: static; justify-self: start; }
.viewer-trigger {
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-2);
  border-radius: var(--r-pill);
  font: 600 12px var(--font-ui);
  font-variant-numeric: tabular-nums;
  box-shadow: var(--shadow-s);
}
.inline .viewer-trigger { border-color: transparent; background: none; box-shadow: none; padding: 3px 6px; }
.viewer-trigger:is(:hover, :focus-visible, [aria-expanded=true]) { color: var(--accent); background: var(--surface-inset); }
.viewer-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.viewer-popover {
  --list-width: min(200px, 100vw - 16px);
  position: fixed;
  z-index: 61;
  width: var(--list-width);
  left: clamp(8px, var(--trigger-left), 100vw - var(--list-width) - 8px);
  /* Keep the gap hoverable when moving to the scrollable list. */
  padding-block: 6px;
}
.viewer-list {
  max-height: min(260px, 42dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--surface);
  color: var(--ink-2);
  border: 1px solid var(--line-2);
  border-radius: var(--r-m);
  box-shadow: var(--shadow-m);
  font-size: 13px;
  padding: 10px 12px;
}
.viewer-list strong { display: block; color: var(--ink); margin-bottom: 4px; }
.viewer-list ul { list-style: none; padding: 0; margin: 0; }
.viewer-list li { padding-block: 3px; overflow-wrap: anywhere; }
@media (max-width: 640px), (max-height: 500px) {
  .viewers:not(.inline) { bottom: calc(6px + env(safe-area-inset-bottom)); left: max(6px, env(safe-area-inset-left)); }
  .viewer-trigger { padding: 5px 8px; }
}
</style>
