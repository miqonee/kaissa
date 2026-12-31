import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const base = process.env.KAISSA_SEO_BASE_URL ?? "http://127.0.0.1:8417";
assert(
  /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base),
  "Only a local preview server is supported",
);
const pages = JSON.parse(
  readFileSync(
    new URL("../client/src/content/seo-pages.json", import.meta.url),
    "utf8",
  ),
);
const crazyhouse = JSON.parse(
  readFileSync(
    new URL("../client/src/content/crazyhouse.json", import.meta.url),
    "utf8",
  ),
);
const { socialImage } = JSON.parse(readFileSync(new URL("../client/src/content/site.json", import.meta.url), "utf8"));
const imageUrl = "https://duochess.ru" + socialImage.path;
const headers = { "User-Agent": "TelegramBot" };
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
for (const route of [...Object.keys(pages), "/rules/crazyhouse"])
  for (const locale of ["ru", "en"]) {
    const pathname = route + (locale === "en" ? "?lang=en" : "");
    const r = await fetch(base + pathname, { headers });
    const html = await r.text();
    assert.equal(r.status, 200, pathname);
    assert(r.headers.get("content-type")?.includes("text/html"));
    const content =
      route === "/rules/crazyhouse" ? crazyhouse[locale] : pages[route][locale];
    assert(
      html.includes(`<title>${escape(content.title)}</title>`),
      pathname + " title",
    );
    assert(html.includes(`<html lang="${locale}"`), pathname + " lang");
    assert(html.includes(`property="og:image" content="${imageUrl}"`), pathname + " OG image");
    assert(html.includes(`name="twitter:image" content="${imageUrl}"`), pathname + " Twitter image");
    assert(html.includes(`property="og:image:alt" content="${escape(socialImage.alt[locale])}"`), pathname + " localized image alt");
    assert(
      html.includes(`rel="canonical" href="https://duochess.ru${pathname}"`),
      pathname + " canonical",
    );
    assert.equal(
      r.headers.get("strict-transport-security"),
      "max-age=31536000",
      pathname + " hsts",
    );
    assert.equal(
      r.headers.get("x-robots-tag"),
      ["/login", "/history"].includes(route) ? "noindex, follow" : "index, follow",
      pathname + " robots",
    );
  }
const login = await fetch(base + "/login?claim=1", { headers });
assert.equal(login.status, 200);
assert.equal(login.headers.get("x-robots-tag"), "noindex, follow");
await login.arrayBuffer();
for (const route of ["/admin", "/lobby/OG_PRIVATE_FIXTURE", "/game/92730450", "/replay/92730450"])
  for (const locale of ["ru", "en"]) {
    const suffix = locale === "en" ? "?lang=en" : "";
    const pathname = route + suffix;
    const r = await fetch(base + pathname, { headers });
    assert.equal(r.status, 200, pathname);
    assert.equal(r.headers.get("x-robots-tag"), "noindex, follow", pathname);
    const html = await r.text();
    assert(html.includes(`<html lang="${locale}"`), pathname + " localized no-JS shell");
    assert(html.includes('name="robots" content="noindex, follow"'), pathname + " HTML noindex");
    assert(html.includes(`property="og:url" content="https://duochess.ru/${suffix}"`), pathname + " neutral brand URL");
    assert(html.includes(`property="og:image" content="${imageUrl}"`), pathname + " share image");
    assert(html.includes(`property="og:image:alt" content="${escape(socialImage.alt[locale])}"`), pathname + " localized alt");
    assert(!html.includes("OG_PRIVATE_FIXTURE") && !html.includes("92730450"), pathname + " no private share data");
    assert(!/rel="canonical"|hreflang=|application\/ld\+json/.test(html), pathname + " no indexing metadata");
  }
