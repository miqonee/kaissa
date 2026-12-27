import { pieceInfo, profileCopy, profileSchemaJson } from 'shared/figures';
import { publicCollection } from '../collection/public.js';
import { profileTotals } from '../ratings/profileTotals.js';
import { readFile } from 'node:fs/promises';
import { Router, type Response } from 'express';
import { prisma } from '../prisma.js';
import { asyncRoute } from '../http/asyncRoute.js';

export const profilePages = Router();
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const NOT_FOUND_HTML = `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex, follow" />
    <title>404 — Игрок не найден | DuoChess</title>
    <link rel="shortcut icon" href="/favicon.ico" type="image/x-icon" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="120x120" href="/favicon-120x120.png" />
    <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png" />
  </head>
  <body>
    <main>
      <h1>404 — Игрок не найден</h1>
      <p>Запрашиваемый профиль не существует или был удалён.</p>
      <nav>
        <a href="/">На главную</a> · <a href="/leaderboard">Рейтинг игроков</a>
      </nav>
    </main>
  </body>
</html>`;

function sendProfileNotFound(res: Response): void {
  res
    .status(404)
    .setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
    .setHeader('X-Robots-Tag', 'noindex, follow')
    .type('html')
    .send(NOT_FOUND_HTML);
}

profilePages.get(
  '/players/:username',
  asyncRoute(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { username: String(req.params.username) },
      select: { id: true, username: true, isGuest: true, isBot: true, wins: true, losses: true, draws: true, createdAt: true },
    });
    res.setHeader('Cache-Control', 'no-cache');
    if (!user) {
      sendProfileNotFound(res);
      return;
    }
    const en = req.query.lang === 'en';
    const url = `https://duochess.ru/players/${encodeURIComponent(user.username)}`;
    if (req.path.endsWith('/')) return void res.redirect(301, url + (en ? '?lang=en' : ''));
    const canonical = url + (en ? '?lang=en' : '');
    const [totals, cabinet] = await Promise.all([
      profileTotals(user),
      user.isGuest || user.isBot ? null : publicCollection(user.id),
    ]);
    const sharedPiece = cabinet?.pieces.find(p => String(p.id) === req.query.piece);
    const { title, description, image, alt } = profileCopy(
      user.username,
      totals.games,
      cabinet?.pieces ?? [],
      cabinet?.pinned ?? [],
      en,
      sharedPiece?.id,
    );
    // A social cache may distinguish earned pieces while search sees one canonical profile.
    const socialUrl = sharedPiece ? url + '?piece=' + sharedPiece.id + (en ? '&lang=en' : '') : canonical;
    const robots = user.isGuest || user.isBot ? 'noindex, follow' : 'index, follow';
    const schema = profileSchemaJson(user, canonical, en ? 'en' : 'ru', title, description);
    let html: string;
    try {
      html = await readFile(
        new URL(`../../../client/dist/index${en ? '.en' : ''}.html`, import.meta.url),
        'utf8',
      );
    } catch {
      res.status(503).setHeader('Retry-After', '60');
      res.type('text').send('Profile page is temporarily unavailable');
      return;
    }
    html = html
      .replace(/<title>.*?<\/title>/s, () => `<title>${escapeHtml(title)}</title>`)
      .replace(
        /<meta name="description" content="[^"]*"\s*\/?>/,
        () => `<meta name="description" content="${escapeHtml(description)}">`,
      )
      .replace(/<meta name="robots" content="[^"]*"\s*\/?>/, `<meta name="robots" content="${robots}">`)
      .replace(
        /<link rel="canonical" href="[^"]*"\s*\/?>/,
        `<link rel="canonical" href="${escapeHtml(canonical)}">`,
      )
      .replace(
        /<link rel="alternate" hreflang="([^"]*)" href="[^"]*"\s*\/?>/g,
        (_tag, lang) =>
          `<link rel="alternate" hreflang="${lang}" href="${escapeHtml(url + (lang === 'en' ? '?lang=en' : ''))}">`,
      )
      .replace(
        /<meta (property|name)="(og|twitter):(title|description|url)" content="[^"]*"\s*\/?>/g,
        (_tag, attr, prefix, key) =>
          `<meta ${attr}="${prefix}:${key}" content="${escapeHtml(key === 'title' ? title : key === 'description' ? description : socialUrl)}">`,
      )
      .replace(
        /<script id="kaissa-schema" type="application\/ld\+json">.*?<\/script>/s,
        () => schema ? `<script id="kaissa-schema" type="application/ld+json">${schema}</script>` : '',
      );
    if (image && alt) {
      html = html.replace(
        /<meta (property|name)="(og|twitter):image(:type|:alt)?" content="[^"]*"\s*\/?>/g,
        (_, attr, network, field) =>
          `<meta ${attr}="${network}:image${field ?? ''}" content="${escapeHtml(field === ':alt' ? alt : field === ':type' ? 'image/jpeg' : 'https://duochess.ru' + image)}">`,
      );
    }
    const suffix = en ? '?lang=en' : '';
    const shown =
      cabinet?.pinned.flatMap((id) =>
        cabinet.pieces.filter((p) => p.id === id).map((p) => pieceInfo(p, en)),
      ) ?? [];
    const preview = shown.length
      ? `<section><h2>${en ? 'Showcase' : 'Витрина'}</h2>${shown
          .map(
            (p) =>
              `<a href="/achievements${suffix}#piece-${p.id}-${p.grade}"><img width="96" height="96" alt="" src="${p.thumb}">${escapeHtml(p.name + ' · ' + p.metal)}</a>`,
          )
          .join(' ')}</section>`
      : '';
    const body = `<div class="app-shell"><main class="page"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p>${preview}<a href="/achievements${suffix}">${en ? 'Chess achievements' : 'Шахматные достижения'}</a> · <a href="/leaderboard${en ? '?lang=en' : ''}">${en ? 'Player ratings' : 'Рейтинг игроков'}</a></main></div>`;
    // Replace the initial app content without touching the head's noscript font links.
    html = html.includes('<!--kaissa-prerender-start-->')
      ? html.replace(/<!--kaissa-prerender-start-->[\s\S]*?<!--kaissa-prerender-end-->/, () => body)
      : html.replace('<div id="app"></div>', () => `<div id="app">${body}</div>`);

    res.setHeader('X-Robots-Tag', robots);
    res.type('html').send(html);
  }),
);

profilePages.get(['/players', '/players/', '/players/*'], (_req, res) => {
  sendProfileNotFound(res);
});
