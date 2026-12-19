// client/src/stores/i18n.ts
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { Locale, TranslationSchema } from '../i18n/types';
import { ru } from '../i18n/ru';
import { en } from '../i18n/en';

const DICTIONARIES: Record<Locale, TranslationSchema> = { ru, en };

export const useI18nStore = defineStore('i18n', () => {
  function detectInitialLocale(): Locale {
    if (typeof window === 'undefined') return 'ru';
    // 1. Проверяем явный URL-параметр ?lang=en или ?lang=ru
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const urlLang = searchParams.get('lang')?.toLowerCase();
      if (urlLang === 'en' || urlLang === 'ru') {
        return urlLang;
      }
    } catch {}

    // Bare URLs are always Russian, matching the prerendered HTML and canonical.
    return 'ru';
  }

  const locale = ref<Locale>(detectInitialLocale());

  const t = computed<TranslationSchema>(() => DICTIONARIES[locale.value] || DICTIONARIES.ru);

  function setLocale(newLocale: Locale, updateUrl = true): void {
    locale.value = newLocale;
    if (typeof window !== 'undefined') {
      document.documentElement.setAttribute('lang', newLocale);
      try { localStorage.setItem('kaissa_lang', newLocale); } catch { /* The URL still selects the language. */ }

      if (updateUrl && window.history?.replaceState) {
        try {
          const url = new URL(window.location.href);
          if (newLocale === 'en') {
            url.searchParams.set('lang', 'en');
          } else {
            url.searchParams.delete('lang');
          }
          const newSearch = url.searchParams.toString();
          const newPath = url.pathname + (newSearch ? `?${newSearch}` : '') + url.hash;
          window.history.replaceState(null, '', newPath);
        } catch {}
      }
    }
  }

  function localizedPage(path: string) {
    return { path, query: locale.value === 'en' ? { lang: 'en' } : {} };
  }

  function localizedDestination(path: string): string {
    const base = window.location.origin;
    let url = new URL('/', base);
    if (path.startsWith('/') && !path.startsWith('//')) {
      try {
        const candidate = new URL(path, base);
        if (candidate.origin === base) url = candidate;
      } catch { /* The home page is the safe default. */ }
    }
    if (locale.value === 'en') url.searchParams.set('lang', 'en');
    else url.searchParams.delete('lang');
    return url.pathname + url.search + url.hash;
  }

  function toggle(): void {
    setLocale(locale.value === 'ru' ? 'en' : 'ru');
  }

  function init(): void {
    setLocale(locale.value, false);
  }

  return {
    locale,
    t,
    setLocale,
    localizedPage,
    localizedDestination,
    toggle,
    init,
  };
});

export function useI18n() {
  return useI18nStore();
}
