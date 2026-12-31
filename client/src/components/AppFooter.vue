<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import site from '../content/site.json';
import AppIcon from './AppIcon.vue';
import BrandMark from './BrandMark.vue';
import { useAuthStore } from '../stores/auth';
import { useConnectionStore } from '../stores/connection';
import { useI18n } from '../stores/i18n';

const auth = useAuthStore();
const connection = useConnectionStore();
const i18n = useI18n();
const rules = ref<HTMLDetailsElement>();

function closeRules() {
  if (rules.value) rules.value.open = false;
}
function dismissOutside(event: Event) {
  if (rules.value?.open && !rules.value.contains(event.target as Node)) closeRules();
}
function escapeRules() {
  closeRules();
  rules.value?.querySelector('summary')?.focus();
}

onMounted(() => {
  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', dismissOutside);
  document.removeEventListener('focusin', dismissOutside);
});
</script>

<template>
  <footer class="app-footer">
    <div class="footer-bottom-inner">
      <div class="footer-info">
        <div class="footer-left">
          <router-link v-if="!auth.user" :to="i18n.localizedPage('/')" class="footer-brand">
            <BrandMark :size="18" :animated="false" />{{ i18n.t.nav.brand }}
          </router-link>
          <span class="footer-copy">© 2026{{ auth.user ? ' ' + i18n.t.nav.brand : '' }}</span>
          <span class="footer-sep" aria-hidden="true">·</span>
          <span v-if="connection.online != null" class="online-count"
            :title="i18n.locale === 'en' ? 'Players online on DuoChess' : 'Игроков онлайн на DuoChess'">
            {{ connection.online }} {{ i18n.locale === 'en' ? 'online' : 'онлайн' }}
          </span>
          <span v-if="!auth.user || connection.online == null" class="footer-tagline">
            {{ i18n.locale === 'ru' ? 'Шахматы на двоих онлайн' : 'Team Chess Online' }}
          </span>
        </div>
        <p v-if="!auth.user" class="footer-desc">{{ i18n.t.footer.brandDesc }}</p>
      </div>

      <nav class="footer-bottom-nav" :aria-label="i18n.locale === 'en' ? 'Rules and club information' : 'Правила и информация о клубе'">
        <details ref="rules" class="footer-rules" @keydown.esc="escapeRules">
          <summary>
            <AppIcon name="book-open" :size="15" />
            {{ i18n.locale === 'en' ? 'Rules' : 'Правила' }}
            <AppIcon class="chevron" name="chevron-up" :size="13" />
          </summary>
          <!-- Keep every link in the document even with the disclosure closed. -->
          <div class="rules-links" @click="closeRules">
            <router-link :to="i18n.localizedPage('/rules/duo')" class="footer-link">{{ i18n.t.footer.rulesDuo }}</router-link>
            <router-link :to="i18n.localizedPage('/rules/duo-clash')" class="footer-link">Duo Clash</router-link>
            <router-link :to="i18n.localizedPage('/rules/double')" class="footer-link">{{ i18n.locale === 'en' ? 'Double Chess' : 'Двойные шахматы' }}</router-link>
            <router-link :to="i18n.localizedPage('/rules/bughouse')" class="footer-link">{{ i18n.t.footer.rulesBughouse }}</router-link>
            <router-link :to="i18n.localizedPage('/rules/crazyhouse')" class="footer-link">Crazyhouse</router-link>
            <router-link :to="i18n.localizedPage('/rules/multiplayer')" class="footer-link">{{ i18n.t.footer.rulesMultiplayer }}</router-link>
            <router-link :to="i18n.localizedPage('/play/shuffled-chess')" class="footer-link">{{ i18n.locale === 'en' ? 'Shuffled chess' : 'Случайная расстановка' }}</router-link>
          </div>
        </details>
        <router-link :to="i18n.localizedPage('/achievements')" class="footer-link">{{ i18n.locale === 'en' ? 'Achievements' : 'Достижения' }}</router-link>
        <router-link :to="i18n.localizedPage('/about')" class="footer-link">{{ i18n.t.footer.about }}</router-link>
        <a
          class="footer-link repository-link repository-link--icon"
          :href="site.repository"
          :aria-label="site.repositoryAccessibleLabel[i18n.locale]"
          target="_blank"
          rel="noopener noreferrer"
        >
          <AppIcon name="github" />
        </a>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
.app-footer {
  margin-top:auto;
  padding:var(--gap-s) var(--page-gutter);
  background:var(--surface-2);
  border-top:1px solid var(--line);
  color:var(--ink-2);
  font-size:12.5px;
}
.footer-bottom-inner {
  max-width:var(--site-width);
  margin:auto;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:var(--gap-l);
}
.footer-left, .footer-brand, .footer-bottom-nav, summary {
  display:flex;
  align-items:center;
  gap:var(--gap-xs);
}
.footer-left { flex-wrap:wrap; gap:4px 8px; }
.footer-brand { color:var(--ink); font:700 16px var(--font-display); gap:5px; }
.footer-copy { white-space:nowrap; font-weight:500; }
.footer-sep { color:var(--line-3); }
.online-count { white-space:nowrap; font-size:12px; font-variant-numeric:tabular-nums; }
.online-count + .footer-tagline { flex-basis:100%; }
@media (max-width:359px) {
  .footer-brand ~ .footer-sep:has(+ .footer-tagline) { display:none; }
}
.footer-desc { margin:4px 0 0; color:var(--ink-3); line-height:1.45; }
.footer-bottom-nav { position:relative; flex-shrink:0; gap:var(--gap-m); font-weight:500; }
.footer-link, summary { color:inherit; border:0; }
.footer-bottom-nav > a, summary { display:flex; align-items:center; min-height:var(--control-small); }
.footer-link:hover, summary:hover, details[open] summary { color:var(--accent); }
summary { gap:6px; cursor:pointer; list-style:none; user-select:none; }
summary::-webkit-details-marker { display:none; }
details[open] .chevron { transform:rotate(180deg); }
.rules-links {
  position:absolute;
  right:0;
  bottom:calc(100% + 6px);
  width:min(236px, 100%);
  max-height:calc(100vh - 84px);
  max-height:calc(100dvh - 84px);
  overflow:auto;
  overscroll-behavior:contain;
  z-index:20;
  padding:5px;
  background:var(--surface);
  color:var(--ink);
  border:1px solid var(--line-2);
  border-radius:var(--r-m);
  box-shadow:var(--shadow-l);
}
.rules-links .footer-link {
  display:flex;
  align-items:center;
  min-height:36px;
  padding:6px 11px;
  border-radius:var(--r-s);
  font-size:14px;
}
.rules-links .router-link-active { background:var(--ok-soft); color:var(--ok); }
.rules-links a:hover { background:var(--surface-2); color:var(--ink); }
.footer-bottom-nav :focus-visible { outline:2px solid var(--accent); outline-offset:2px; border-radius:var(--r-xs); }
@media (pointer:coarse) {
  .rules-links .footer-link, .footer-bottom-nav > a, summary { min-height:44px; }
}
@media (max-width:680px) {
  .app-footer { padding-block:10px 6px; }
  .footer-bottom-inner { flex-direction:column; align-items:stretch; gap:6px; }
  .footer-bottom-nav { justify-content:space-between; gap:4px; }
  .rules-links { left:0; right:auto; }
}
@media (max-width:359px) {
  .footer-bottom-nav { font-size:12px; }
  .footer-bottom-nav > a { white-space:nowrap; }
  summary { gap:3px; }
  summary > :first-child { display:none; }
}
</style>
