
<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useRoute } from 'vue-router';
import { lobbyCapacity } from 'shared';
import { useMyTableStore } from '../stores/myTable';
import { useAuthStore } from '../stores/auth';
import { useI18nStore } from '../stores/i18n';
import { useToast } from '../stores/toast';
import CompactPopover from './CompactPopover.vue';
import AppIcon from './AppIcon.vue';

const route = useRoute(), table = useMyTableStore(), auth = useAuthStore(), i18n = useI18nStore(), toast = useToast();
const en = computed(() => i18n.locale === 'en');
const t = (ru: string, english: string) => en.value ? english : ru;
const phase = computed(() => table.snapshot.state.phase);
const lobby = computed(() => table.snapshot.lobby);
const game = computed(() => table.snapshot.gameId);
const label = computed(() => t('Мой стол', 'My table'));
const capacity = computed(() => lobby.value ? lobbyCapacity(lobby.value.mode) : 4);
const players = computed(() => [...(lobby.value?.players ?? [])].sort((a, b) => Number(b.userId === auth.user?.id) - Number(a.userId === auth.user?.id)));
const title = computed(() => lobby.value ? (lobby.value.rematchOf != null ? t('Повторная партия', 'Rematch') : lobby.value.name) : t('Вы за столом', 'You’re at a table'));
const status = computed(() => !table.connected ? t('Переподключаемся…', 'Reconnecting…') : phase.value === 'playing' ? t('Ваша партия идёт', 'Your game is in progress') :
  phase.value === 'starting' ? t('Партия начинается', 'The match is starting') : t('Ожидание начала', 'Waiting to start'));
const aria = computed(() => label.value + ': ' + status.value + (lobby.value ? t(', мест занято ', ', occupied seats ') + players.value.length + '/' + capacity.value : ''));
const to = computed(() => i18n.localizedPage(phase.value === 'playing' && game.value ? '/game/' + game.value : lobby.value ? '/lobby/' + lobby.value.id : '/my-table'));
const visible = computed(() => phase.value !== 'none' && !(phase.value === 'playing' && game.value === Number(route.params.id) && route.name === 'game'));
const error = ref('');
async function act(type: 'leave' | 'ready', close: (focus?: boolean) => void) {
  error.value = '';
  if (await table.act(type, !table.snapshot.ownReady)) {
    if (type === 'leave') {
      close(false);
      toast.show(t('Вы покинули стол', 'You left the table'));
      await nextTick();
      document.querySelector<HTMLElement>('.account-trigger, .brand')?.focus();
    }
  } else {
    error.value = t('Стол изменился или нет связи. Проверьте состояние и попробуйте ещё раз.', 'The table changed or connection was lost. Check again before retrying.');
  }
}
</script>

<template>
  <CompactPopover v-if="visible" :label="aria" :panel-label="label" trigger-class="header-control my-table-trigger" :width="306">
    <template #trigger>
      <span class="table-dots" :class="{ neutral: !lobby }" aria-hidden="true">
        <i v-for="n in capacity" :key="n" :class="{ open: lobby && n > players.length }" />
      </span>
      <span class="my-table-label" aria-hidden="true">{{ label }}</span>
      <AppIcon class="my-table-chevron" name="chevron-down" :size="12" aria-hidden="true" />
    </template>
    <template v-if="lobby" #preview>
      <p class="table-status">{{ status }} · {{ players.length }}/{{ capacity }}</p>
      <ul class="table-roster">
        <li v-for="p in players" :key="p.userId"><strong>{{ p.username }}</strong><span :class="{ ready: p.ready }">{{ p.ready ? t('Готов', 'Ready') : t('Не готов', 'Not ready') }}</span></li>
      </ul>
    </template>
    <template #default="{ close }">
      <div class="table-heading">
        <div><h2>{{ phase === 'playing' ? status : title }}</h2><p v-if="phase !== 'playing'" class="table-status">{{ status }}</p></div>
        <span v-if="lobby" class="table-count mono">{{ players.length }}/{{ capacity }}</span>
      </div>
      <ul v-if="lobby" class="table-roster">
        <li v-for="p in players" :key="p.userId" :class="{ mine: p.userId === auth.user?.id }">
          <strong :title="p.username">{{ p.username }} <small v-if="p.userId === auth.user?.id">{{ t('Вы', 'You') }}</small></strong>
          <span :class="{ ready: p.ready }">{{ p.ready ? t('Готов', 'Ready') : t('Не готов', 'Not ready') }}</span>
        </li>
      </ul>
      <p v-if="error" class="table-error" role="status">{{ error }}</p>
      <div class="table-actions">
        <button v-if="!table.connected" type="button" @click="table.refresh">{{ t('Проверить связь', 'Check connection') }}</button>
        <router-link v-if="phase !== 'starting'" class="return-table" :to="to" @click="close(false)">
          {{ phase === 'playing' ? t('К партии', 'Resume match') : t('К столу', 'Back to table') }} <AppIcon name="arrow-right" :size="13" />
        </router-link>
        <button v-if="table.snapshot.canReady" type="button" :disabled="table.busy || !table.connected"
          :aria-pressed="table.snapshot.ownReady" @click="act('ready', close)">{{ t('Я готов', 'I’m ready') }}</button>
        <button v-if="phase === 'waiting' || phase === 'starting'" type="button" class="leave-table" :disabled="table.busy || !table.connected"
          @click="act('leave', close)"><AppIcon name="log-out" :size="14" /> {{ t('Покинуть стол', 'Leave table') }}</button>
      </div>
    </template>
  </CompactPopover>
</template>

<style scoped>
.table-heading {display:flex;align-items:baseline;justify-content:space-between;gap:.5rem;padding:11px 14px 4px;}
.table-heading h2 {font-size:19px;line-height:1.15;overflow-wrap:anywhere;}
.table-status, .table-count {font-size:12px;color:var(--ink-2);margin:2px 0 0;}
.table-roster {list-style:none;padding:0;margin:5px 13px 6px;}
.table-roster li {display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 5px;min-height:25px;color:var(--ink-2);}
.table-roster strong {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink);}
.table-roster small {font-weight:500;color:var(--ink-2);}
.table-roster span {flex:none;font-size:12px;}
.table-roster .mine {background:var(--surface-inset);border-radius:4px;}
.table-roster .ready {color:var(--ok);}
.table-actions {display:flex;justify-content:space-between;flex-wrap:wrap;gap:0 2px;border-top:1px solid var(--line);padding:0 8px;margin-top:4px;}
.table-actions :is(button,a) {display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:44px;min-width:44px;padding:0 5px;background:none;border:1px solid transparent;border-radius:var(--r-s);margin:0;color:var(--ink);font:600 12px/1.15 var(--font-ui);}
.table-actions :is(button,a):hover {background:var(--surface-inset);}
.table-actions button[aria-pressed=true], .table-actions .return-table {color:var(--ok);}
.table-actions .leave-table {color:var(--ink-2);}
.leave-table svg {color:var(--bad);}
.table-error {margin:4px 13px 6px;color:var(--bad);font-size:12px;}
.table-dots {display:flex;align-items:center;gap:3px;color:var(--ok);}
.table-dots i {width:5px;height:5px;background:currentColor;border:1px solid transparent;border-radius:50%;}
.table-dots i.open {background:none;border-color:var(--ink-3);}
@media (max-width:640px), (orientation:landscape) and (max-height:600px) {
  .my-table-label,.my-table-chevron {display:none;}
  .table-dots.neutral {display:grid;grid-template-columns:repeat(2,5px);gap:3px;}
}
</style>

