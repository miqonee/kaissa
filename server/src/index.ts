import { createServer } from 'http';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { Server as SocketServer } from 'socket.io';
import { asyncRoute } from './http/asyncRoute.js';
import { env } from './env.js';
import { prisma } from './prisma.js';
import { register, login, logout, me, guest, claim } from './auth/auth.js';
import { requireAuth } from './auth/auth.js';
import { emailRouter } from './auth/emailRouter.js';
import { cleanEmailData } from './auth/emailCodes.js';
import { adminRouter, promoteConfiguredAdmins } from './admin/adminRouter.js';
import { feedbackRouter } from './feedback/router.js';
import { startCollectionBackfill } from './collection/backfill.js';
import { collectionRouter } from './collection/router.js';
import { lobbyRouter } from './lobby/lobbyRouter.js';
import { gamesRouter, usersRouter } from './users/usersRouter.js';
import { registerSocketHandlers } from './socket/router.js';
import { gamesManager, lobbies } from './state.js';
import { cleanupExpiredGuests } from './auth/guestCleanup.js';
import { presence } from './socket/presence.js';
import { seedBots } from './ai/botsSeed.js';
import { demoShowcase, cleanupPureBotGames } from './ai/demoShowcase.js';
import { profilePages } from './seo/profilePage.js';
import { seoRouter } from './seo/seoRouter.js';
import { cleanGeography, geographyVisit, geographyEnabled } from './geo/geography.js';
import { publicAnalyticsEnabled, publicAnalyticsEvent } from './analytics/publicMetrica.js';

function createRateLimiter(windowMs: number, maxRequests: number, errorMsg: string) {
  const requests = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [ip, rec] of requests.entries()) {
      if (now > rec.resetAt) requests.delete(ip);
    }
  }, windowMs);

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const rec = requests.get(ip);
    if (!rec || now > rec.resetAt) {
      requests.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }
    rec.count++;
    if (rec.count > maxRequests) {
      res.status(429).json({ error: errorMsg });
      return;
    }
    next();
  };
}

async function main(): Promise<void> {
  await prisma.$connect();
  await cleanupPureBotGames();
  await gamesManager.cleanupOnBoot();
  await seedBots();
  await promoteConfiguredAdmins(env.adminUserIds);

  const app = express();
  app.set('trust proxy', 1);

  // Базовые заголовки безопасности
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(cors({ origin: env.corsOrigin, credentials: true }));
  app.use(express.json());
  app.use(cookieParser());

  // In-memory rate limiting для авторизации (10 запросов в минуту на IP)
  const authLimiter = createRateLimiter(60_000, 10, 'Слишком много попыток. Подождите минуту.');

  // Auth
  app.post('/api/auth/register', authLimiter, asyncRoute(register));
  app.post('/api/auth/login', authLimiter, asyncRoute(login));
  app.post('/api/auth/logout', asyncRoute(logout));
  app.get('/api/auth/me', asyncRoute(me));

  // SEO (sitemap.xml, robots.txt)
  app.use(seoRouter);
  app.use(profilePages);

  app.post('/api/auth/guest', authLimiter, asyncRoute(guest));
  app.post('/api/auth/claim', authLimiter, asyncRoute(claim));
  const emailLimiter = createRateLimiter(60_000, 15, 'Слишком много попыток. Подождите минуту.');
  app.use('/api/auth', (req, res, next) => req.method === 'POST' ? emailLimiter(req, res, next) : next(), emailRouter);

  // REST
  app.use('/api/lobbies', lobbyRouter);
  app.use('/api/users', usersRouter);
  app.post('/api/collection/usage', createRateLimiter(60_000, 120, 'Too many requests'));
  app.use('/api/collection', collectionRouter);
  app.use('/api/games', gamesRouter);
  app.post('/api/feedback/usage', createRateLimiter(60_000, 120, 'Too many requests'));
  app.use('/api/feedback', feedbackRouter(false));
  app.use('/api/admin', requireAuth, adminRouter);

  if (geographyEnabled) {
    const visitLimiter = createRateLimiter(60_000, 120, 'Too many requests');
    app.post('/api/geography/visit', visitLimiter, asyncRoute(geographyVisit));
  } else {
    app.post('/api/geography/visit', (_req, res) => { res.sendStatus(204); });
  }
  if (publicAnalyticsEnabled) {
    const analyticsLimiter = createRateLimiter(60_000, 120, 'Too many requests');
    app.post('/api/analytics/public-event', analyticsLimiter, asyncRoute(publicAnalyticsEvent));
  } else {
    app.post('/api/analytics/public-event', (_req, res) => { res.sendStatus(204); });
  }
  void cleanGeography();
  setInterval(() => { void cleanGeography(); }, 24 * 60 * 60 * 1000).unref();

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  // Неизвестный API-роут — всегда JSON (чтобы фронт не получал HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Не найдено' });
  });

  // Единый обработчик ошибок: битый JSON в теле, необработанные исключения
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const isSyntax = err instanceof SyntaxError;
    if (!isSyntax) console.error('[kaissa] unhandled error:', err);
    res.status(isSyntax ? 400 : 500).json({
      error: isSyntax ? 'Некорректный JSON в запросе' : 'Внутренняя ошибка сервера',
    });
  });

  const httpServer = createServer(app);
  const io = new SocketServer(httpServer, {
    cors: { origin: env.corsOrigin, credentials: true },
    // Мягче к мобильным сетям: чаще пинг, дольше ждём ответ
    pingInterval: 20_000,
    pingTimeout: 25_000,
  });
  registerSocketHandlers(io);
  const cleanGuests = () => cleanupExpiredGuests([...presence.onlineUids(), ...lobbies.memberIds()])
    .catch(error => console.error('[guest-cleanup]', error));
  void cleanGuests();
  const cleanMail = () => cleanEmailData().catch(() => console.warn('[mail] Cleanup failed'));
  void cleanMail();
  setInterval(cleanMail, 15 * 60_000).unref();
  setInterval(() => { void cleanGuests(); }, 24 * 60 * 60 * 1000).unref();
  if (env.demoEnabled) demoShowcase.start(gamesManager);

  httpServer.listen(env.port, '0.0.0.0', () => {
    startCollectionBackfill();
    console.log(`[kaissa] server listening on 0.0.0.0:${env.port}`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
