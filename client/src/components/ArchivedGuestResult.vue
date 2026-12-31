<script setup lang="ts">
import { computed, ref } from 'vue';
import type { GuestMatchReceipt } from 'shared';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import GuestReward from '../collection/GuestReward.vue';
import GuestNotice from './GuestNotice.vue';
import GameReplayModal from './GameReplayModal.vue';

const props = defineProps<{ result: GuestMatchReceipt }>();
const auth = useAuthStore();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const change = computed(() => props.result.after - props.result.before);
const showReplay = ref(false);
</script>

<template>
  <section class="panel guest-result">
    <header>
      <p class="eyebrow">{{ en ? 'Four-player chess' : 'Шахматы на четверых' }} · #{{ result.gameId }}</p>
      <h1>{{ en ? 'Standings' : 'Итоги партии' }}</h1>
    </header>
    <dl class="guest-result__scores">
      <div><dt>{{ en ? 'Your place' : 'Ваше место' }}</dt><dd>{{ result.place }} {{ en ? 'of 4' : 'из 4' }}</dd></div>
      <div>
        <dt>{{ en ? 'Preliminary guest Elo' : 'Предварительный гостевой Elo' }}</dt>
        <dd class="guest-result__rating">{{ result.before }} → {{ result.after }} <small>({{ change > 0 ? '+' : '' }}{{ change }})</small></dd>
      </div>
    </dl>
    <GuestReward v-if="auth.user?.isGuest" place="result" :game-id="result.gameId" save-guest-rating>
      <GuestNotice save-guest-rating />
    </GuestReward>
    <div class="guest-result__actions">
      <button v-if="auth.user && !auth.user.isGuest" @click="showReplay = true">{{ en ? 'Watch replay' : 'Смотреть повтор' }}</button>
      <router-link to="/" class="button ghost">{{ en ? 'To lobby' : 'К столам' }}</router-link>
    </div>
    <GameReplayModal v-if="showReplay && auth.user && !auth.user.isGuest" :game-id="result.gameId" @close="showReplay = false" />
  </section>
</template>

<style scoped>
.guest-result { width: min(100%, 42rem); margin-inline: auto; padding: clamp(1rem, 4vw, 2rem); }
.guest-result h1 { margin: .25rem 0 1rem; }
.guest-result__scores { display: flex; flex-wrap: wrap; gap: 1rem 2.5rem; margin: 0 0 1.25rem; }
.guest-result__scores dt { color: var(--ink-2); font-size: .875rem; }
.guest-result__scores dd { margin: .25rem 0 0; font-size: 1.25rem; font-variant-numeric: tabular-nums; }
.guest-result__rating small { font-size: .85em; }
.guest-result__actions { display: flex; flex-wrap: wrap; gap: .5rem; }
</style>
