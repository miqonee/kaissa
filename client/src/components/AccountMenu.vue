
<script setup lang="ts">
import CompactPopover from './CompactPopover.vue';
import AppIcon from './AppIcon.vue';
import { useI18nStore } from '../stores/i18n';
import type { PublicUser } from 'shared';
defineProps<{ user: PublicUser; connection: string; connectionLabel: string }>();
defineEmits<{ logout: [] }>();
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
      <AppIcon name="chevron-down" :size="11" />
    </template>
    <template #default="{ close }">
      <div class="account-actions">
        <router-link class="account-row" :to="i18n.localizedPage('/players/' + encodeURIComponent(user.username))" @click="close(false)">
          <AppIcon name="user" :size="16" /> {{ t('Профиль', 'Profile') }}
        </router-link>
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
</style>