for (const notFoundRoute of [
  "/not-a-real-page-for-seo-test",
  "/not-a-real-dir-for-seo-test/",
  "/spa-shell.html",
  "/spa-shell.en.html",
  "/assets/",
  "/pieces/",
  "/board/",
]) {
  const missing = await fetch(base + notFoundRoute, { redirect: "manual" });
  assert.equal(missing.status, 404, `${notFoundRoute} must return 404 directly without redirect`);
  assert.equal(missing.headers.get("x-robots-tag"), "noindex, follow", `${notFoundRoute} x-robots-tag`);
  await missing.arrayBuffer();
}
const redirect = await fetch(base + "/rules/duo/?lang=en", {
  redirect: "manual",
});
assert.equal(redirect.status, 301);
assert(redirect.headers.get("location")?.endsWith("/rules/duo?lang=en"));
assert.equal(redirect.headers.get("strict-transport-security"), "max-age=31536000", "redirect hsts");
await redirect.arrayBuffer();
const sitemap = await fetch(base + "/sitemap.xml");
assert.equal(sitemap.status, 200);
const xml = await sitemap.text();
assert(!xml.includes("/login</loc>"));
assert(!xml.includes("/players/Guest_"));
assert(xml.includes("/rules/crazyhouse</loc>"));
assert(xml.includes("/rules/multiplayer</loc>"));
assert(xml.includes("/achievements</loc>"));
assert(xml.includes("/achievements?lang=en</loc>"));
assert(xml.includes("/rules/duo-clash</loc>"));
assert(xml.includes("/rules/duo-clash?lang=en</loc>"));
assert(xml.includes("/rules/double</loc>"));
assert(xml.includes("/rules/double?lang=en</loc>"));
assert(xml.includes("/?lang=en</loc>"));
const robots = await (await fetch(base + "/robots.txt")).text();
assert(robots.includes("Disallow: /api/"));
assert(robots.includes("Allow: /favicon.ico"));
assert(!robots.includes("Disallow: /lobby/"));
for (const [iconPath, mime] of [
  ["/favicon.ico", "image/"],
  ["/favicon.svg", "image/svg+xml"],
  ["/favicon-120x120.png", "image/png"],
  ["/og-image.png", "image/png"],
  [socialImage.path, socialImage.type],
]) {
  const iconRes = await fetch(base + iconPath, { headers, redirect: "manual" });
  assert.equal(iconRes.status, 200, iconPath);
  assert(iconRes.headers.get("content-type")?.includes(mime), `${iconPath} content-type`);
  const body = Buffer.from(await iconRes.arrayBuffer());
  if (iconPath === socialImage.path) {
    assert.equal(body.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.deepEqual([body.readUInt32BE(16), body.readUInt32BE(20)], [socialImage.width, socialImage.height]);
  }
}
// Existing profiles must replace the app body as well as the homepage metadata.
const leaderboard = await (await fetch(base + '/api/users/leaderboard?mode=all')).json();
const profile = leaderboard.leaderboard?.[0];
if (profile) for (const locale of ['ru', 'en']) {
  const path = '/players/' + encodeURIComponent(profile.username) + (locale === 'en' ? '?lang=en' : '');
  const response = await fetch(base + path);
  const html = await response.text();
  assert.equal(response.status, 200, path);
  assert.equal((html.match(/<h1>/g) ?? []).length, 1, path + ' one H1');
  assert(html.includes(`<h1>${escape(profile.username)} — `), path + ' profile body');
  assert(!html.includes(pages['/'][locale].heading), path + ' no homepage body');
  assert(html.includes(`rel="canonical" href="https://duochess.ru${path}"`), path + ' canonical');
  const image = html.match(/property="og:image" content="([^"]+)"/)?.[1];
  const alt = html.match(/property="og:image:alt" content="([^"]+)"/)?.[1];
  assert(image && alt, path + ' profile card metadata');
  const card = new URL(image);
  assert.equal(card.origin, 'https://duochess.ru');
  assert.equal(card.pathname, path.split('?')[0] + (locale === 'en' ? '/card.en.jpg' : '/card.jpg'));
  assert(card.searchParams.get('v'), path + ' versioned profile card');
  assert(alt.includes(escape(profile.username)) && alt.includes(locale === 'en' ? 'player profile' : 'профиль игрока'),
    path + ' localized profile alt');
  assert(html.includes(`name="twitter:image" content="${image}"`), path + ' Twitter card');
  assert(html.includes(`name="twitter:image:alt" content="${alt}"`), path + ' Twitter alt');
  // Resolve the public image path against the same local server as the HTML.
  const preview = await fetch(base + card.pathname + card.search, { redirect: 'manual' });
  assert.equal(preview.status, 200, path + ' profile card response');
  assert.equal(preview.headers.get('content-type'), 'image/jpeg', path + ' profile card type');
  assert.equal(Buffer.from(await preview.arrayBuffer()).readUInt16BE(0), 0xffd8, path + ' JPEG signature');
}
console.log(
  `OK: Nginx serves ${(Object.keys(pages).length + 1) * 2} localized public pages, correct canonical/robots headers, transient noindex routes, real 404 (including trailing slash and asset dirs), query-preserving redirect, sitemap, robots, favicons and OG image`,
);
