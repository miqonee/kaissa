<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { ChatMessage } from 'shared';
import AppIcon from './AppIcon.vue';
import { useI18n } from '../stores/i18n';

defineProps<{ message: ChatMessage }>();
const i18n = useI18n();
const label = computed(() => i18n.locale === 'en' ? 'DuoChess administrator' : 'Администратор DuoChess');
const bubble = ref<{left: string; top: string}>();
const trigger = ref<HTMLButtonElement>();
function show() {
  const box = trigger.value?.getBoundingClientRect();
  if (!box) return;
  bubble.value = {
    left: Math.max(8, Math.min(box.left - 100, window.innerWidth - 238)) + 'px',
    top: (box.top > 76 ? box.top - 68 : box.bottom + 5) + 'px',
  };
  document.addEventListener('pointerdown', outside);
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
  window.addEventListener('keydown', escape, true);
}
function outside(e: Event) { if (!trigger.value?.contains(e.target as Node)) hide(); }
function escape(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); hide(); } }
function hide() {
  bubble.value = undefined;
  document.removeEventListener('pointerdown', outside);
  window.removeEventListener('scroll', hide, true);
  window.removeEventListener('resize', hide);
  window.removeEventListener('keydown', escape, true);
}
onBeforeUnmount(hide);
</script>

<template>
  <span>{{ message.username }}<button v-if="message.spectator && message.adminSpectator"
    ref="trigger" class="chat-crown" type="button" :aria-label="label" :aria-expanded="!!bubble"
    @mouseenter="show" @mouseleave="hide" @focus="show" @blur="hide" @click.stop="show">
    <AppIcon name="crown" :size="17" :stroke-width="2.1" />
  </button>: <Teleport to="body"><span v-if="bubble" role="tooltip" class="admin-tip" :style="bubble">
    <strong>{{ label }}</strong>{{ i18n.locale === 'en' ? 'Watching this game' : 'Наблюдает за партией' }}
  </span></Teleport></span>
</template>

<style scoped>
button.chat-crown { display:inline-grid; place-items:center; vertical-align:middle; margin:-4px 0 -3px 2px; padding:2px; min-height:24px; width:24px; height:24px; border:none; background:none; color:var(--gold, #c28b33); box-shadow:none; }
button.chat-crown:is(:hover,:focus-visible) { background:color-mix(in srgb,currentColor 13%,transparent); }
.admin-tip { position:fixed; z-index:2000; display:grid; gap:1px; border:1px solid var(--line); background:var(--surface); color:var(--ink-2); padding:10px 13px; border-radius:12px; box-shadow:0 6px 24px #0002; width:230px; font-size:12px; pointer-events:none; }
.admin-tip strong { color:var(--ink); font-size:13px; }
</style>
