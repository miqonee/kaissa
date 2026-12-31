<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ClashBoardId } from 'shared';
import { useDialog } from '../composables/useDialog';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ board: ClashBoardId; title: string; consequence: 'match' | 'duel' | 'final' }>();
const emit = defineEmits<{ close: []; confirm: [board: ClashBoardId] }>();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const root = ref<HTMLElement | null>(null);
useDialog(root, () => emit('close'));
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @click.self="emit('close')">
      <section ref="root" role="dialog" aria-modal="true" aria-labelledby="resign-title" aria-describedby="resign-note"
        class="panel resign-dialog" tabindex="-1">
        <h2 id="resign-title"><AppIcon name="flag" :size="19" />{{ title }}</h2>
        <p id="resign-note" v-if="consequence === 'match'">{{ en ? 'Resigning here loses the match for your team.' : 'Если сдаться сейчас, ваша команда проиграет весь матч.' }}</p>
        <p id="resign-note" v-else-if="consequence === 'final'">{{ en ? 'You will lose this duel. Your partner will play the final.' : 'Вы проиграете эту дуэль. Напарник сыграет в финале.' }}</p>
        <p id="resign-note" v-else>{{ en ? 'You will lose this duel. Your partner can still win the other one to reach the final.' : 'Вы проиграете эту дуэль. Если напарник победит, он выйдет в финал.' }}</p>
        <div>
          <button type="button" class="ghost" @click="emit('close')">{{ en ? 'Keep playing' : 'Играть дальше' }}</button>
          <button type="button" class="danger" @click="emit('confirm', props.board)">{{ en ? 'Resign' : 'Сдаться' }}</button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.resign-dialog { width:min(360px,calc(100vw - 28px)); padding:20px; }
h2, .resign-dialog div { display:flex; gap:10px; align-items:center; }
h2 { font:600 17px var(--font-ui); }
h2 svg { color:var(--bad); }
p { margin:12px 0 18px; color:var(--ink-2); }
.resign-dialog div { justify-content:flex-end; flex-wrap:wrap; }
</style>
