<script setup lang="ts">
import BrandMark from './components/BrandMark.vue';
import GuestNotice from './components/GuestNotice.vue';
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from './stores/auth';
import { useThemeStore } from './stores/theme';
import { useConnectionStore } from './stores/connection';
import { useI18nStore } from './stores/i18n';
import { useToast } from './stores/toast';
import { getSocket } from './api/socket';
import AppIcon from './components/AppIcon.vue';
import AppFooter from './components/AppFooter.vue';
import AccountMenu from './components/AccountMenu.vue';
import MyTableControl from './components/MyTableControl.vue';
import { useMyTableStore } from './stores/myTable';

import PrizeNotice from './collection/PrizeNotice.vue';
import { useCollection } from './collection/store';
const YearCards = defineAsyncComponent(() => import('./collection/YearCards.vue'));
const collection = useCollection();
const auth = useAuthStore();
const theme = useThemeStore();
const conn = useConnectionStore();
const toast = useToast();
const i18n = useI18nStore();
const route = useRoute(), table = useMyTableStore();
const desktopSpot = ref<HTMLElement | null>(null), phoneSpot = ref<HTMLElement | null>(null);
const compact = ref(false), gameBar = ref(false);
const target = computed(() => gameBar.value && table.gameHost ? table.gameHost : compact.value ? phoneSpot.value : desktopSpot.value);
const freeHome = computed(() => !!collection.uid && route.name === 'home' && table.connected && table.snapshot.state.phase === 'none');
const showGuestNotice = computed(() =>
  auth.user?.isGuest && route.name === 'profile' && route.params.username === auth.user.username &&
  table.connected && table.snapshot.state.phase === 'none',
);
watch([freeHome, () => collection.uid, () => table.connected], () => {
  if (freeHome.value || (collection.uid && table.connected && !collection.mine &&
    table.snapshot.state.phase === 'none' && route.name !== 'game' && !route.path.startsWith('/players/'))) {
    void collection.refresh();
  }
}, { immediate: true });
watch(() => table.snapshot.state.phase, phase => {
  if (phase !== 'none') collection.close();
});
watch(() => route.fullPath, () => collection.close());
function onReturn() {
  if (collection.uid && !document.hidden && (freeHome.value || route.path.startsWith('/players/'))) void collection.refresh();
}
onMounted(() => document.addEventListener('visibilitychange', onReturn));
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onReturn));
let media: MediaQueryList[] = [];
function measure() {
  compact.value = media[0]?.matches ?? false;
  gameBar.value = compact.value || media.slice(1).some(m => m.matches);
}
const langTarget = computed(() => i18n.locale === 'en' ? 'Switch to Russian' : 'Переключить на английский');
watch(() => [auth.user?.id, auth.user?.isGuest, auth.user?.username], () => table.bind(getSocket(), auth.user?.id));

onMounted(async () => {
  i18n.init();
  if (!auth.checked) {
    await auth.check();
  }
  table.bind(getSocket(), auth.user?.id);
  media = ['(max-width: 640px)', '(orientation: landscape) and (max-height: 500px)',
    '(orientation: landscape) and (max-height: 600px) and (max-width: 1100px)'].map(q => matchMedia(q));
  for (const m of media) m.addEventListener('change', measure);
  measure();
});
onBeforeUnmount(() => { for (const m of media) m.removeEventListener('change', measure); });

async function logout(): Promise<void> {
  if (auth.user?.isGuest && !confirm(i18n.locale === 'en' ? 'This guest has no password. Signing out removes access to these games. Save your account first to keep access. Sign out anyway?' : 'У гостя нет пароля. После выхода доступ к его партиям будет потерян. Чтобы сохранить доступ, сначала сохраните аккаунт. Всё равно выйти?')) return;
  try { await auth.logout(i18n.locale); }
  catch { toast.show(i18n.locale === 'en' ? 'Could not sign out. Try again.' : 'Не удалось выйти. Попробуйте ещё раз.'); }
}

const themeTitle = computed(() =>
  theme.current === 'dark' ? i18n.t.nav.themeLight : i18n.t.nav.themeDark,
);

const connLabel = computed(() => {
  switch (conn.state) {
    case 'connected':
      return i18n.t.nav.connConnected;
    case 'reconnecting':
      return i18n.t.nav.connReconnecting;
    case 'offline':
      return i18n.t.nav.connOffline;
    default:
      return i18n.t.nav.connConnecting;
  }
});
</script>

