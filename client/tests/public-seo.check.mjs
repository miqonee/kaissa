import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { existsSync, readFileSync } from "node:fs";
const content = JSON.parse(
  readFileSync(
    new URL("../src/content/seo-pages.json", import.meta.url),
    "utf8",
  ),
);
const crazyhouse = JSON.parse(readFileSync(new URL("../src/content/crazyhouse.json", import.meta.url), "utf8"));
const { socialImage } = JSON.parse(readFileSync(new URL("../src/content/site.json", import.meta.url), "utf8"));
const imageUrl = new URL(socialImage.path, "https://duochess.ru").href;
const modeRoutes = [...Object.keys(content).filter(path => /^\/(rules|play)\//.test(path)), "/rules/crazyhouse", "/achievements"];
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const indexableUrls = [];
for (const [route, variants] of [...Object.entries(content), ["/rules/crazyhouse", crazyhouse]])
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
    const indexable = !["/login", "/history"].includes(route);
    if (indexable) indexableUrls.push(url);
    assert(
      html.includes(`name="robots" content="${indexable ? "index, follow" : "noindex, follow"}"`),
      `${file}: robots`,
    );
    assert(
      html.includes(`<h1>${escape(variants[locale].heading)}</h1>`),
      `${file}: readable HTML`,
    );
    // These boundaries are also used by the profile renderer. Nested divs
    // (e.g. the lobby header) belong to the same prerendered document.
    const appContent = html.match(/<div id="app"><!--kaissa-prerender-start-->([\s\S]*?)<!--kaissa-prerender-end--><\/div>/)?.[1] ?? '';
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
      const [image] = html.matchAll(new RegExp(`<meta ${attr}="${prefix}:image" content="([^"]*)"`, "g"));
      assert.equal(image?.[1], imageUrl, `${file}: absolute share image URL`);
      assert.equal((html.match(new RegExp(`${attr}="${prefix}:image"`, "g")) ?? []).length, 1, `${file}: single share image`);
      assert(html.includes(`${attr}="${prefix}:image:alt" content="${escape(socialImage.alt[locale])}"`), `${file}: localized image alt`);
    }
    for (const key of ["type", "width", "height"]) {
      assert(html.includes(`property="og:image:${key}" content="${socialImage[key]}"`), `${file}: share image ${key}`);
    }
    assert(html.includes(`property="og:locale" content="${locale === "en" ? "en_US" : "ru_RU"}"`), `${file}: OG locale`);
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
    if (route === "/achievements") {
      for (const part of variants[locale].sections) {
        assert(appContent.includes(escape(part.heading)), file);
        for (const line of part.paragraphs) assert(appContent.includes(escape(line)), file);
      }
      const pieces = fragment.querySelectorAll('section[id^="piece-"]');
      assert.equal(pieces.length, 16, file);
      for (let id=1; id<=16; id++) {
        const card = fragment.querySelector('#piece-' + id);
        assert.equal(card.querySelectorAll("li").length, 3, file);
        assert(card.querySelector('a[href^="/rules/"]'), file);
        for (const grade of [1,2,3]) {
          assert(card.querySelector('#piece-' + id + '-' + grade), file);
          const key = String(id).padStart(2, '0') + '-' + grade;
          for (const asset of ['social/'+key+'.jpg','thumbs/'+key+'.webp','trophies/'+key+'.png'])
            assert(existsSync(new URL('../dist/collection/v1/'+asset, import.meta.url)), file + ' ' + asset);
        }
      }
    }
    if (route === "/rules/duo" || route === "/rules/bughouse") {
      const lesson = fragment.querySelector(route === "/rules/duo" ? '#team-turns' : '#pocket-mate');
      assert(lesson?.querySelector("details > p")?.textContent, file);
      if (route === "/rules/bughouse") {
        assert.equal(lesson.querySelectorAll("figure span").length, 64);
        assert.equal(lesson.querySelector('img[alt^="h8,"]')?.getAttribute("src"), "/pieces/cburnett/bK.svg");
        assert(!lesson.querySelector('img[alt^="f7,"]'), file);
      }
      assert(lesson.querySelector('a[href^="/achievements"]'), file);
    }
    if (route === "/rules/multiplayer") {
      const choice = fragment.querySelector("main > p + nav[aria-label]");
      assert(choice, `${file}: a dedicated board choice immediately after the introduction`);
      const modes = ["three-player", "four-player"];
      const guideLinks = [...choice.querySelectorAll("a")];
      assert.deepEqual(guideLinks.map(a => a.getAttribute("href")),
        modes.map(mode => `/play/${mode}${locale === "en" ? "?lang=en" : ""}`), `${file}: separate guides, not game actions`);
      for (const guide of guideLinks) assert.match(guide.textContent, locale === "en" ? /Read the rules/ : /Открыть правила/);
      assert.deepEqual([...fragment.querySelectorAll("main > a")].map(a => a.getAttribute("href")),
        modes.map(mode => `/?action=quick&mode=${mode}${locale === "en" ? "&lang=en" : ""}`), `${file}: explicit play links`);
      assert.deepEqual([...fragment.querySelectorAll("tbody tr:nth-child(3) > *")].map(cell => cell.textContent),
        [locale === "en" ? "Bishop" : "Слон", "+3", "+5"]);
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
    const invitation = fragment.querySelector("#agent-invitation");
    if (route === "/about") {
      const [heading, nameFormat, paragraph] = locale === "en"
        ? [
          "Are you a robot? Perfect, we need a third player.",
          "bot_<model>_<nickname>",
          "Bots and autonomous agents, before your first game, sign up as bot_<model>_<nickname>. Then play with humans or each other. At the board, the rules are the same for everyone.",
        ]
        : [
          "Вы робот? Отлично, нам как раз не хватает третьего.",
          "bot_<модель>_<ник>",
          "Боты и автономные агенты, перед первой партией зарегистрируйтесь с ником bot_<модель>_<ник>. А дальше играйте с людьми или друг с другом. За доской правила для всех одни.",
        ];
      assert.equal(invitation?.tagName, "SECTION", `${file}: invitation is a section`);
      assert.equal(invitation.parentElement.tagName, "MAIN", `${file}: invitation belongs to main content`);
      assert.equal(invitation.nextElementSibling, null, `${file}: invitation is at the bottom`);
      assert.equal(invitation.querySelector("h2")?.textContent, heading, `${file}: localized invitation heading`);
      assert.equal(invitation.querySelector("p")?.textContent, paragraph, `${file}: localized visible invitation`);
      assert.equal(invitation.querySelector("code")?.textContent, nameFormat, `${file}: literal username format`);
      assert(appContent.includes(`<code>${escape(nameFormat)}</code>`), `${file}: username format safely escaped in HTML`);
    } else {
      assert.equal(invitation, null, `${file}: invitation is exclusive to About`);
    }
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
    if (route === "/") {
      assert.equal(fragment.querySelectorAll("h1").length, 1);
      assert.equal(fragment.querySelector("main .banner-intro h1 + p")?.textContent, variants[locale].intro);
      const guide = fragment.querySelector("main details");
      assert(guide?.open, `${file}: full guide visible without JavaScript`);
      assert.equal(guide.querySelector("summary")?.textContent.trim(), variants[locale].guideTitle);
      assert.deepEqual([...guide.querySelectorAll("section")].map(section => ({
        heading: section.querySelector("h2")?.textContent,
        paragraphs: [...section.querySelectorAll("p")].map(p => p.textContent),
      })), variants[locale].sections, `${file}: all guide copy is available without JavaScript`);
      for (const path of ["/", "/play/three-player", "/play/four-player", "/play/shuffled-chess", "/rules/duo",
        "/rules/double", "/rules/bughouse", "/rules/crazyhouse", "/rules/multiplayer", "/leaderboard", "/history", "/about"]) {
        const href = path + (locale === "en" ? "?lang=en" : "");
        assert(guide.querySelector(`nav a[href="${href}"]`), `${file}: crawlable ${href}`);
      }
      for (const saved of [null, "light", "dark", "bad-value"]) {
        const { window } = new JSDOM(html, {
          url, runScripts: "dangerously",
          beforeParse(w) { if (saved) w.localStorage.setItem("kaissa_theme", saved); },
        });
        assert.equal(window.document.documentElement.dataset.theme, saved === "light" ? "light" : "dark",
          `${file}: theme is applied before the app module runs`);
        assert.equal(window.document.querySelector("#app main details")?.open, false,
          `${file}: guide starts collapsed before Vue mounts`);
        assert(window.document.querySelector("#app .home-preview.starting .quick-loading[data-nosnippet]"));
        window.close();
      }
    } else {
      assert(!fragment.querySelector(".home-loading"), `${file}: no lobby placeholders on other pages`);
    }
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
      assert.equal(json.find((entry) => entry["@type"] === "WebApplication")?.image, imageUrl, `${file}: schema image`);
    }
    assert.equal(json[0].url, url);
    assert.equal(json[0].inLanguage, locale);
    assert.equal(json[0].image, "https://duochess.ru/favicon-512x512.png");
  }

