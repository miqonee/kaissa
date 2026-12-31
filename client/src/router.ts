import { createRouter, createWebHistory, START_LOCATION } from 'vue-router';
import { nextTick } from 'vue';
import { useI18n } from './stores/i18n';
import { useAuthStore } from './stores/auth';
import { needsAnalyticsDocumentNavigation, trackPage } from './utils/analytics';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('./pages/HomePage.vue'),
      meta: { title: 'Шахматы на двоих онлайн: играть 2 на 2 и в Багхаус | Каисса' },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('./pages/LoginPage.vue'),
      meta: { title: 'Вход и регистрация в шахматном клубе | Каисса' },
    },
    {
      path: '/table-setup',
      name: 'table-setup',
      component: () => import('./pages/TableSetupPage.vue'),
    },
    {
      path: '/invite/:code',
      name: 'table-invite',
      component: () => import('./pages/TableSetupPage.vue'),
    },
    {
      path: '/lobby/:id',
      name: 'lobby',
      component: () => import('./pages/LobbyPage.vue'),
      meta: { title: 'Лобби матча | Каисса' },
    },
    {
      path: '/game/:id',
      name: 'game',
      component: () => import('./pages/GameRoute.vue'),
      meta: { title: (to: any) => `Партия #${to.params.id} | Каисса` },
    },
    {
      path: '/my-table',
      name: 'my-table',
      component: () => import('./pages/MyTablePage.vue'),
    },
    {
      path: '/feedback/home',
      name: 'feedback-home',
      component: () => import('./pages/HomePage.vue'),
    },
    {
      path: '/feedback',
      name: 'feedback',
      component: () => import('./pages/FeedbackPage.vue'),
    },
    {
      path: '/history',
      name: 'history',
      component: () => import('./pages/HistoryPage.vue'),
      meta: {
        title: 'Архив партий: реплеи командных шахмат 2 на 2 и Багхауса | Каисса',
        description: 'Архив сыгранных матчей на платформе Каисса. Интерактивный просмотр реплеев игр 2х2 и шведских шахмат, история ходов и анализ партий.',
      },
    },
    { path: '/replay/:id', redirect: '/history' },
    {
      path: '/players/:username',
      name: 'profile',
      component: () => import('./pages/ProfilePage.vue'),
      meta: { title: (to: any) => `Профиль игрока ${to.params.username}: рейтинг и статистика | Каисса` },
    },
    { path: '/achievements', name: 'achievements', component: () => import('./pages/AchievementsPage.vue') },
    {
      path: '/rules/bughouse',
      name: 'rules-bughouse',
      component: () => import('./pages/BughouseRulesPage.vue'),
      meta: {
        title: 'Правила шведских шахмат (Багхаус) онлайн: тактика и дропы | Каисса',
        description:
          'Подробные правила шведских шахмат (багхаус) онлайн. Как передавать сбитые фигуры партнёру, правила дропа на доску, разжалование пешек и тактика победы в паре.',
      },
    },
    {
      path: '/rules/crazyhouse', name: 'rules-crazyhouse',
      component: () => import('./pages/CrazyhouseRulesPage.vue'),
      meta: { title: 'Crazyhouse онлайн: правила 1×1 и 2×2 | Каисса', description: 'Резерв, дропы и превращения в Crazyhouse. Играйте 1×1 или командой 2×2 с людьми и ботами.' },
    },
    {
      path: '/rules/duo',
      name: 'rules-duo',
      component: () => import('./pages/DuoRulesPage.vue'),
      meta: {
        title: 'Командные шахматы 2 на 2 на одной доске: правила игры | Каисса',
        description:
          'Официальные правила командных шахмат 2 на 2 на одной доске. Поочерёдные ходы напарников, командные часы, тактика игры в паре на платформе Каисса.',
      },
    },
    { path: '/rules/duo-clash', name: 'rules-duo-clash', component: () => import('./pages/ClashRulesPage.vue'), meta: { title: 'Duo Clash — правила матча 2×2 | DuoChess' } },
    { path: '/rules/double', name: 'rules-double', component: () => import('./pages/DoubleRulesPage.vue'), meta: { title: 'Двойные шахматы — правила 16×8 | Каисса' } },
    { path: '/play/shuffled-chess', name: 'shuffled-chess', component: () => import('./pages/ShuffledChessPage.vue') },
    {
      path: '/play/:mode(three-player|four-player)',
      name: 'multiplayer-play',
      component: () => import('./pages/MultiplayerPlayPage.vue'),
      props: true,
    },
    { path: '/rules', redirect: '/rules/duo' },
    {
      path: '/rules/multiplayer',
      name: 'rules-multiplayer',
      component: () => import('./pages/MultiplayerRulesPage.vue'),
      meta: {
        title: 'Шахматы на троих и четверых онлайн: правила 3 и 4 игрока | Каисса',
        description:
          'Правила шахмат на 3 и 4 игроков онлайн (Free-For-All): крестообразная доска 14×14 и шестиугольная доска из 96 клеток, начисление очков за фигуры и мат.',
      },
    },
    {
      path: '/about',
      name: 'about',
      component: () => import('./pages/AboutPage.vue'),
      meta: {
        title: 'О платформе Каисса: командные шахматы 2 на 2 и Багхаус онлайн',
        description:
          'Платформа Каисса — современный шахматный клуб для командных шахмат 2х2 и багхауса в реальном времени. Рейтинг Elo, боты на базе Stockfish WASM, открытый код.',
      },
    },
    {
      path: '/leaderboard',
      name: 'leaderboard',
      component: () => import('./pages/LeaderboardPage.vue'),
      meta: {
        title: 'Таблица лидеров: рейтинг игроков в шахматы 2 на 2 и Багхаус | Каисса',
        description: 'Рейтинг игроков и таблица лидеров шахматной платформы Каисса. Рейтинг Elo, статистика побед и поражений в командных шахматах 2х2 и шведских шахматах.',
      },
    },
    {
      path: '/admin',
      name: 'admin',
      component: () => import('./pages/AdminPage.vue'),
      meta: { title: 'Панель администратора | Каисса' },
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('./pages/NotFoundPage.vue'),
      meta: { title: '404 — Страница не найдена | Каисса' },
    },
  ],
});

