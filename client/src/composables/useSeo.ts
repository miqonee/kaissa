import { computed, toValue, watchEffect, type ComputedRef, type MaybeRefOrGetter } from 'vue';
import { useRoute } from 'vue-router';
import { getActivePinia } from 'pinia';
import { profileSchemaJson, type ProfileIdentity } from 'shared/figures';
import publicPages from '../content/seo-pages.json' with { type: 'json' };

import site from '../content/site.json' with { type: 'json' };

export const SITE_NAME = site.name;
export const BASE_CANONICAL_DOMAIN = 'https://duochess.ru';
const socialImage = site.socialImage;
export const DEFAULT_OG_IMAGE = `${BASE_CANONICAL_DOMAIN}${socialImage.path}`;
export const DEFAULT_TITLE = publicPages['/'].ru.title;
export const DEFAULT_TITLE_EN = publicPages['/'].en.title;
export const DEFAULT_DESCRIPTION =
  publicPages['/'].ru.description;
export const DEFAULT_DESCRIPTION_EN =
  publicPages['/'].en.description;
export const DEFAULT_KEYWORDS =
  'шахматы на двоих, шахматы на двоих онлайн, играть в шахматы на двоих, шахматы 2 на 2, командные шахматы, двойные шахматы, шахматы 2х2, багхаус, шведские шахматы, crazyhouse, шахматы на троих, шахматы на четверых, шахматы на 3 игрока, шахматы на 4 игрока, каисса';
export const DEFAULT_KEYWORDS_EN =
  'team chess, double chess, 2v2 chess, bughouse, crazyhouse, 3 player chess, 4 player chess, hexagonal chess, duo chess, play chess in pairs, chess online, kaissa';

function getCurrentLocale(): 'ru' | 'en' {
  if (typeof window !== 'undefined') {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const urlLang = searchParams.get('lang')?.toLowerCase();
      if (urlLang === 'en' || urlLang === 'ru') return urlLang;
      const docLang = document.documentElement.getAttribute('lang')?.toLowerCase();
      if (docLang === 'en' || docLang === 'ru') return docLang;
      const saved = localStorage.getItem('kaissa_lang');
      if (saved === 'en' || saved === 'ru') return saved;
    } catch {}
  }
  return 'ru';
}

/**
 * Нормализует путь или URL к абсолютному каноническому URL с доменом https://duochess.ru/.
 * - Для корня возвращает строго https://duochess.ru/
 * - Очищает от query-параметров и хэшей
 * - Убирает дублирующие и завершающие слеши в подпутях (напр. /history/ -> https://duochess.ru/history)
 */
