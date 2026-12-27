import assert from 'node:assert/strict';
// Самопроверка управления мета-тегами и SEO-параметрами:
// node --experimental-strip-types client/tests/seo.check.ts
import {
  createCanonicalUrl,
  toAbsoluteUrl,
  usePageSeo,
  useSeo,
  BASE_CANONICAL_DOMAIN,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  DEFAULT_KEYWORDS,
  DEFAULT_OG_IMAGE,
  SITE_NAME,
} from '../src/composables/useSeo.ts';
import { ref, computed, createApp } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createPinia } from 'pinia';

console.log('=== 1. Проверка базовых констант и домена ===');
assert(BASE_CANONICAL_DOMAIN === 'https://duochess.ru', `BASE_CANONICAL_DOMAIN must be https://duochess.ru`);
assert(DEFAULT_OG_IMAGE === 'https://duochess.ru/og-image-v2.png', `DEFAULT_OG_IMAGE invalid: ${DEFAULT_OG_IMAGE}`);
assert(SITE_NAME === 'DuoChess', `SITE_NAME must be DuoChess`);
assert(typeof DEFAULT_TITLE === 'string' && DEFAULT_TITLE.includes('DuoChess'), 'DEFAULT_TITLE must include DuoChess');
assert(typeof DEFAULT_DESCRIPTION === 'string' && DEFAULT_DESCRIPTION.length > 20, 'DEFAULT_DESCRIPTION must be valid');
assert(typeof DEFAULT_KEYWORDS === 'string' && DEFAULT_KEYWORDS.includes('шахматы'), 'DEFAULT_KEYWORDS must include шахматы');
assert(typeof usePageSeo === 'function', 'usePageSeo must be function');
assert(usePageSeo === useSeo, 'useSeo must alias usePageSeo');

console.log('=== 2. Проверка формирования канонических ссылок (canonical) ===');
const canonicalCases: [string | undefined, string][] = [
  ['', 'https://duochess.ru/'],
  [undefined, 'https://duochess.ru/'],
  ['/', 'https://duochess.ru/'],
  ['//', 'https://duochess.ru/'],
  ['/?action=quick', 'https://duochess.ru/'],
  ['/#section', 'https://duochess.ru/'],
  ['/history', 'https://duochess.ru/history'],
  ['/history/', 'https://duochess.ru/history'],
  ['/history?tab=all', 'https://duochess.ru/history'],
  ['/leaderboard', 'https://duochess.ru/leaderboard'],
  ['/leaderboard?page=2', 'https://duochess.ru/leaderboard'],
  ['/players/magnus', 'https://duochess.ru/players/magnus'],
  ['/players/magnus/', 'https://duochess.ru/players/magnus'],
  ['/game/42', 'https://duochess.ru/game/42'],
  ['/game/42?spectate=1#moves', 'https://duochess.ru/game/42'],
  ['https://duochess.ru/', 'https://duochess.ru/'],
  ['https://duochess.ru/rules/duo', 'https://duochess.ru/rules/duo'],
  ['https://duochess.ru/rules/bughouse/', 'https://duochess.ru/rules/bughouse'],
  ['https://duochess.ru/rules/multiplayer', 'https://duochess.ru/rules/multiplayer'],
  ['https://duochess.ru/rules/multiplayer/', 'https://duochess.ru/rules/multiplayer'],
  ['https://otherdomain.org/about', 'https://duochess.ru/about'],
  ['about', 'https://duochess.ru/about'],
];

for (const [input, expected] of canonicalCases) {
  const actual = createCanonicalUrl(input);
  assert(actual === expected, `createCanonicalUrl(${input}) expected "${expected}", got "${actual}"`);
}

console.log('=== 3. Проверка toAbsoluteUrl ===');
assert(toAbsoluteUrl() === DEFAULT_OG_IMAGE, 'fallback to default og-image');
assert(toAbsoluteUrl('/custom.png') === 'https://duochess.ru/custom.png', 'resolves relative to https://duochess.ru');

console.log('=== 4. Проверка реактивной работы composable usePageSeo ===');
const app = createApp({});
app.use(createPinia());
app.use(createRouter({ history: createMemoryHistory(), routes: [] }));

