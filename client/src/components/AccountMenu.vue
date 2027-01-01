
<script setup lang="ts">
import CompactPopover from './CompactPopover.vue';
import AppIcon from './AppIcon.vue';
import { useI18nStore } from '../stores/i18n';
import type { PublicUser } from 'shared';
defineProps<{ user: PublicUser; connection: string; connectionLabel: string }>();
defineEmits<{ logout: [] }>();
import { useCollection } from '../collection/store';
import { useMyTableStore } from '../stores/myTable';
const collection = useCollection();
const table = useMyTableStore();
const i18n = useI18nStore();
const t = (ru: string, en: string) => i18n.locale === 'en' ? en : ru;
</script>
<template>
  <CompactPopover :label="t('Аккаунт: ', 'Account: ') + user.username" :panel-label="t('Действия с аккаунтом', 'Account actions')"
    trigger-class="header-control me-link account-trigger" :width="176" below-header>
    <template #trigger>
      <AppIcon name="user" :size="18" />
      <span class="me-name">{{ user.username }}</span>
      <span v-if="user.isGuest" class="profile-label">{{ t('Гость', 'Guest') }}</span>
      <span class="conn-indicator" :class="connection" role="status" :aria-label="connectionLabel"><span class="conn-dot" /></span>
      <AppIcon class="select-chevron select-chevron--compact" name="chevron-down" />
    </template>
    <template #default="{ close }">
      <div class="account-actions">
        <router-link v-if="user.isGuest" class="account-row" @click="close(false)"
          :to="{ name: 'login', query: { claim: '1', ...(i18n.locale === 'en' ? { lang: 'en' } : {}),
            ...($route.name === 'game' ? { redirect: $route.fullPath } : {}) } }">
          <AppIcon name="pencil" :size="16" /> {{ t('Сохранить аккаунт', 'Save account') }}
        </router-link>
        <router-link class="account-row" :to="i18n.localizedPage('/players/' + encodeURIComponent(user.username))" @click="close(false)">
          <AppIcon name="user" :size="16" /> {{ t('Профиль', 'Profile') }}
        </router-link>
        <button v-if="collection.clubYear && table.connected && table.snapshot.state.phase==='none'" class="account-row year-link"
          type="button" aria-haspopup="dialog" @click="close(true); collection.openYear()">
          <AppIcon name="book-open" :size="16" />
          <span>{{ collection.mine?.season ? t('Итоги года','Year in review') : t('Итоги клуба','Club review') }}
            <small>{{ t('По 10 января','Through January 10') }}</small>
          </span>
        </button>
        <hr />
        <button class="account-row sign-out" type="button" @click="$emit('logout')">
          <AppIcon name="log-out" :size="16" /> {{ t('Выйти', 'Sign out') }}
        </button>
      </div>
    </template>
  </CompactPopover>
</template>
<style scoped>
.account-actions {padding:5px;}
.account-row {display:flex;align-items:center;justify-content:flex-start;gap:8px;width:100%;min-height:44px;padding:6px 8px;margin:0;border:1px solid transparent;border-radius:var(--r-s);background:none;color:var(--ink);font:600 13px/1.2 var(--font-ui);text-decoration:none;}
.account-row:hover {background:var(--surface-inset);}
.account-row svg {flex:none;color:var(--ink-2);}
.account-row.sign-out svg {color:var(--bad);}
.account-row.sign-out:hover {color:var(--bad);background:var(--bad-soft);}
hr {margin:0 6px;border:0;border-top:1px solid var(--line);}
.year-link { line-height:1.28; text-align:left; white-space:normal; min-height:54px }
.year-link small { display:block; color:var(--ink-2); font-size:12px; margin-top:3px; font-weight:400 }
</style>

