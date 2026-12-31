
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { RematchProgress } from 'shared';
import AppIcon from './AppIcon.vue';
import { accountApi } from '../api/rest';
import { getSocket } from '../api/socket';
import { useAuthStore } from '../stores/auth';
import { useI18nStore } from '../stores/i18n';
import { tableError, withTableAdmission } from '../composables/tableAdmission';

const props = defineProps<{ gameId: number }>();
const auth = useAuthStore(), i18n = useI18nStore(), router = useRouter(), socket = getSocket();
const t = (ru: string, en: string) => i18n.locale === 'en' ? en : ru;
const state = ref<RematchProgress | null>(null);
const busy = ref(false), error = ref(''), unavailable = ref(false);
let serial = 0, mounted = true;
async function refresh() {
  const n = ++serial, uid = auth.user?.id, gameId = props.gameId;
  unavailable.value = false;
  if (!uid) { state.value = null; return; }
  try {
    const value = await accountApi(uid).get<RematchProgress>('/api/games/' + gameId + '/rematch');
    if (n === serial && uid === auth.user?.id && gameId === props.gameId) state.value = value;
  } catch {
    if (n === serial) { state.value = null; unavailable.value = true; }
  }
}
function changed(gameId: number) { if (gameId === props.gameId) void refresh(); }
function disconnected() { serial++; state.value = null; unavailable.value = true; }
onMounted(() => { socket.on('rematch:changed', changed); socket.on('connect', refresh); socket.on('disconnect', disconnected); void refresh(); });
watch(() => [auth.user?.id, props.gameId], () => { state.value = null; void refresh(); });
onBeforeUnmount(() => { mounted = false; serial++; socket.off('rematch:changed', changed); socket.off('connect', refresh); socket.off('disconnect', disconnected); });
async function enter() {
  const uid = auth.user?.id, gameId = props.gameId, from = router.currentRoute.value.path;
  if (!uid || busy.value) return;
  const current = () => mounted && uid === auth.user?.id && gameId === props.gameId && from === router.currentRoute.value.path;
  if (state.value?.selfJoined && state.value.phase === 'waiting') return router.push(i18n.localizedPage('/my-table'));
  busy.value = true; error.value = '';
  try {
    const res = await withTableAdmission(i18n.locale === 'en', replace => accountApi(uid).post<{ lobbyId: string }>('/api/games/' + gameId + '/rematch', { replace }), current);
    if (res && current()) await router.push(i18n.localizedPage('/lobby/' + res.lobbyId));
  } catch (e) { if (current()) { error.value = tableError(e, i18n.locale === 'en'); void refresh(); } }
  finally { busy.value = false; }
}
</script>
<template>
  <div class="rematch-action">
    <router-link v-if="state?.gameId" class="button primary" :to="i18n.localizedPage('/game/' + state.gameId)">{{ t('К партии', 'Resume match') }}</router-link>
    <p v-else-if="state?.phase === 'started'" class="dim" role="status">{{ t('Реванш начался', 'Rematch started') }}</p>
    <button v-else-if="unavailable" type="button" class="ghost" @click="refresh">{{ t('Проверить реванш снова', 'Retry rematch status') }}</button>
    <button v-else type="button" class="primary" :disabled="busy || !state || state.phase === 'starting'" @click="enter">
      <AppIcon name="rematch" :size="16" />
      {{ state?.phase === 'starting' ? t('Партия начинается…', 'Starting match…') :
        state?.selfJoined ? t('К столу реванша', 'Back to rematch') :
        state?.phase === 'waiting' ? t('Войти в реванш', 'Join rematch') : t('Реванш', 'Rematch') }}
      <span v-if="state && state.phase !== 'starting'" class="mono" aria-hidden="true">{{ state.joined }}/{{ state.total }}</span>
    </button>
    <span v-if="state && state.phase !== 'started'" class="rematch-count" role="status" aria-live="polite">
      <span class="visually-hidden">{{ state.joined }} {{ t('из', 'of') }} {{ state.total }} {{ t('игроков заняли место', 'players joined') }} </span>
      <span v-if="state.bots > 0">+ {{ state.bots }} {{ t('боты', 'bots') }}</span>
    </span>
    <span v-else-if="!state" class="visually-hidden" role="status">{{ t('Счётчик ожидает связи', 'Waiting for the rematch count') }}</span>
    <p v-if="error" role="status" class="rematch-error">{{ error }}</p>
  </div>
</template>
<style scoped>
.rematch-action {display:flex;align-items:center;gap:6px 9px;flex-wrap:wrap;}
.rematch-action :is(button,a) {min-height:44px;}
.rematch-count {color:var(--ink-2);font-size:12px;}
.rematch-action p {margin:0;}
.rematch-error {color:var(--bad);}
.visually-hidden {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
</style>