<template>
  <div class="app-shell">
    <header class="topbar ym-disable-clickmap">
      <div class="topbar-inner">
        <router-link :to="i18n.localizedPage('/')" class="brand" :aria-label="i18n.locale === 'en' ? 'DuoChess, home' : 'DuoChess, на главную'"
          :aria-current="route.path === '/' ? 'page' : undefined">
          <BrandMark />
          <span class="brand-name">{{ i18n.t.nav.brand }}</span>
          <span v-if="conn.online != null" class="online-count" :title="i18n.locale === 'en' ? 'Players online' : 'Игроков онлайн'">
            {{ conn.online }} <span>{{ i18n.locale === 'en' ? 'online' : 'онлайн' }}</span>
          </span>
        </router-link>

        <nav :aria-label="i18n.locale === 'en' ? 'Main navigation' : 'Основная навигация'">
          <router-link :to="i18n.localizedPage('/leaderboard')" class="header-control header-nav-link">{{ i18n.t.nav.leaderboard }}</router-link>
          <router-link v-if="auth.user && !auth.user.isGuest" to="/history" class="header-control header-nav-link">{{ i18n.t.nav.history }}</router-link>
          <router-link
            v-if="auth.user?.isAdmin"
            to="/admin"
            class="header-control header-nav-link"
            :title="i18n.t.admin.title"
          >
            <AppIcon name="crown" :size="18" />
            <span>{{ i18n.t.nav.admin }}</span>
          </router-link>
          <PrizeNotice v-if="freeHome && collection.mine?.pending.length" place="header" />
        </nav>
        <span ref="phoneSpot" class="my-table-phone" />

        <div class="topbar-right">
          <button
            type="button"
            class="header-control header-icon lang-btn"
            @click="i18n.toggle"
            :title="langTarget" :aria-label="langTarget"
          >
            <span class="lang-current">{{ i18n.locale.toUpperCase() }}</span>
          </button>

          <button class="header-control header-icon" @click="theme.toggle" :title="themeTitle" :aria-label="themeTitle">
            <AppIcon :name="theme.current === 'dark' ? 'sun' : 'moon'" :size="18" />
          </button>

          <span ref="desktopSpot" class="my-table-desktop" />
          <AccountMenu v-if="auth.user" :user="auth.user" :connection="conn.state" :connection-label="connLabel" @logout="logout" />
          <span v-else-if="auth.checking" class="header-control" role="status" :aria-label="i18n.locale === 'en' ? 'Checking session' : 'Проверка сессии'">…</span>
          <template v-else>
            <router-link :to="i18n.localizedPage('/login')" class="header-control login-header-btn"><span class="login-full">{{ i18n.locale === 'ru' ? 'Войти / Регистрация' : 'Sign In / Register' }}</span><span class="login-short">{{ i18n.locale === 'ru' ? 'Войти' : 'Sign in' }}</span></router-link>
          </template>
        </div>
      </div>
    </header>

    <Teleport v-if="target" :to="target"><MyTableControl /></Teleport>

    <YearCards v-if="collection.yearOpen && collection.clubYear && table.snapshot.state.phase === 'none'" />
    <main class="page">
      <GuestNotice v-if="showGuestNotice" class="ym-disable-clickmap" compact />
      <router-view :key="$route.fullPath" />
    </main>

    <AppFooter />

    <div v-if="toast.toastText.value" class="toast ym-disable-clickmap" role="status">
      <span>{{ toast.toastText.value }}</span>
    </div>
  </div>
</template>

<style>
.my-table-phone:empty,.my-table-desktop:empty,.my-table-game-host:empty {display:none;}
.my-table-trigger {gap:7px;}
.my-table-trigger[aria-expanded=true] {background:var(--surface-inset);color:var(--ink);}
.my-table-game-host .my-table-trigger {
  display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;padding:0 7px;
  border:1px solid var(--line);border-radius:var(--r-s);background:transparent;color:var(--ink-2);
  font:600 13px/1 var(--font-ui);
}
.my-table-game-host .my-table-trigger[aria-expanded=true] {background:var(--surface-inset);}
@media (max-width:640px) {
  .topbar {--header-control-size:44px;}
  .topbar .account-trigger {gap:3px;min-width:44px;min-height:44px;padding:0;}
  .topbar-inner:has(> .my-table-phone:not(:empty)) {grid-template-columns:auto minmax(0,1fr) auto;gap:8px 5px;}
  .topbar-inner:has(> .my-table-phone:not(:empty)) > nav {grid-column:1/3;gap:3px;}
  .topbar-inner:has(> .my-table-phone:not(:empty)) > nav .header-nav-link {padding-inline:7px;}
  .topbar-inner:has(> .my-table-phone:not(:empty)) > .topbar-right {grid-column:2/4;}
  .my-table-phone {grid-column:3;grid-row:2;justify-self:end;}
  .topbar .my-table-trigger {width:var(--header-control-size);min-width:44px;min-height:44px;padding:0;border-color:var(--line);}
}
</style>
