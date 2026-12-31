import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { existsSync, readFileSync } from "node:fs";
const content = JSON.parse(
  readFileSync(
    new URL("../src/content/seo-pages.json", import.meta.url),
    "utf8",
  ),
);
// Crazyhouse is prerendered from its own file on the same public routes.
content["/rules/crazyhouse"] = JSON.parse(
  readFileSync(new URL("../src/content/crazyhouse.json", import.meta.url), "utf8"),
);
const modeRoutes = Object.keys(content).filter(path => /^\/(rules|play)\//.test(path));
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
for (const [route, variants] of Object.entries(content))
  for (const locale of ["ru", "en"]) {
    const file =
      route === "/"
        ? `index${locale === "en" ? ".en" : ""}.html`
        : `${route.slice(1)}${locale === "en" ? ".en" : ""}.html`;
    const html = readFileSync(
      new URL("../dist/" + file, import.meta.url),
      "utf8",
    );
    const url =
      "https://duochess.ru" + route + (locale === "en" ? "?lang=en" : "");
    assert(html.includes(`<html lang="${locale}"`), `${file}: lang`);
    assert.equal((html.match(/<title>/g) ?? []).length, 1);
    assert(
      html.includes(`<title>${escape(variants[locale].title)}</title>`),
      `${file}: title`,
    );
    assert(
      html.includes(
        `name="description" content="${escape(variants[locale].description)}"`,
      ),
      `${file}: description`,
    );
    assert(
      html.includes(`rel="canonical" href="${url}"`),
      `${file}: canonical`,
    );
    assert(
      html.includes(`property="og:url" content="${escape(url)}"`),
      `${file}: OG URL`,
    );
    assert(
      html.includes(`hreflang="en" href="https://duochess.ru${route}?lang=en"`),
      `${file}: alternate`,
    );
    assert(
      html.includes(
        `name="robots" content="${["/login", "/history"].includes(route) ? "noindex, follow" : "index, follow"}"`,
      ),
      `${file}: robots`,
    );
    assert(
      html.includes(`<h1>${escape(variants[locale].heading)}</h1>`),
      `${file}: readable HTML`,
    );
    const appContent = html.match(/<div id="app">([\s\S]*?)<\/div>/)?.[1] ?? '';
    assert(appContent.includes(`<h1>${escape(variants[locale].heading)}</h1>`), `${file}: primary content is in app HTML`);
    for (const action of variants[locale].actions ?? []) {
      assert(appContent.includes(`<a href="${escape(action.href)}">${escape(action.label)}</a>`), `${file}: playable link`);
      const target = new URL(action.href, url);
      if (route === "/play/shuffled-chess") {
        assert.equal(target.pathname, "/");
        assert.equal(target.searchParams.get("action"), "create");
        assert.equal(target.searchParams.get("layout"), "shuffled");
        assert(["team", "three-player", "four-player"].includes(target.searchParams.get("mode")), `${file}: supported mode`);
      } else {
        assert.equal(target.searchParams.get("mode"), route.split("/").pop());
      }
      assert.equal(target.searchParams.get("lang"), locale === "en" ? "en" : null);
    }
    if (route === "/rules/duo-clash") {
      const guide = variants[locale];
      assert.deepEqual(guide.actions.map(a => new URL(a.href, url).searchParams.get("action")), ["quick", "create"]);
      for (const example of Object.values(guide.bracket.cases)) {
        assert(appContent.includes(escape(example.summary)), `${file}: opening outcomes readable without JavaScript`);
      }
      for (const word of ["5+0", "Assist", locale === "en" ? "Armageddon" : "Армагеддон"]) {
        assert(appContent.includes(word), `${file}: rules include ${word}`);
      }
    }
    if (route === "/play/shuffled-chess") {
      assert.deepEqual(variants[locale].actions.map(a => new URL(a.href, url).searchParams.get("mode")),
        ["team", "three-player", "four-player"], `${file}: three distinct playable formats`);
    }
    for (const prefix of ["og", "twitter"]) {
      const attr = prefix === "og" ? "property" : "name";
      for (const field of ["title", "description"]) {
        assert(html.includes(`${attr}="${prefix}:${field}" content="${escape(variants[locale][field])}"`), `${file}: ${prefix}:${field}`);
      }
      assert(html.includes(`${attr}="${prefix}:image:alt" content="${locale === "en" ? "Team chess on DuoChess" : "Командные шахматы на DuoChess"}"`), `${file}: localized image alt`);
    }
    assert(html.includes('property="og:site_name" content="DuoChess"'), `${file}: brand`);
    for (const lang of ["ru", "x-default"]) {
      assert(html.includes(`hreflang="${lang}" href="https://duochess.ru${route}"`), `${file}: ${lang} alternate`);
    }
    const fragment = JSDOM.fragment(appContent);
    // Every rules or play page must remain directly reachable without JavaScript.
    for (const destination of modeRoutes) {
      const href = destination + (locale === "en" ? "?lang=en" : "");
      const link = fragment.querySelector(`nav a[href="${href}"]`);
      assert(link?.textContent.trim(), `${file}: missing descriptive link to ${href}`);
      assert(!link.relList.contains("nofollow"), `${file}: nofollow on ${href}`);
    }
    const repositorySelector = 'a[href="https://github.com/miqonee/kaissa"]';
    const sourceLink = fragment.querySelector(`nav ${repositorySelector}`);
    assert(sourceLink, `${file}: crawlable source link without JS`);
    assert.equal(sourceLink.textContent.trim(), "", `${file}: compact icon-only navigation`);
    assert(sourceLink.classList.contains("repository-link--icon"));
    const articleSource = fragment.querySelector(`main > p ${repositorySelector}`);
    if (route === "/about") {
      assert(articleSource, `${file}: visible source link within About content`);
      assert.equal(articleSource.textContent.trim(), locale === "en" ? "Source code" : "Исходный код");
      assert.equal(articleSource.getAttribute("aria-label"), sourceLink.getAttribute("aria-label"));
      assert.equal(articleSource.target, "_blank");
      assert(articleSource.relList.contains("noopener") && articleSource.relList.contains("noreferrer"));
    } else {
      assert.equal(articleSource, null);
    }
    assert.equal(sourceLink.getAttribute("aria-label"), locale === "en" ? "Source code on GitHub" : "Исходный код на GitHub");
    assert(sourceLink.querySelector('svg[aria-hidden="true"][focusable="false"] path[d]'), `${file}: decorative repository icon`);
    assert.equal(sourceLink.target, "_blank");
    assert(sourceLink.relList.contains("noopener") && sourceLink.relList.contains("noreferrer"));
    const russianBrandNames = fragment.querySelector("main").textContent.match(/«Дуочес(?:с)?»/g) ?? [];
    assert.deepEqual(russianBrandNames, route === "/about" && locale === "ru" ? ["«Дуочес»", "«Дуочесс»"] : [], `${file}: Russian brand spellings appear only on the Russian About page`);
    if (route === "/" || route === "/about") {
      assert(appContent.includes(`<p>${escape(variants[locale].intro)}</p>`), `${file}: visible intro`);
      if (route === "/") {
        assert.match(variants[locale].intro, locale === "en" ? /no sign-up/i : /без регистрации/i);
        assert.match(variants[locale].intro, locale === "en" ? /no ads/i : /без рекламы/i);
        assert.match(variants[locale].description, locale === "en" ? /no ads/i : /без рекламы/i);
      }
      assert.match(appContent, locale === "en" ? /account.*?archive/is : /архив[^.]*?аккаунт/i, `${file}: guest access does not promise the archive`);
    }
    if (route === "/") assert(appContent.includes('href="/play/shuffled-chess'), `${file}: crawlable link to shuffled chess`);
    // Favicons must be present and located before any <script> in <head>
    const faviconIcoIdx = html.indexOf('href="/favicon.ico"');
    const faviconSvgIdx = html.indexOf('href="/favicon.svg"');
    const favicon120Idx = html.indexOf('href="/favicon-120x120.png"');
    const firstScriptIdx = html.indexOf("<script");
    assert(faviconIcoIdx > 0 && faviconIcoIdx < firstScriptIdx, `${file}: favicon.ico before scripts`);
    assert(faviconSvgIdx > 0 && faviconSvgIdx < firstScriptIdx, `${file}: favicon.svg before scripts`);
    assert(favicon120Idx > 0 && favicon120Idx < firstScriptIdx, `${file}: favicon-120x120.png before scripts`);

    const json = JSON.parse(
      html.match(
        /<script[^>]*type="application\/ld\+json">([\s\S]*?)<\/script>/,
      )[1],
    );
    if (route === "/") {
      assert.equal(json[0]["@type"], "WebSite");
      assert.equal(json[0].name, "DuoChess");
      assert.deepEqual(json[0].alternateName, ["Каисса", "Kaissa"]);
    }
    assert.equal(json[0].url, url);
    assert.equal(json[0].inLanguage, locale);
    assert.equal(json[0].image, "https://duochess.ru/favicon-512x512.png");
  }

for (const asset of [
  "favicon.ico",
  "favicon.svg",
  "favicon-16x16.png",
  "favicon-32x32.png",
  "favicon-48x48.png",
  "favicon-96x96.png",
  "favicon-120x120.png",
  "favicon-192x192.png",
  "favicon-512x512.png",
  "apple-touch-icon.png",
  "404.html",
]) {
  assert(
    existsSync(new URL("../dist/" + asset, import.meta.url)),
    `dist/${asset} exists`,
  );
}
const html404 = readFileSync(new URL("../dist/404.html", import.meta.url), "utf8");
assert(html404.includes('name="robots" content="noindex, follow"'), "404.html robots meta");
assert(html404.includes('href="/favicon-120x120.png"'), "404.html favicon 120x120");
assert(html404.includes('href="/rules/multiplayer"'), "404.html multiplayer link");

console.log(
  "OK: all public RU/EN HTML pages have matching metadata, favicons before scripts, canonical, alternates, structured data and content; 404.html and favicon assets verified",
);
