// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { createApp, effectScope, nextTick, ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { DEFAULT_OG_IMAGE, usePageSeo } from "../src/composables/useSeo";
import pages from "../src/content/seo-pages.json";
import site from "../src/content/site.json";

const scope = () => effectScope();
let tasks: ReturnType<typeof scope>;
beforeEach(() => {
  setActivePinia(createPinia());
  tasks = scope();
  document.head.replaceChildren();
});
afterEach(() => tasks.stop());

async function appWithLocale() {
  const pinia = createPinia();
  pinia.state.value.i18n = { locale: "ru" };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:pathMatch(.*)*", component: {} }],
  });
  const app = createApp({});
  app.use(pinia);
  app.use(router);
  await router.push("/");
  return { app, pinia };
}

describe("SEO locale consistency", () => {
  it("changes canonical and fallback descriptions when the active language changes", async () => {
    const { app, pinia } = await appWithLocale();
    const seo = app.runWithContext(() => tasks.run(() => usePageSeo({ canonical: "/history" })))!;
    expect(seo.canonical.value).toBe("https://duochess.ru/history");
    expect(seo.description.value).toContain("Архив");
    pinia.state.value.i18n.locale = "en";
    expect(seo.canonical.value).toBe("https://duochess.ru/history?lang=en");
    expect(seo.description.value).toContain("Explore");
  });

  it("keeps public metadata while removing any private details on a round trip", async () => {
    const { app, pinia } = await appWithLocale();
    const path = ref("/rules/bughouse");
    const detail = "private_fixture_543 names and score";
    const title = ref<string>();
    const customImage = ref<string>();
    app.runWithContext(() => tasks.run(() => usePageSeo({
      canonical: path,
      title,
      description: title,
      ogTitle: title,
      ogDescription: title,
      ogImage: customImage,
      twitterTitle: title,
      twitterDescription: title,
      twitterImage: customImage,
    })));
    const meta = (key: string) => document.querySelector(`meta[${key.startsWith("og:") ? "property" : "name"}="${key}"]`)?.getAttribute("content");
    const canonical = () => document.querySelector('link[rel="canonical"]')?.getAttribute("href");
    expect(meta("og:title")).toBe(pages["/rules/bughouse"].ru.title);
    expect(meta("og:image")).toBe(DEFAULT_OG_IMAGE);
    expect(meta("og:image:alt")).toBe(site.socialImage.alt.ru);
    expect(meta("og:image:width")).toBe("1200");
    expect(canonical()).toBe("https://duochess.ru/rules/bughouse");

    pinia.state.value.i18n.locale = "en";
    title.value = detail;
    customImage.value = "/private_fixture_543.png";
    for (const route of ["/lobby/private_fixture_543", "/game/543", "/replay/543"]) {
      path.value = route;
      await nextTick();
      expect(document.title).toBe(detail); // The tab title still works for players.
      expect(canonical()).toBeUndefined();
      expect(meta("robots")).toBe("noindex, follow");
      expect(meta("og:url")).toBe("https://duochess.ru/?lang=en");
      expect(meta("description")).toBe(pages["/"].en.description);
      expect(meta("og:title")).toBe(pages["/"].en.title);
      expect(meta("twitter:title")).toBe(meta("og:title"));
      expect(meta("og:description")).toBe(meta("description"));
      expect(meta("twitter:description")).toBe(meta("og:description"));
      expect(meta("og:image")).toBe(DEFAULT_OG_IMAGE);
      expect(meta("twitter:image")).toBe(DEFAULT_OG_IMAGE);
      expect(meta("twitter:image:alt")).toBe(site.socialImage.alt.en);
      expect([...document.querySelectorAll("meta, link")].some((el) => el.outerHTML.includes("private_fixture_543"))).toBe(false);
    }

    title.value = undefined;
    customImage.value = undefined;
    path.value = "/play/three-player";
    await nextTick();
    expect(canonical()).toBe("https://duochess.ru/play/three-player?lang=en");
    expect(meta("og:url")).toBe(canonical());
    expect(meta("og:title")).toBe(pages["/play/three-player"].en.title);
    expect(meta("robots")).toBe("index, follow");
    expect(meta("og:locale")).toBe("en_US");
    expect(document.querySelector('link[rel="alternate"][hreflang="ru"]')?.getAttribute("href")).toBe("https://duochess.ru/play/three-player");
    expect(document.querySelectorAll('meta[property="og:image"]')).toHaveLength(1);
  });

  it("does not claim that a custom image has the default card's dimensions and alt text", async () => {
    const { app } = await appWithLocale();
    const image = ref<string>();
    app.runWithContext(() => tasks.run(() => usePageSeo({ ogImage: image })));
    expect(document.querySelector('meta[property="og:image:width"]')?.getAttribute("content")).toBe("1200");
    image.value = "/custom.png";
    await nextTick();
    expect(document.querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe("https://duochess.ru/custom.png");
    for (const prop of ["width", "height", "type", "alt"]) {
      expect(document.querySelector(`meta[property="og:image:${prop}"]`)).toBeNull();
    }
  });

  it("only identifies the current public player and keeps the earned piece URL out of the canonical", async () => {
    const { app, pinia } = await appWithLocale();
    const path = ref("/");
    const player = { username: "Bishop", createdAt: "2026-03-01T22:43:51.000Z", isGuest: false, isBot: false };
    const user = ref<typeof player>();
    const hidden = ref(false);
    const schema = () => document.querySelector('#kaissa-schema')?.textContent;
    const image = "/collection/v1/social/01-2.jpg";
    app.runWithContext(() => tasks.run(() => usePageSeo({
      canonical: path, profileUser: user, profilePiece: 1, noindex: hidden, ogImage: image,
      title: "Bishop", description: "Bishop · 2 of 16 pieces",
    })));
    expect(schema()).toContain('"WebSite"');
    path.value = "/players/Bishop";
    await nextTick();
    expect(schema()).toBeUndefined();
    user.value = player;
    await nextTick();
    const url = "https://duochess.ru/players/Bishop";
    expect(JSON.parse(schema()!)).toEqual([{
      "@context": "https://schema.org", "@type": "ProfilePage", name: "Bishop",
      description: "Bishop · 2 of 16 pieces", url, inLanguage: "ru", dateCreated: "2026-03-01",
      mainEntity: { "@type": "Person", name: "Bishop", url },
    }]);
    pinia.state.value.i18n.locale = "en";
    await nextTick();
    const en = JSON.parse(schema()!)[0];
    expect(en.inLanguage).toBe("en");
    expect(en.mainEntity.url).toBe(en.url);
    expect(en.url).toBe(url + "?lang=en");
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(url + "?piece=1&lang=en");
    expect(document.querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe("https://duochess.ru" + image);
    for (const row of [{ ...player, isGuest: true }, { ...player, isBot: true }, { ...player, username: "Other" }, undefined]) {
      user.value = row;
      await nextTick();
      expect(schema()).toBeUndefined();
    }
    user.value = player;
    hidden.value = true;
    await nextTick();
    expect(schema()).toBeUndefined();
    hidden.value = false;
    await nextTick();
    expect(schema()).toContain('"ProfilePage"');
    path.value = "/game/91";
    await nextTick();
    expect(schema()).toBeUndefined();
    path.value = "/achievements";
    await nextTick();
    expect(schema()).toContain('"WebPage"');
    expect(schema()).not.toContain('"ProfilePage"');
  });
});
