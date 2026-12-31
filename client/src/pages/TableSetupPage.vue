<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { GAME_MODES, supportsShuffledStart, type CreateLobbyPayload, type GameMode, type LobbySummary } from 'shared';
import { accountApi } from '../api/rest';
import { tableError, withTableAdmission } from '../composables/tableAdmission';
import { usePageSeo } from '../composables/useSeo';
import { useAuthStore } from '../stores/auth';
import { useI18nStore } from '../stores/i18n';
import CreateLobbyModal from '../components/CreateLobbyModal.vue';

const route = useRoute(), router = useRouter(), auth = useAuthStore(), i18n = useI18nStore();
const invite = computed(() => route.name === 'table-invite');
const joining = computed(() => invite.value || route.query.action === 'join');
const en = computed(() => i18n.locale === 'en');
const title = computed(() => joining.value ? (en.value ? 'Join a table' : 'Войти за стол') : i18n.t.createModal.title);
const mode = computed(() => GAME_MODES.includes(route.query.mode as GameMode) ? route.query.mode as GameMode : 'team');
const layout = computed(() => route.query.layout === 'shuffled' && supportsShuffledStart(mode.value) ? 'shuffled' : 'standard');
usePageSeo({ title, canonical: '/table-setup', noindex: true });
const code = ref(typeof route.params.code === 'string' ? route.params.code : '');
const busy = ref(false), error = ref('');
const codeField = ref<HTMLInputElement>();
let alive = true;
onBeforeUnmount(() => { alive = false; });
onMounted(() => { if (joining.value && !invite.value) codeField.value?.focus(); });

function close() { return router.replace(i18n.localizedPage('/')); }
async function atTable(payload: CreateLobbyPayload | { code: string }) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  const origin = router.currentRoute.value.fullPath;
  const current = () => alive && router.currentRoute.value.fullPath === origin;
  try {
    await auth.ensureGuest();
    const id = auth.user?.id;
    if (!id || !current()) return;
    const client = accountApi(id);
    const result = await withTableAdmission(en.value, replace =>
      client.post<{ lobby: LobbySummary }>('code' in payload ? '/api/lobbies/join' : '/api/lobbies', { ...payload, replace }),
      () => current() && auth.user?.id === id);
    if (result && current() && id === auth.user?.id) {
      await router.replace(i18n.localizedPage('/lobby/' + result.lobby.id));
    }
  } catch (e) { if (current()) error.value = tableError(e, en.value); }
  finally { busy.value = false; }
}
function join() {
  const value = code.value.trim().toUpperCase();
  if (value) void atTable({ code: value });
}
</script>
<template>
  <section v-if="joining" class="panel table-setup-panel" aria-labelledby="table-setup-title">
    <h1 id="table-setup-title">{{ title }}</h1>
    <p class="dim">{{ invite ? (en ? 'This invite gives you a seat if there’s room.' : 'По приглашению можно занять свободное место.') :
      (en ? 'Enter the six-character code shared by the host.' : 'Введите шестизначный код, которым поделился хозяин стола.') }}</p>
    <form @submit.prevent="join">
      <template v-if="!invite">
        <label class="field-label" for="table-access-code">{{ i18n.t.home.tableCodePlaceholder }}</label>
        <input id="table-access-code" ref="codeField" v-model="code" class="mono" type="text" autocomplete="off"
          autocapitalize="characters" spellcheck="false" maxlength="6" minlength="6" required :disabled="busy" @input="error = ''" />
      </template>
      <div class="table-setup-actions">
        <button type="submit" class="primary" :disabled="busy || !code.trim()">{{ i18n.t.home.joinTable }}</button>
        <button type="button" class="ghost" :disabled="busy" @click="close">{{ i18n.t.createModal.cancelBtn }}</button>
      </div>
      <p v-if="error" class="table-error" role="alert">{{ error }}</p>
    </form>
  </section>
  <CreateLobbyModal v-else :initial-mode="mode" :initial-layout="layout" :busy="busy" :error="error" @close="close" @create="atTable" />
</template>
<style scoped>
.table-setup-panel {width:min(100%, 420px); margin:clamp(24px,7vh,64px) auto; padding:clamp(16px,4vw,26px);}
.table-setup-panel h1 {font-size:clamp(23px,4vw,29px);margin-bottom:6px;}
.table-setup-panel form {margin-top:16px;}
.table-setup-actions {display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;}
.table-setup-actions button {min-height:44px;}
.table-error {color:var(--bad);margin-top:10px;}
</style>
