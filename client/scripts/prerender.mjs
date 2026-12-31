import fs from "node:fs";
import { CROSS_TOPOLOGY, HEX_TOPOLOGY } from "shared/multi";
import path from "node:path";
import { PIECES } from "shared";
import { lessonSquares } from "shared/pocket";
import { bronzeGoal, guideForPiece, labels, lessonCopy, pieceInfo } from "shared/figures";
import { fileURLToPath } from "node:url";
const clientDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const distDir = path.join(clientDir, "dist");
const baseHtml = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
const pages = JSON.parse(
  fs.readFileSync(path.join(clientDir, "src/content/seo-pages.json"), "utf8"),
);
const crazyhouse = JSON.parse(
  fs.readFileSync(path.join(clientDir, "src/content/crazyhouse.json"), "utf8"),
);
const site = JSON.parse(
  fs.readFileSync(path.join(clientDir, "src/content/site.json"), "utf8"),
);
const agentInvitation = JSON.parse(
  fs.readFileSync(path.join(clientDir, "src/content/about-agent-invitation.json"), "utf8"),
);
const domain = "https://duochess.ru";
const socialImage = site.socialImage;
const socialImageUrl = domain + socialImage.path;
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const githubPaths = JSON.parse(
  fs.readFileSync(path.join(clientDir, "src/components/github-paths.json"), "utf8"),
);
const githubIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${githubPaths.map(d => `<path d="${escape(d)}"/>`).join("")}</svg>`;
const canonical = (route, locale) =>
  domain + route + (locale === "en" ? "?lang=en" : "");
const repositoryLink = (locale, iconOnly = false) =>
  `<a class="repository-link${iconOnly ? " repository-link--icon" : ""}" href="${escape(site.repository)}" aria-label="${escape(site.repositoryAccessibleLabel[locale])}" target="_blank" rel="noopener noreferrer">${githubIcon}${iconOnly ? "" : escape(site.repositoryLabel[locale])}</a>`;
const links = (locale) => {
  const en = locale === "en";
  return `<nav aria-label="${en ? "Explore DuoChess" : "Разделы DuoChess"}"><a href="/${en ? "?lang=en" : ""}">${en ? "Play" : "Играть"}</a> · ${[
    ["/play/three-player", pages["/play/three-player"][locale].heading],
    ["/play/four-player", pages["/play/four-player"][locale].heading],
    ["/play/shuffled-chess", en ? "Shuffled chess" : "Шахматы со случайной расстановкой"],
    ["/rules/duo", "2×2"],
    ["/rules/duo-clash", "Duo Clash"],
    ["/rules/double", en ? "Double Chess" : "Двойные шахматы"],
    ["/rules/bughouse", en ? "Bughouse" : "Багхаус"],
    ["/rules/crazyhouse", "Crazyhouse"],
    ["/rules/multiplayer", en ? "3 & 4 Players" : "3 и 4 игрока"],
    ["/achievements", en ? "Achievements" : "Достижения"],
    ["/leaderboard", en ? "Ratings" : "Рейтинг"],
    ["/history", en ? "Game archive" : "Архив"],
    ["/about", en ? "About" : "О клубе"],
  ]
    .map(
      ([route, title]) =>
        `<a href="${route}${en ? "?lang=en" : ""}">${title}</a>`,
    )
    .join(" · ")} ${repositoryLink(locale, true)}</nav>`;
};
function multiplayerRules(page, locale) {
  const guides = Object.entries(page.guides);
  const three = HEX_TOPOLOGY.pieceValues();
  const four = CROSS_TOPOLOGY.pieceValues();
  const nav = guides.map(([mode, guide]) =>
    `<a href="/play/${mode}${locale === "en" ? "?lang=en" : ""}">${escape(guide.label)}: ${escape(guide.board)} · ${escape(page.open)}</a>`
  ).join(" · ");
  const rows = Object.entries(page.pieces).map(([role, label]) =>
    `<tr><th scope="row">${escape(label)}</th><td>+${three[role]}</td><td>+${four[role]}</td></tr>`
  ).join("");
  const columns = [page.capture, ...guides.map(([, guide]) => guide.label)]
    .map(label => `<th scope="col">${escape(label)}</th>`).join("");
  const questions = page.sections.map(s =>
    `<details><summary>${escape(s.heading)}</summary>${s.paragraphs.map(p => `<p>${escape(p)}</p>`).join("")}</details>`
  ).join("");
  const quick = guides.map(([mode, guide]) =>
    `<a href="${escape(pages[`/play/${mode}`][locale].actions[0].href)}">${escape(guide.play)}</a>`
  ).join(" · ");
  return `<main><h1>${escape(page.heading)}</h1><p>${escape(page.intro)}</p>
    <nav aria-label="${escape(page.choose)}">${nav}</nav>
    <h2 id="points">${escape(page.points)}</h2><p>${escape(page.summary)}</p>
    <table aria-labelledby="points"><thead><tr>${columns}</tr></thead><tbody>${rows}</tbody></table><p>${escape(page.example)}</p>
    <h2>${escape(page.questions)}</h2>${questions}
    <h2>${escape(page.quick)}</h2><p>${escape(page.quickIntro)}</p>${quick}${links(locale)}</main>`;
}
// Match the public lobby while Vue loads. The guide is a native disclosure
// so the complete text and navigation also work when scripts never run.
function home(page, locale, sections) {
  const en = locale === "en";
  const suffix = en ? "?lang=en" : "";
  return `<header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/${suffix}" aria-label="${escape(site.name)}" aria-current="page">
        <svg width="26" height="26" viewBox="12 24 136 136" aria-hidden="true">
          <rect x="24" y="42" width="46" height="46" rx="12" fill="var(--felt-2)"/>
          <rect x="86" y="36" width="46" height="46" rx="12" fill="var(--accent-2)"/>
          <rect x="24" y="98" width="46" height="46" rx="12" fill="var(--accent-2)"/>
          <rect x="80" y="98" width="46" height="46" rx="12" fill="var(--felt-2)"/>
        </svg>
        <span class="brand-name">${escape(site.name)}</span>
      </a>
      <nav><a class="header-control header-nav-link" href="/leaderboard${suffix}">${en ? "Leaderboard" : "Рейтинг"}</a></nav>
    </div>
  </header>
  <main>
    <div class="home home-preview">
      <section class="banner-intro"><h1>${escape(page.heading)}</h1><p>${escape(page.intro)}</p></section>
      <div class="panel home-loading quick-loading" role="status" data-nosnippet>
        <h2>${en ? "Quick play" : "Быстрая игра"}</h2>
        <span>${en ? "Loading…" : "Загрузка…"}</span>
      </div>
      <div class="home-grid">
        <div class="lobbies-col">
          <section class="panel tables-panel home-loading" aria-hidden="true" data-nosnippet>
            <div class="panel-head"><h2>${en ? "Open Tables" : "Открытые столы"}</h2></div>
            <div class="panel-body tables-body"></div>
          </section>
          <details class="home-guide home-guide-disclosure" open>
            <summary><h2>${escape(page.guideTitle)}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></h2></summary>
            <script>
              // Collapse before the first paragraph is parsed. Without scripts the guide stays expanded.
              document.currentScript.parentElement.open = false;
              document.currentScript.closest('.home-preview').classList.add('starting');
              document.querySelector('script[type="module"]')?.addEventListener('error', () => {
                document.querySelector('.home-preview')?.classList.remove('starting');
              });
            </script>
            <div class="home-guide-content">${sections}${links(locale)}</div>
          </details>
        </div>
        <section class="panel home-loading" aria-hidden="true" data-nosnippet>
          <div class="panel-head"><h2>${en ? "Now Playing" : "Сейчас в игре"}</h2></div>
          <div class="panel-body"></div>
        </section>
      </div>
    </div>
  </main>`;
}
function collectionContent(route, locale) {
  const en = locale === "en";
  const suffix = en ? "?lang=en" : "";
  if (route === "/achievements") {
    const { grades } = labels(en);
    return PIECES.map(spec => {
      const piece = pieceInfo({ id: spec.id, grade: 1 }, en);
      const levels = [1,2,3].map(grade => {
        const { fact } = pieceInfo({ id: spec.id, grade }, en);
        return `<li id="piece-${spec.id}-${grade}">${escape(grades[grade])} · ${escape(fact)}</li>`;
      }).join("");
      return `<section id="piece-${spec.id}"><h2>${escape(piece.name)}</h2><img src="${piece.thumb}" width="104" height="104" alt="" loading="lazy"><p>${escape(piece.rarity)} · ${escape(bronzeGoal(piece))}</p><p>${escape(piece.rule)}</p><ul>${levels}</ul><a href="${guideForPiece(piece.id)}${suffix}">${en?"How to play":"Правила игры"}</a></section>`;
    }).join("");
  }
  if (route !== "/rules/duo" && route !== "/rules/bughouse") return "";
  const team = route === "/rules/duo";
  const lesson = lessonCopy(team, en);
  const piece = pieceInfo({ id: team ? 4 : 14, grade: 1 }, en);
  const position = team ? "" : `<figure style="margin:1em 0;max-width:380px">
    <div style="display:grid;grid-template-columns:repeat(8,1fr)">${lessonSquares(en, false).map(cell =>
      `<span style="display:block;aspect-ratio:1;background:${cell.dark ? "#628670" : "#f3debc"}">` +
      (cell.src ? `<img style="display:block;width:100%" src="${cell.src}" alt="${escape(cell.label)}">` : "") + "</span>"
    ).join("")}</div><figcaption>${en?"White to move · Knight in pocket":"Ход белых · Конь в кармане"}</figcaption></figure>`;
  return `<section id="${team?"team-turns":"pocket-mate"}"><h2>${escape(lesson.title)}</h2><p>${escape(lesson.intro)}</p>${position}<details><summary>${en?"Solution":"Решение"}</summary><p>${escape(lesson.answer)}</p></details><a href="/achievements${suffix}#piece-${piece.id}">${escape(piece.name)}</a> · ${escape(piece.rule)}</section>`;
}
function content(page, route, locale) {
  if (route === "/rules/multiplayer") return multiplayerRules(page, locale);
  if (route === "/rules/crazyhouse") {
    const c = crazyhouse[locale];
    return `<main><h1>${escape(c.heading)}</h1><p>${escape(c.intro)}</p><h2>${escape(c.formatsTitle)}</h2><p>${escape(c.solo)}</p><p>${escape(c.team)}</p><p>${escape(c.difference)}</p><h2>${escape(c.rulesTitle)}</h2><ul>${c.rules.map((rule) => `<li>${escape(rule)}</li>`).join("")}</ul><h2>${escape(c.examplesTitle)}</h2>${c.examples.map((e) => `<section><h3>${escape(e.title)}</h3><p>${escape(e.caption)}</p></section>`).join("")}<h2>${escape(c.endTitle)}</h2><p>${escape(c.end)}</p><h2>${escape(c.startTitle)}</h2><p>${escape(c.start)}</p><a href="/?action=quick&amp;mode=crazyhouse${locale === "en" ? "&amp;lang=en" : ""}">${escape(c.playSolo)}</a> · <a href="/?action=quick&amp;mode=crazyhouse-team${locale === "en" ? "&amp;lang=en" : ""}">${escape(c.playTeam)}</a>${links(locale)}</main>`;
  }
  const sections = page.sections.map(s =>
    `<section><h2>${escape(s.heading)}</h2>${s.paragraphs.map(p => `<p>${escape(p)}</p>`).join("")}</section>`
  ).join("");
  if (route === "/") return home(page, locale, sections);
  const actions = (page.actions ?? []).map(action =>
    `<a href="${escape(action.href)}">${escape(action.label)}</a>`
  ).join(" · ");
  const bracket = page.bracket
    ? `<section><h2>${escape(page.bracket.heading)}</h2><p>${escape(page.bracket.intro)}</p><ul>${Object.values(page.bracket.cases)
        .map(c => `<li><strong>${escape(c.label)} · ${escape(c.score)}</strong> ${escape(c.summary)}</li>`)
        .join("")}</ul></section>`
    : "";
  const aboutSource = route === "/about" ? `<p>${repositoryLink(locale)}</p>` : "";
  const invitation = agentInvitation[locale];
  const aboutInvitation = route === "/about"
    ? `<section id="agent-invitation"><h2>${escape(invitation.heading)}</h2><p>${escape(invitation.beforeName)} <code>${escape(invitation.nameFormat)}</code>. ${escape(invitation.afterName)}</p></section>`
    : "";
  return `<main><h1>${escape(page.heading)}</h1><p>${escape(page.intro)}</p>${aboutSource}${actions}${bracket}${sections}${collectionContent(route, locale)}${links(locale)}${aboutInvitation}</main>`;
}
function schemaFor(page, route, locale) {
  const url = canonical(route, locale);
  const orgName = site.name;
  const publisher = {
    "@type": "Organization",
    name: orgName,
    url: `${domain}/`,
    logo: {
      "@type": "ImageObject",
      url: `${domain}/favicon-512x512.png`,
      width: 512,
      height: 512,
    },
  };
  const result = [
    {
      "@context": "https://schema.org",
      "@type": route === "/" ? "WebSite" : "WebPage",
      name: route === "/" ? orgName : page.title,
      ...(route === "/" && { alternateName: site.formerNames }),
      description: page.description,
      url,
      inLanguage: locale,
      image: `${domain}/favicon-512x512.png`,
      publisher,
    },
  ];
  if (route === "/")
    result.push({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: orgName,
      url,
      description: page.description,
      applicationCategory: "GameApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      offers: { "@type": "Offer", price: "0", priceCurrency: "RUB" },
      inLanguage: locale,
      image: socialImageUrl,
      author: publisher,
    });
  else
    result.push({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: locale === "en" ? "Home" : "Главная",
          item: canonical("/", locale),
        },
        {
          "@type": "ListItem",
          position: 2,
          name: page.heading ?? page.title,
          item: url,
        },
      ],
    });
  return result;
}
const schemaTag = /<script\s+(?:id="kaissa-schema"\s+)?type="application\/ld\+json">.*?<\/script>/s;
const homepageNoscript = /<!-- Семантический контент для поисковых ботов и пользователей без JS -->\s*<noscript>[\s\S]*?<\/noscript>/;

function render(page, route, locale, spaShell = false) {
  const url = canonical(route, locale);
  let html = baseHtml
    .replace(/<html lang="[^"]*"/, `<html lang="${locale}"`)
    .replace(/<title>.*?<\/title>/s, `<title>${escape(page.title)}</title>`);
  const setMeta = (attr, name, value) => {
    const regex = new RegExp(
      `<meta\\s+${attr}="${name}"\\s+content="[^"]*"\\s*/?>`,
      "i",
    );
    const tag = `<meta ${attr}="${name}" content="${escape(value)}" />`;
    html = regex.test(html)
      ? html.replace(regex, tag)
      : html.replace("</head>", `    ${tag}\n  </head>`);
  };
  setMeta("name", "description", page.description);
  setMeta(
    "name",
    "robots",
    spaShell || ["/login", "/history"].includes(route) ? "noindex, follow" : "index, follow",
  );
  setMeta(
    "name",
    "keywords",
    locale === "en"
      ? "team chess, double chess, bughouse, crazyhouse, 2v2 chess, 3 player chess, 4 player chess, Kaissa"
      : "командные шахматы, двойные шахматы, багхаус, crazyhouse, шахматы 2 на 2, шахматы на троих, шахматы на четверых, шахматы на 3 игрока, шахматы на 4 игрока, Каисса",
  );
  for (const prefix of ["og", "twitter"]) {
    const attr = prefix === "og" ? "property" : "name";
    setMeta(attr, `${prefix}:title`, page.title);
    setMeta(attr, `${prefix}:description`, page.description);
  }
  setMeta("property", "og:image", socialImageUrl);
  setMeta("property", "og:image:type", socialImage.type);
  setMeta("property", "og:image:width", socialImage.width);
  setMeta("property", "og:image:height", socialImage.height);
  setMeta("property", "og:image:alt", socialImage.alt[locale]);
  setMeta("name", "twitter:image", socialImageUrl);
  setMeta("name", "twitter:image:alt", socialImage.alt[locale]);
  setMeta("property", "og:url", url);
  setMeta("property", "og:locale", locale === "en" ? "en_US" : "ru_RU");
  setMeta(
    "property",
    "og:locale:alternate",
    locale === "en" ? "ru_RU" : "en_US",
  );
  setMeta("property", "og:site_name", site.name);
  // A direct lobby/game link must reveal no session data and must not look
  // like an indexable home page to crawlers that do not execute JavaScript.
  if (spaShell) {
    return html
      .replace(/<link\s+rel="canonical"[^>]*>\s*/i, "")
      .replace(/<link\s+rel="alternate"\s+hreflang="[^"]*"[^>]*>\s*/gi, "")
      .replace(schemaTag, "")
      .replace(homepageNoscript, locale === "en"
        ? "<noscript><p>Enable JavaScript to open this page.</p></noscript>"
        : "<noscript><p>Включите JavaScript, чтобы открыть эту страницу.</p></noscript>");
  }
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${url}" />`,
  );
  for (const lang of ["ru", "en", "x-default"])
    html = html.replace(
      new RegExp(
        `<link\\s+rel="alternate"\\s+hreflang="${lang}"\\s+href="[^"]*"\\s*/?>`,
        "i",
      ),
      `<link rel="alternate" hreflang="${lang}" href="${canonical(route, lang === "en" ? "en" : "ru")}" />`,
    );
  html = html.replace(
    schemaTag,
    `<script id="kaissa-schema" type="application/ld+json">${JSON.stringify(schemaFor(page, route, locale)).replace(/</g, "\\u003c")}</script>`,
  );
  // Publish readable content as the initial app document, not only inside noscript.
  // Vue replaces this shell on mount; no hydration-specific markup is required.
  html = html.replace('<div id="app"></div>', `<div id="app"><!--kaissa-prerender-start--><div class="app-shell">${content(page, route, locale).replace('<main>', '<main class="page">')}</div><!--kaissa-prerender-end--></div>`);
  html = html.replace(homepageNoscript, "");
  return html;
}
const routes = [...Object.keys(pages), "/rules/crazyhouse"];
for (const route of routes)
  for (const locale of ["ru", "en"]) {
    const page =
      route === "/rules/crazyhouse" ? crazyhouse[locale] : pages[route][locale];
    const file =
      route === "/"
        ? `index${locale === "en" ? ".en" : ""}.html`
        : `${route.slice(1)}${locale === "en" ? ".en" : ""}.html`;
    const target = path.join(distDir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, render(page, route, locale));
  }
for (const locale of ["ru", "en"]) {
  const filename = `spa-shell${locale === "en" ? ".en" : ""}.html`;
  fs.writeFileSync(path.join(distDir, filename), render(pages["/"][locale], "/", locale, true));
}
console.log(
  `[prerender] Rendered ${routes.length} routes in RU and EN (${routes.length * 2} HTML pages).`,
);
