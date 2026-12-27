<script setup lang="ts">
import site from '../content/site.json';
import AppIcon from './AppIcon.vue';
import BrandMark from './BrandMark.vue';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';

const auth = useAuthStore();
const i18n = useI18n();
</script>

<template>
  <footer class="app-footer">
    <!-- Для неавторизованных гостей: компактное описание платформы (SEO) -->
    <div v-if="!auth.user" class="footer-inner">
      <div class="footer-brand-col">
        <router-link :to="i18n.localizedPage('/')" class="footer-brand">
          <BrandMark :size="22" :animated="false" />
          <span>{{ i18n.t.nav.brand }}</span>
        </router-link>
        <p class="footer-desc">
          {{ i18n.t.footer.brandDesc }}
        </p>
      </div>

    </div>

    <!-- Нижняя полоса: правила и копирайт (всегда доступна) -->
    <div class="footer-bottom">
      <div class="footer-bottom-inner">
        <div class="footer-left">
          <span class="footer-copy">© 2026 {{ i18n.t.nav.brand }}</span>
          <span class="footer-sep">·</span>
          <span class="footer-tagline">{{ i18n.locale === 'ru' ? 'Шахматы на двоих онлайн' : 'Team Chess Online' }}</span>
        </div>

        <nav class="footer-bottom-nav" :aria-label="i18n.locale === 'en' ? 'Rules and club information' : 'Правила и информация о клубе'">
          <router-link :to="i18n.localizedPage('/achievements')" class="footer-link">{{ i18n.locale === 'en' ? 'Achievements' : 'Достижения' }}</router-link>
          <span class="footer-sep">·</span>
          <router-link :to="i18n.localizedPage('/rules/duo')" class="footer-link">{{ i18n.t.footer.rulesDuo }}</router-link>
          <span class="footer-sep">·</span>
          <router-link :to="i18n.localizedPage('/rules/double')" class="footer-link">{{ i18n.locale === 'en' ? 'Double Chess' : 'Двойные шахматы' }}</router-link>
          <span class="footer-sep">·</span>
          <router-link :to="i18n.localizedPage('/rules/bughouse')" class="footer-link">{{ i18n.t.footer.rulesBughouse }}</router-link>
          <span class="footer-sep">·</span>
          <router-link :to="i18n.localizedPage('/rules/crazyhouse')" class="footer-link">Crazyhouse</router-link>
          <span class="footer-sep">·</span>
          <router-link :to="i18n.localizedPage('/rules/multiplayer')" class="footer-link">{{ i18n.t.footer.rulesMultiplayer }}</router-link>
          <span class="footer-sep">·</span>
          <router-link :to="i18n.localizedPage('/play/shuffled-chess')" class="footer-link">{{ i18n.locale === 'en' ? 'Shuffled chess' : 'Случайная расстановка' }}</router-link>
          <span class="footer-sep">·</span>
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
    </div>
  </footer>
</template>

<style scoped>
.app-footer {
  margin-top: auto;
  background: var(--surface-2);
  border-top: 1px solid var(--line);
  color: var(--ink-2);
}
.footer-inner,
.footer-bottom {
  padding: var(--gap-s) var(--page-gutter);
}
.footer-brand-col,
.footer-bottom-inner {
  max-width: var(--site-width);
  margin: 0 auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--gap-xs) var(--gap-m);
}
.footer-brand-col {
  padding-bottom: var(--gap-s);
  border-bottom: 1px solid var(--line);
}
.footer-inner { padding-bottom: 0; }
.footer-brand {
  display: inline-flex;
  align-items: center;
  gap: var(--gap-xs);
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 700;
  color: var(--ink);
  text-decoration: none;
}
.footer-desc {
  font-size: 13px;
  color: var(--ink-3);
  margin: 0;
}
.footer-bottom {
  font-size: 12.5px;
  color: var(--ink-3);
}
.footer-bottom-inner {
  justify-content: space-between;
}
.footer-left {
  display: inline-flex;
  align-items: center;
  gap: var(--gap-xs);
}
.footer-copy {
  color: var(--ink-2);
  font-weight: 500;
}
.footer-tagline {
  color: var(--ink-3);
}
.footer-bottom-nav {
  display: inline-flex;
  align-items: center;
  gap: var(--gap-xs) var(--gap-xxs);
  flex-wrap: wrap;
}
.footer-link {
  color: var(--ink-2);
  text-decoration: none;
  font-weight: 500;
  transition: color var(--t-fast);
}
.footer-link:hover {
  color: var(--accent);
}
.footer-sep {
  color: var(--line-2);
  user-select: none;
}
@media (max-width: 640px) {
  .footer-bottom-nav { gap: var(--gap-xs) var(--gap-m); }
  .footer-bottom-nav .footer-sep { display: none; }
}
</style>