app.runWithContext(() => {
  // 4.1. Профиль игрока: динамический title и персональное description
  const username = ref('alisa');
  const profileData = ref<{ user?: { username: string; rating: number; wins: number; losses: number; draws: number } } | null>(null);

  const profileTitle = computed(() => `Профиль игрока ${username.value}: рейтинг и статистика | Каисса`);
  const profileDescription = computed(() => {
    if (profileData.value?.user) {
      const u = profileData.value.user;
      const total = u.wins + u.losses + (u.draws || 0);
      return `Профиль игрока ${u.username} в Каиссе: рейтинг ${u.rating} Elo, побед: ${u.wins}, поражений: ${u.losses}, сыграно партий: ${total}. Статистика и история матчей.`;
    }
    return `Профиль игрока ${username.value}: рейтинг, статистика партий и история матчей в Каиссе.`;
  });

  const piece = ref<number>();
  const profileLocale = ref<'ru' | 'en'>('ru');
  const profileSeo = usePageSeo({
    profilePiece: piece,
    canonicalLocale: profileLocale,
    title: profileTitle,
    description: profileDescription,
    canonical: computed(() => `/players/${username.value}`),
    keywords: computed(() => [`игрок ${username.value}`, 'рейтинг']),
  });

  assert(
    profileSeo.title.value === 'Профиль игрока alisa: рейтинг и статистика | Каисса',
    `Initial profile title incorrect: ${profileSeo.title.value}`,
  );
  assert(
    profileSeo.canonical.value === 'https://duochess.ru/players/alisa',
    `Initial profile canonical incorrect: ${profileSeo.canonical.value}`,
  );
  assert(
    profileSeo.description.value.includes('alisa'),
    `Initial profile description must mention alisa`,
  );

  assert.equal(profileSeo.ogUrl.value, profileSeo.canonical.value);
  piece.value = 9;
  assert.equal(profileSeo.ogUrl.value, 'https://duochess.ru/players/alisa?piece=9');
  assert.equal(profileSeo.canonical.value, 'https://duochess.ru/players/alisa');
  profileLocale.value = 'en';
  assert.equal(profileSeo.ogUrl.value, 'https://duochess.ru/players/alisa?piece=9&lang=en');
  assert.equal(profileSeo.canonical.value, 'https://duochess.ru/players/alisa?lang=en');
  piece.value = undefined;
  assert.equal(profileSeo.ogUrl.value, profileSeo.canonical.value);
  profileLocale.value = 'ru';

  // Эмулируем приход данных пользователя из API
  profileData.value = {
    user: { username: 'alisa', rating: 1450, wins: 20, losses: 5, draws: 2 },
  };

  assert(
    profileSeo.description.value.includes('1450 Elo') && profileSeo.description.value.includes('побед: 20'),
    `Updated profile description must include personal stats: ${profileSeo.description.value}`,
  );

  // Смена пользователя
  username.value = 'bob';
  profileData.value = null;

  assert(
    profileSeo.title.value === 'Профиль игрока bob: рейтинг и статистика | Каисса',
    `Profile title must react to username change: ${profileSeo.title.value}`,
  );
  assert(
    profileSeo.canonical.value === 'https://duochess.ru/players/bob',
    `Canonical must react to username change: ${profileSeo.canonical.value}`,
  );

  // 4.2. Страница партии: title и og-описание
  const gameId = ref(101);
  const gameState = ref<{
    mode: 'bughouse' | 'duo';
    participants: { username: string; team: number }[];
    status: 'active' | 'finished';
    result?: string;
    timeControl: { kind: string; baseMin: number; incSec: number };
  } | null>(null);

  const gameTitle = computed(() => {
    const id = gameId.value;
    if (!gameState.value) return `Партия #${id} | Каисса`;
    const mode = gameState.value.mode === 'bughouse' ? 'Багхаус' : '2х2';
    const t1 = gameState.value.participants.filter((p) => p.team === 1).map((p) => p.username).join(' / ');
    const t2 = gameState.value.participants.filter((p) => p.team === 2).map((p) => p.username).join(' / ');
    if (t1 && t2) return `Партия #${id} (${mode}): ${t1} vs ${t2} | Каисса`;
    return `Партия #${id} (${mode}) | Каисса`;
  });

  const gameOgDescription = computed(() => {
    const id = gameId.value;
    if (!gameState.value) return `Онлайн-просмотр партии #${id} на платформе Каисса.`;
    const mode = gameState.value.mode === 'bughouse' ? 'Багхаус (шведские шахматы)' : 'Командные шахматы 2х2';
    const t1 = gameState.value.participants.filter((p) => p.team === 1).map((p) => p.username).join(' / ');
    const t2 = gameState.value.participants.filter((p) => p.team === 2).map((p) => p.username).join(' / ');
    return `Партия #${id} [${mode}]: ${t1} против ${t2}. Смотрите онлайн на платформе Каисса!`;
  });

  const gameSeo = usePageSeo({
    title: gameTitle,
    description: gameOgDescription,
    canonical: computed(() => `/game/${gameId.value}`),
  });

  assert(gameSeo.title.value === 'Партия #101 | Каисса', `Initial game title: ${gameSeo.title.value}`);
  assert(gameSeo.canonical.value === 'https://duochess.ru/game/101', `Game canonical: ${gameSeo.canonical.value}`);

  gameState.value = {
    mode: 'bughouse',
    participants: [
      { username: 'Алиса', team: 1 },
      { username: 'Боб', team: 1 },
      { username: 'Чарли', team: 2 },
      { username: 'Дима', team: 2 },
    ],
    status: 'active',
    timeControl: { kind: 'clock', baseMin: 3, incSec: 2 },
  };

  assert(
    gameSeo.title.value === 'Партия #101 (Багхаус): Алиса / Боб vs Чарли / Дима | Каисса',
    `Dynamic game title incorrect: ${gameSeo.title.value}`,
  );
  assert.equal(gameSeo.ogTitle.value, DEFAULT_TITLE, 'Shared game title stays generic');
  assert.equal(gameSeo.ogDescription.value, DEFAULT_DESCRIPTION, 'Shared game description stays generic');
  assert.equal(gameSeo.ogUrl.value, 'https://duochess.ru/', 'Shared metadata must not include the game ID');
  assert.equal(gameSeo.ogImage.value, DEFAULT_OG_IMAGE);
  assert.equal(gameSeo.twitterImage.value, DEFAULT_OG_IMAGE);
});

console.log('OK: Все тесты seo.check успешно пройдены!');

