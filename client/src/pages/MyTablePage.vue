
<script setup lang="ts">
import { watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { useMyTableStore } from '../stores/myTable';
import { useI18nStore } from '../stores/i18n';
import { usePageSeo } from '../composables/useSeo';
const a=useAuthStore(), table=useMyTableStore(), i18n=useI18nStore(), router=useRouter();
const t=(ru:string,en:string)=>i18n.locale==='en'?en:ru;
usePageSeo({ title: () => t('Мой стол | DuoChess','My table | DuoChess'), noindex: true });
watch(() => [table.connected, table.snapshot] as const, ([online, value]) => {
  if (!online) return;
  if (value.gameId) void router.replace(i18n.localizedPage('/game/' + value.gameId));
  else if (value.lobby) void router.replace(i18n.localizedPage('/lobby/' + value.lobby.id));
}, { immediate:true });
</script>
<template>
  <section class="panel empty">
    <h1>{{ t('Мой стол','My table') }}</h1>
    <p role="status">{{ !a.checked || (a.user && !table.connected) ? t('Проверяем ваш стол…','Checking your table…') : t('Сейчас у вас нет стола.','You don’t have a table right now.') }}</p>
    <router-link class="button" :to="i18n.localizedPage('/')">{{ t('К списку столов','Back to tables') }}</router-link>
  </section>
</template>

