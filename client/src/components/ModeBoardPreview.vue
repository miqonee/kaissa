<script setup lang="ts">
import { computed } from 'vue';
import { isMultiplayer, modeGuide, MultiChess, supportsShuffledStart, type GameMode, type StartLayout } from 'shared';
import { useI18n } from '../stores/i18n';
import MultiBoard from './MultiBoard.vue';
import OpeningBoard from './OpeningBoard.vue';

const props = defineProps<{ mode: GameMode; startLayout?: StartLayout }>();
const i18n = useI18n();
const guide = computed(() => modeGuide(props.mode, i18n.locale));
const exampleRank = 'bnrqknrb';
const shuffled = computed(() => props.startLayout === 'shuffled' && supportsShuffledStart(props.mode));
const previewFen = computed(() => shuffled.value && isMultiplayer(props.mode)
  ? MultiChess.create(props.mode, exampleRank).serialize() : null);
</script>

<template>
  <div class="mode-preview" :class="mode" role="img" :aria-label="`${guide.name}: ${guide.board}. ${guide.players}`">
    <MultiBoard :locale="i18n.locale" v-if="isMultiplayer(mode)" :mode="mode" :fen="previewFen" mini aria-hidden="true" />
    <div v-else class="standard-boards" aria-hidden="true">
      <OpeningBoard v-for="board in (mode === 'bughouse' || mode === 'duo-clash' ? 2 : 1)" :key="board"
        :back-rank="shuffled ? exampleRank.toUpperCase() : undefined" />
    </div>
    <p v-if="shuffled" class="preview-note">{{ i18n.locale === 'en' ? 'Example only · the setup is drawn when the match starts' : 'Пример: конкретная расстановка выпадет при старте партии' }}</p>
    <div v-else-if="mode === 'double'" class="preview-legend">
      <span><i class="yellow"></i><i class="red"></i>{{ i18n.locale === 'en' ? 'Team 1' : 'Команда 1' }}</span>
      <span><i class="green"></i><i class="blue"></i>{{ i18n.locale === 'en' ? 'Team 2' : 'Команда 2' }}</span>
    </div>
    <p v-else-if="mode === 'duo-clash'" class="preview-note">{{ i18n.locale === 'en' ? 'Two duels. Split wins lead to a final. Unrated.' : 'Две дуэли. Если у каждой команды по победе, играем финал 1×1. Без рейтинга.' }}</p>
    <p v-else-if="mode === 'bughouse'" class="preview-note">{{ i18n.locale === 'en' ? 'Captures go to your partner’s board' : 'Взятые фигуры переходят на доску напарника' }}</p>
    <p v-else-if="mode.startsWith('crazyhouse')" class="preview-note">{{ i18n.locale === 'en' ? 'Captured pieces become a reserve for drops' : 'Взятые фигуры — ваш резерв для постановки' }}</p>
  </div>
</template>

<style scoped>
.mode-preview { width: 100%; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: var(--gap-xs); }
.mode-preview :deep(svg) { pointer-events: none; }
.mode-preview :deep(.multi-board-wrap) { width: min(100%, 220px); }
.mode-preview.double :deep(.multi-board-wrap) { width: 100%; max-width: 420px; }
.mode-preview.double :deep(svg) { border-radius: var(--r-xs); overflow: hidden; }
.standard-boards { display: flex; justify-content: center; gap: var(--gap-s); width: 100%; }
.standard-boards svg { width: min(100%, 200px); min-width: 0; aspect-ratio: 1; border-radius: var(--r-xs); overflow: hidden; box-shadow: 0 3px 12px #0002; }
:is(.bughouse,.duo-clash) .standard-boards svg { width: calc((100% - var(--gap-s)) / 2); }
.preview-note { margin: 0; font-size: 11px; color: var(--ink-2); text-align: center; }
.preview-legend { display: flex; justify-content: center; flex-wrap: wrap; gap: 16px; font-size: 11px; color: var(--ink-2); }
.preview-legend span { display: inline-flex; align-items: center; gap: 4px; }
i { width: 9px; height: 9px; border-radius: 50%; }
.yellow { background: #eab308; } .red { background: #dc2626; } .green { background: #16a34a; } .blue { background: #2563eb; }
</style>