router.beforeEach(async (to, from) => {
  const i18n = useI18n();
  if (from.name && i18n.locale === 'en' && !to.query.lang) return { path: to.path, query: { ...to.query, lang: 'en' }, hash: to.hash, replace: true };
  // Don't carry the analytics SDK into another collection scope via SPA history.
  if (needsAnalyticsDocumentNavigation(to.fullPath)) {
    const href = router.resolve(to).href;
    if (from === START_LOCATION) window.location.replace(href);
    else window.location.assign(href);
    return false;
  }
  i18n.setLocale(to.query.lang === 'en' ? 'en' : 'ru', false);
  const auth = useAuthStore();
  const needsSession = ['lobby', 'history', 'admin', 'login', 'feedback', 'feedback-home'].includes(String(to.name));
  if (!auth.checked) {
    if (needsSession) await auth.check();
    else void auth.check();
  }
  if (to.name === 'lobby' && !auth.user) {
    try { await auth.ensureGuest(); }
    catch { return { name: 'login', query: { redirect: to.fullPath, guestError: '1' } }; }
  }
  if ((to.name === 'feedback' || to.name === 'feedback-home') && (!auth.user || auth.user.isGuest || auth.user.isBot)) return i18n.localizedPage('/');
  if (to.name === 'history' && (!auth.user || auth.user.isGuest)) return { name: 'login', query: { redirect: to.fullPath, ...(auth.user?.isGuest ? { claim: '1' } : {}) } };
  const requiresAuth = to.name === 'lobby' || to.name === 'admin';
  if (requiresAuth && !auth.user) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }
  if (to.name === 'admin' && !auth.user?.isAdmin) {
    return { name: 'home' };
  }
});

router.afterEach((to, from, failure) => {
  if (failure || typeof window === 'undefined') return;
  window.scrollTo({ top: 0, behavior: 'instant' });
  nextTick(() => trackPage(to.fullPath, from === START_LOCATION ? undefined : from.fullPath));
});