export function createCanonicalUrl(pathOrUrl?: string): string {
  if (!pathOrUrl || pathOrUrl === '/') {
    return `${BASE_CANONICAL_DOMAIN}/`;
  }

  // Если передан полный URL с протоколом
  if (/^https?:\/\//i.test(pathOrUrl)) {
    try {
      const parsed = new URL(pathOrUrl);
      const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
      return cleanPath === '/'
        ? `${BASE_CANONICAL_DOMAIN}/`
        : `${BASE_CANONICAL_DOMAIN}${cleanPath}`;
    } catch {
      // Игнорируем и продолжаем парсинг как строку
    }
  }

  // Отрезаем query-параметры и hash
  const withoutQueryOrHash = pathOrUrl.split(/[?#]/)[0].trim();
  const clean = withoutQueryOrHash.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!clean) {
    return `${BASE_CANONICAL_DOMAIN}/`;
  }
  return `${BASE_CANONICAL_DOMAIN}/${clean}`;
}

/**
 * Преобразует относительный URL изображения к абсолютному на домене duochess.ru
 */
export function toAbsoluteUrl(pathOrUrl?: string): string {
  if (!pathOrUrl) return DEFAULT_OG_IMAGE;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const clean = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${BASE_CANONICAL_DOMAIN}${clean}`;
}

export interface PageSeoOptions {
  active?: MaybeRefOrGetter<boolean>;
  title?: MaybeRefOrGetter<string | undefined>;
  description?: MaybeRefOrGetter<string | undefined>;
  keywords?: MaybeRefOrGetter<string | string[] | undefined>;
  canonical?: MaybeRefOrGetter<string | undefined>;
  canonicalLocale?: MaybeRefOrGetter<'ru' | 'en'>;
  path?: MaybeRefOrGetter<string | undefined>;
  ogTitle?: MaybeRefOrGetter<string | undefined>;
  ogDescription?: MaybeRefOrGetter<string | undefined>;
  ogImage?: MaybeRefOrGetter<string | undefined>;
  ogImageAlt?: MaybeRefOrGetter<string | undefined>;
  ogUrl?: MaybeRefOrGetter<string | undefined>;
  profileUser?: MaybeRefOrGetter<ProfileIdentity | null | undefined>;
  profilePiece?: MaybeRefOrGetter<number | undefined>;
  twitterCard?: MaybeRefOrGetter<'summary' | 'summary_large_image' | 'app' | 'player' | undefined>;
  twitterTitle?: MaybeRefOrGetter<string | undefined>;
  twitterDescription?: MaybeRefOrGetter<string | undefined>;
  twitterImage?: MaybeRefOrGetter<string | undefined>;
  noindex?: MaybeRefOrGetter<boolean | undefined>;
}

export interface ResolvedSeoMeta {
  title: ComputedRef<string>;
  description: ComputedRef<string>;
  keywords: ComputedRef<string>;
  canonical: ComputedRef<string>;
  ogTitle: ComputedRef<string>;
  ogDescription: ComputedRef<string>;
  ogImage: ComputedRef<string>;
  ogUrl: ComputedRef<string>;
  twitterCard: ComputedRef<'summary' | 'summary_large_image' | 'app' | 'player'>;
  twitterTitle: ComputedRef<string>;
  twitterDescription: ComputedRef<string>;
  twitterImage: ComputedRef<string>;
}

/**
 * Composable для динамического реактивного управления мета-тегами SPA.
 * Управляет: title, meta description, keywords, canonical URL, og:title, og:description,
 * og:image, og:url, twitter:card, twitter:title, twitter:description, twitter:image, robots.
 */
export function usePageSeo(options: PageSeoOptions = {}): ResolvedSeoMeta {
  let route: ReturnType<typeof useRoute> | null = null;
  try {
    route = useRoute();
  } catch {
    // Вне контекста vue-router
  }

  const locale = computed(() => toValue(options.canonicalLocale) ?? (getActivePinia()?.state.value.i18n?.locale as 'ru' | 'en' | undefined) ?? getCurrentLocale());
  const pagePath = computed(() => toValue(options.path) ?? toValue(options.canonical) ?? route?.path ?? (typeof window !== 'undefined' ? window.location.pathname : '/'));
  const content = computed(() => publicPages[pagePath.value as keyof typeof publicPages]?.[locale.value]);

  const home = computed(() => publicPages['/'][locale.value]);
  const resolvedTitle = computed(() => {
    const val = toValue(options.title);
    if (val?.trim()) return val.trim();
    return content.value?.title ?? (locale.value === 'en' ? DEFAULT_TITLE_EN : DEFAULT_TITLE);
  });

  const resolvedDescription = computed(() => {
    const val = toValue(options.description);
    if (val?.trim()) return val.trim();
    return content.value?.description ?? (locale.value === 'en' ? DEFAULT_DESCRIPTION_EN : DEFAULT_DESCRIPTION);
  });

  const resolvedKeywords = computed(() => {
    const val = toValue(options.keywords);
    if (Array.isArray(val)) {
      return val.filter(Boolean).join(', ');
    }
    if (val?.trim()) return val.trim();
    return locale.value === 'en' ? DEFAULT_KEYWORDS_EN : DEFAULT_KEYWORDS;
  });

  const canonicalBase = computed(() => {
    const explicitCanonical = toValue(options.canonical);
    if (explicitCanonical) {
      return createCanonicalUrl(explicitCanonical);
    }
    const explicitPath = toValue(options.path);
    if (explicitPath) {
      return createCanonicalUrl(explicitPath);
    }
    if (route?.path) {
      return createCanonicalUrl(route.path);
    }
    if (typeof window !== 'undefined' && window.location?.pathname) {
      return createCanonicalUrl(window.location.pathname);
    }
    return `${BASE_CANONICAL_DOMAIN}/`;
  });

  const resolvedCanonical = computed(() => canonicalBase.value + (locale.value === 'en' ? '?lang=en' : ''));
  const matchLink = computed(() => /^\/(?:lobby|game|replay)(?:\/|$)/.test(canonicalBase.value.slice(BASE_CANONICAL_DOMAIN.length)));

  // Social crawlers must not get lobby names, player names, scores or IDs.
  // Keep the browser tab title and the actual game UI unchanged.
  const resolvedOgTitle = computed(() => {
    if (matchLink.value) return home.value.title;
    const val = toValue(options.ogTitle);
    return val?.trim() || resolvedTitle.value;
  });

  const resolvedOgDescription = computed(() => {
    if (matchLink.value) return home.value.description;
    const val = toValue(options.ogDescription);
    return val?.trim() || resolvedDescription.value;
  });

  const resolvedOgImage = computed(() => {
    if (matchLink.value) return DEFAULT_OG_IMAGE;
    const val = toValue(options.ogImage);
    return toAbsoluteUrl(val);
  });

  const resolvedOgUrl = computed(() => {
    if (matchLink.value) return `${BASE_CANONICAL_DOMAIN}/${locale.value === 'en' ? '?lang=en' : ''}`;
    const piece = toValue(options.profilePiece);
    if (piece && Number.isInteger(piece) && canonicalBase.value.startsWith(BASE_CANONICAL_DOMAIN + '/players/')) {
      return canonicalBase.value + '?piece=' + piece + (locale.value === 'en' ? '&lang=en' : '');
    }
    const val = toValue(options.ogUrl);
    if (val) {
      return createCanonicalUrl(val);
    }
    return resolvedCanonical.value;
  });

  const resolvedTwitterCard = computed(() => {
    if (matchLink.value) return 'summary_large_image';
    const val = toValue(options.twitterCard);
    return val || 'summary_large_image';
  });

  const resolvedTwitterTitle = computed(() => {
    if (matchLink.value) return resolvedOgTitle.value;
    const val = toValue(options.twitterTitle);
    return val?.trim() || resolvedOgTitle.value;
  });

  const resolvedTwitterDescription = computed(() => {
    if (matchLink.value) return resolvedOgDescription.value;
    const val = toValue(options.twitterDescription);
    return val?.trim() || resolvedOgDescription.value;
  });

  const resolvedTwitterImage = computed(() => {
    if (matchLink.value) return DEFAULT_OG_IMAGE;
    const val = toValue(options.twitterImage);
    return val ? toAbsoluteUrl(val) : resolvedOgImage.value;
  });

  const isNoindex = computed(() => {
    const privatePath = /^\/(?:login|admin|lobby|game|replay|history)(?:\/|$)/.test(pagePath.value);
    return Boolean(toValue(options.noindex) || privatePath || matchLink.value);
  });

  const resolvedRobots = computed(() => {
    return isNoindex.value ? 'noindex, follow' : 'index, follow';
  });

  function setMetaTag(attrName: 'name' | 'property', attrValue: string, content?: string | null) {
    if (typeof document === 'undefined') return;
    let el = document.querySelector(`meta[${attrName}="${attrValue}"]`);
    if (!content) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attrName, attrValue);
      document.head.appendChild(el);
    }
    el.setAttribute('content', content);
  }

  function setCanonicalTag(href?: string | null) {
    if (typeof document === 'undefined') return;
    let el = document.querySelector('link[rel="canonical"]');
    if (!href) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('link');
      el.setAttribute('rel', 'canonical');
      document.head.appendChild(el);
    }
    el.setAttribute('href', href);
  }

  function setHreflangTag(hreflang: string, href?: string | null) {
    if (typeof document === 'undefined') return;
    let el = document.querySelector(`link[rel="alternate"][hreflang="${hreflang}"]`);
    if (!href) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('link');
      el.setAttribute('rel', 'alternate');
      el.setAttribute('hreflang', hreflang);
      document.head.appendChild(el);
    }
    el.setAttribute('href', href);
  }

  if (typeof window !== 'undefined') {
    watchEffect(() => {
      if (toValue(options.active) === false) return;
      document.title = resolvedTitle.value;
      setMetaTag('name', 'description', matchLink.value ? home.value.description : resolvedDescription.value);
      setMetaTag('name', 'keywords', resolvedKeywords.value);
      const canonicalUrl = resolvedCanonical.value;
      setCanonicalTag(isNoindex.value ? null : canonicalUrl);

      // Мультиязычные теги hreflang согласно стандарту Google & Yandex
      const ruHref = canonicalBase.value;
      const enHref = `${ruHref}?lang=en`;
      setHreflangTag('ru', isNoindex.value ? null : ruHref);
      setHreflangTag('en', isNoindex.value ? null : enHref);
      setHreflangTag('x-default', isNoindex.value ? null : ruHref);

      const isEn = locale.value === 'en';
      document.documentElement.lang = locale.value;

      setMetaTag('property', 'og:title', resolvedOgTitle.value);
      setMetaTag('property', 'og:description', resolvedOgDescription.value);
      setMetaTag('property', 'og:image', resolvedOgImage.value);
      const isDefaultImage = resolvedOgImage.value === DEFAULT_OG_IMAGE;
      const profileRoute = canonicalBase.value.startsWith(BASE_CANONICAL_DOMAIN + '/players/');
      const cardUrl = canonicalBase.value + (isEn ? '/card.en.jpg?v=' : '/card.jpg?v=');
      const isJpeg = resolvedOgImage.value.startsWith(BASE_CANONICAL_DOMAIN + '/collection/v1/social/') ||
        (profileRoute && resolvedOgImage.value.startsWith(cardUrl));
      const imageAlt = isDefaultImage ? socialImage.alt[locale.value] : toValue(options.ogImageAlt) ?? null;
      setMetaTag('property', 'og:image:type', isDefaultImage ? socialImage.type : isJpeg ? 'image/jpeg' : null);
      setMetaTag('property', 'og:image:width', isDefaultImage ? String(socialImage.width) : isJpeg ? '1200' : null);
      setMetaTag('property', 'og:image:height', isDefaultImage ? String(socialImage.height) : isJpeg ? '630' : null);
      setMetaTag('property', 'og:image:alt', imageAlt);
      setMetaTag('property', 'og:url', resolvedOgUrl.value);
      setMetaTag('property', 'og:site_name', SITE_NAME);
      setMetaTag('property', 'og:type', 'website');
      setMetaTag('property', 'og:locale', isEn ? 'en_US' : 'ru_RU');
      setMetaTag('property', 'og:locale:alternate', isEn ? 'ru_RU' : 'en_US');

      setMetaTag('name', 'twitter:card', resolvedTwitterCard.value);
      setMetaTag('name', 'twitter:title', resolvedTwitterTitle.value);
      setMetaTag('name', 'twitter:description', resolvedTwitterDescription.value);
      setMetaTag('name', 'twitter:image', resolvedTwitterImage.value);
      setMetaTag('name', 'twitter:image:alt', resolvedTwitterImage.value === resolvedOgImage.value ? imageAlt : resolvedTwitterImage.value === DEFAULT_OG_IMAGE ? socialImage.alt[locale.value] : null);
      setMetaTag('name', 'robots', resolvedRobots.value);

      let schema = document.getElementById('kaissa-schema');
      const profile = profileRoute
        ? profileSchemaJson(toValue(options.profileUser), canonicalUrl, locale.value, resolvedTitle.value, resolvedDescription.value)
        : null;
      if (isNoindex.value || (profileRoute && !profile)) {
        if (schema) schema.remove();
        return;
      }
      if (!schema) {
        schema = document.createElement('script');
        schema.id = 'kaissa-schema';
        schema.setAttribute('type', 'application/ld+json');
        document.head.appendChild(schema);
      }
      if (profile) {
        schema.textContent = profile;
        return;
      }
      const orgName = SITE_NAME;
      const publisher = {
        '@type': 'Organization',
        name: orgName,
        url: `${BASE_CANONICAL_DOMAIN}/`,
        logo: {
          '@type': 'ImageObject',
          url: `${BASE_CANONICAL_DOMAIN}/favicon-512x512.png`,
          width: 512,
          height: 512,
        },
      };
      const structured: Record<string, unknown>[] = [
        {
          '@context': 'https://schema.org',
          '@type': pagePath.value === '/' ? 'WebSite' : 'WebPage',
          name: pagePath.value === '/' ? orgName : resolvedTitle.value,
          ...(pagePath.value === '/' && { alternateName: site.formerNames }),
          description: resolvedDescription.value,
          url: canonicalUrl,
          inLanguage: locale.value,
          image: `${BASE_CANONICAL_DOMAIN}/favicon-512x512.png`,
          publisher,
        },
      ];
      if (pagePath.value === '/') {
        structured.push({
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: orgName,
          url: canonicalUrl,
          description: resolvedDescription.value,
          applicationCategory: 'GameApplication',
          operatingSystem: 'Any',
          browserRequirements: 'Requires JavaScript',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'RUB' },
          inLanguage: locale.value,
          image: resolvedOgImage.value,
          author: publisher,
        });
      } else {
        const homeUrl = `${BASE_CANONICAL_DOMAIN}/${isEn ? '?lang=en' : ''}`;
        structured.push({
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: isEn ? 'Home' : 'Главная',
              item: homeUrl,
            },
            {
              '@type': 'ListItem',
              position: 2,
              name: content.value?.heading ?? resolvedTitle.value,
              item: canonicalUrl,
            },
          ],
        });
      }
      schema.textContent = JSON.stringify(structured).replace(/</g, '\\u003c');
    });
  }

  return {
    title: resolvedTitle,
    description: resolvedDescription,
    keywords: resolvedKeywords,
    canonical: resolvedCanonical,
    ogTitle: resolvedOgTitle,
    ogDescription: resolvedOgDescription,
    ogImage: resolvedOgImage,
    ogUrl: resolvedOgUrl,
    twitterCard: resolvedTwitterCard,
    twitterTitle: resolvedTwitterTitle,
    twitterDescription: resolvedTwitterDescription,
    twitterImage: resolvedTwitterImage,
  };
}

export { usePageSeo as useSeo };