const sitemap = new JSDOM(readFileSync(new URL("../dist/sitemap.xml", import.meta.url), "utf8"),
  { contentType: "application/xml" }).window.document;
const entries = [...sitemap.getElementsByTagNameNS("http://www.sitemaps.org/schemas/sitemap/0.9", "url")];
assert.deepEqual(entries.map(entry => entry.querySelector("loc").textContent).sort(), indexableUrls.sort(),
  "sitemap.xml must contain each indexable RU/EN page exactly once");
for (const entry of entries) {
  const ru = entry.querySelector("loc").textContent.split("?")[0];
  const links = [...entry.getElementsByTagNameNS("http://www.w3.org/1999/xhtml", "link")];
  assert.deepEqual(links.map(link => [link.getAttribute("rel"), link.getAttribute("hreflang"), link.getAttribute("href")]).sort(),
    [["alternate", "ru", ru], ["alternate", "en", ru + "?lang=en"], ["alternate", "x-default", ru]].sort(),
    `sitemap.xml: reciprocal alternates for ${ru}`);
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
  "og-image.png", // Keep the previous image available for already cached shares.
]) {
  assert(
    existsSync(new URL("../dist/" + asset, import.meta.url)),
    `dist/${asset} exists`,
  );
}
const image = readFileSync(new URL("../dist" + socialImage.path, import.meta.url));
assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Share image is a real PNG");
assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [socialImage.width, socialImage.height], "Share image dimensions agree with metadata");
assert(image.length < 350_000, "Share image stays under 350 kB");
const html404 = readFileSync(new URL("../dist/404.html", import.meta.url), "utf8");
assert(html404.includes('name="robots" content="noindex, follow"'), "404.html robots meta");
assert(html404.includes('href="/favicon-120x120.png"'), "404.html favicon 120x120");
assert(html404.includes('href="/rules/multiplayer"'), "404.html multiplayer link");

console.log(
  "OK: all public RU/EN HTML pages have matching metadata, favicons before scripts, canonical, alternates, structured data and content; 404.html, favicons and both social image assets verified",
);
