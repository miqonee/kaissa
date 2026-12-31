<script setup lang="ts">
import { computed } from 'vue';
import agentInvitation from '../content/about-agent-invitation.json';
import seoPages from '../content/seo-pages.json';
import site from '../content/site.json';
import AppIcon from '../components/AppIcon.vue';
import CtaBanner from '../components/CtaBanner.vue';
import { usePageSeo } from '../composables/useSeo';
import { useI18n } from '../stores/i18n';

const i18n = useI18n();
const invitation = computed(() => agentInvitation[i18n.locale]);

usePageSeo({ canonical: '/about' });
</script>

<template>
  <article class="content-page" itemscope itemtype="https://schema.org/AboutPage">
    <!-- Хлебные крошки -->
    <nav class="breadcrumbs" aria-label="Хлебные крошки">
      <router-link to="/">
        <AppIcon name="chevron-left" :size="12" />
        {{ i18n.locale === 'en' ? 'Home' : 'Главная' }}
      </router-link>
      <span class="sep">/</span>
      <span class="current" aria-current="page">{{ i18n.t.footer.about }}</span>
    </nav>

    <!-- Шапка страницы -->
    <header class="article-hero">
      <div class="article-meta-row">
        <span class="badge felt">{{ i18n.locale === 'en' ? 'Team Chess' : 'Командные шахматы' }}</span>
        <span class="badge brass">{{ i18n.locale === 'en' ? '2v2 & Bughouse' : '2×2 и Багхаус' }}</span>
      </div>
      <h1 itemprop="headline">{{ seoPages['/about'][i18n.locale].heading }}</h1>
      <p class="article-lead" itemprop="description">
        {{ seoPages['/about'][i18n.locale].intro }}
      </p>
      <a
        class="repository-link"
        :href="site.repository"
        :aria-label="site.repositoryAccessibleLabel[i18n.locale]"
        target="_blank"
        rel="noopener noreferrer"
      >
        <AppIcon name="github" />{{ i18n.t.footer.githubLink }}
      </a>
    </header>

    <div class="article-content">
      <!-- Английская версия статьи -->
      <template v-if="i18n.locale === 'en'">
        <section class="article-section">
          <h2>
            <AppIcon name="bolt" :size="20" />
            Game Formats
          </h2>

          <h3>1. 2v2 Single Board (Duo)</h3>
          <p>
            Four players divide into two teams of two, playing on a single standard chessboard.
            Moves rotate cyclically: White 1, Black 1, White 2, Black 2.
            No verbal hints allowed — cooperation is built purely by reading the board and understanding your teammate's strategy.
          </p>
          <p>
            <router-link to="/rules/duo" class="button ghost small">
              {{ i18n.t.footer.rulesDuo }}
              <AppIcon name="arrow-right" :size="12" />
            </router-link>
          </p>

          <h3>Duo Clash</h3>
          <p>Two teams play simultaneous duels. If the teams split the wins, the winners play a final with Assist from their partners. Two draws or a drawn final lead to a team decider at 5+0.</p>
          <p><router-link :to="i18n.localizedPage('/rules/duo-clash')">Duo Clash rules and bracket</router-link></p>

          <h3>2. Bughouse Chess</h3>
          <p>
            Two boards played simultaneously in pairs. When you capture an opponent's piece, it is immediately transferred into your teammate's pocket (reserve), and they can drop it onto any open square on their board!
          </p>
          <p>
            <router-link to="/rules/bughouse" class="button ghost small">
              {{ i18n.t.footer.rulesBughouse }}
              <AppIcon name="arrow-right" :size="12" />
            </router-link>
          </p>
          <h3>3. Crazyhouse 1v1 & 2v2</h3><p>Captures change colour and enter your own reserve on the same board. Play standard 1v1 or DuoChess's team format: partners alternate moves and share a reserve.</p><p><router-link to="/rules/crazyhouse" class="button ghost small">Crazyhouse rules</router-link></p>
          <h3>Double Chess</h3><p>Four armies share a long 16×8 board in two teams. Partners cannot capture each other and share the result. A teammate can rescue a checked king before its next turn.</p><p><router-link to="/rules/double">Double Chess rules</router-link></p>
          <h3>4. 3-Player & 4-Player Chess (Free-For-All)</h3><p>Every player controls their own colour on a 14×14 cross board (4 players) or a 96-cell hexagonal board (3 players), earning points for captures and checkmates.</p><p><router-link to="/rules/multiplayer" class="button ghost small">{{ i18n.t.footer.rulesMultiplayer }}</router-link></p>
        </section>

        <section class="article-section">
          <h2>
            <AppIcon name="crown" :size="20" />
            Platform Capabilities
          </h2>

          <h3>Realtime Multiplayer</h3>
          <p>
            Ultra-fast WebSocket synchronization, precise clocks, auto-reconnect on brief disconnections, and move-by-move match replays.
          </p>

          <h3>Stockfish AI Bots</h3>
          <p>
            When waiting for players in 2v2, empty seats can be filled by 12 distinct AI bot personalities inspired by legendary chess champions, from tactical romantic Mikhail Tal to endgame master Magnus Carlsen.
          </p>

          <h3>Elo Rating & Match History</h3>
          <p>
            Seven modes have their own Elo ratings. Duo Clash is unrated. Its full match history and replays are available in the archive.
          </p>
        </section>

        <section class="article-section">
          <h2>
            <AppIcon name="book-open" :size="20" />
            Fair Play
          </h2>
          <p>We believe in respectful and sportsmanlike conduct:</p>
          <ul>
            <li><strong>No Engines:</strong> External assistance or cheating programs are strictly prohibited.</li>
            <li><strong>Team Spirit:</strong> Support your teammates — you share the outcome together.</li>
            <li><strong>Play to the Finish:</strong> Please do not abandon matches early to maintain high quality games.</li>
          </ul>
        </section>
      </template>

      <!-- Русская версия статьи -->
      <template v-else>
        <!-- Секция: Основные форматы -->
        <section class="article-section">
          <h2>
            <AppIcon name="bolt" :size="20" />
            Форматы игры
          </h2>

          <h3>1. 2 на 2 на одной доске (Duo)</h3>
          <p>
            Четыре игрока делятся на две команды по два человека и играют на одной обычной шахматной доске.
            Ходы делаются поочерёдно: Белый 1, Чёрный 1, Белый 2, Чёрный 2.
            Подсказывать нельзя — нужно понимать позицию и идеи напарника прямо по ходу партии.
          </p>
          <p>
            <router-link to="/rules/duo" class="button ghost small">
              Правила 2 на 2
              <AppIcon name="arrow-right" :size="12" />
            </router-link>
          </p>

          <h3>Duo Clash</h3>
          <p>Две команды играют две дуэли одновременно. Если победы разделились, победители встречаются в финале, а напарники помогают им стрелками. После двух ничьих или ничьей в финале все четверо играют 2×2 с контролем 5+0.</p>
          <p><router-link :to="i18n.localizedPage('/rules/duo-clash')">Правила и сетка Duo Clash</router-link></p>

          <h3>2. Шведские шахматы (Багхаус)</h3>
          <p>
            Игра на двух досках пара на пару. Фигура, срубленная вами, переходит в резерв (карман) напарника,
            и он может выставить её на свою доску вместо хода.
          </p>
          <p>
            <router-link to="/rules/bughouse" class="button ghost small">
              Правила багхауса
              <AppIcon name="arrow-right" :size="12" />
            </router-link>
          </p>
          <h3>3. Crazyhouse 1×1 и 2×2</h3><p>Взятые фигуры меняют цвет и попадают в свой резерв на той же доске. В 1×1 играет один против одного; в командном формате клуба 2×2 партнёры чередуют ходы и делят резерв.</p><p><router-link to="/rules/crazyhouse" class="button ghost small">Правила Crazyhouse</router-link></p>
          <h3>Двойные шахматы</h3><p>Четыре армии играют на общей длинной доске 16×8 в двух командах. Союзники не берут фигуры друг друга и побеждают вместе. До следующего хода игрока под шахом напарник может ему помочь.</p><p><router-link to="/rules/double">Правила Двойных шахмат</router-link></p>
          <h3>4. Шахматы на 3 и 4 игроков (Free-For-All)</h3><p>Каждый игрок управляет армией своего цвета на крестообразной доске 14×14 (4 игрока) или шестиугольной доске из 96 клеток (3 игрока), набирая очки за взятия и маты.</p><p><router-link to="/rules/multiplayer" class="button ghost small">{{ i18n.t.footer.rulesMultiplayer }}</router-link></p>
        </section>

        <!-- Секция: Возможности -->
        <section class="article-section">
          <h2>
            <AppIcon name="crown" :size="20" />
            Возможности платформы
          </h2>

          <h3>Игра в реальном времени</h3>
          <p>
            Быстрый отклик по WebSocket, синхронизация часов, авто-реконнект при кратковременном обрыве связи и реплеи всех сыгранных партий.
          </p>

          <h3>ИИ-боты разного уровня</h3>
          <p>
            Если не хватает игроков для полной партии 2х2, свободные места можно занять ботами разного уровня мастерства и стилей игры.
          </p>

          <h3>Рейтинг Elo и статистика</h3>
          <p>
            У семи режимов отдельные рейтинги Elo. Duo Clash играют без рейтинга. В архиве можно посмотреть все партии матча.
          </p>
        </section>

        <!-- Секция: Честная игра -->
        <section class="article-section">
          <h2>
            <AppIcon name="book-open" :size="20" />
            Честная игра (Fair Play)
          </h2>
          <p>
            Мы ценим уважительное отношение между игроками:
          </p>
          <ul>
            <li><strong>Без движков:</strong> Использование сторонних программ для подсказок строго запрещено.</li>
            <li><strong>Командный настрой:</strong> Поддерживайте напарников — вы играете за один результат.</li>
            <li><strong>Игра до конца:</strong> Не выходите из партии намеренно, чтобы не подводить товарища по команде.</li>
          </ul>
        </section>
      </template>

      <!-- Интерактивный CTA-блок -->
      <CtaBanner
        :title="i18n.locale === 'en' ? 'Ready to Play?' : 'Сыграть партию'"
        :subtitle="i18n.locale === 'en' ? 'Join a lobby or create your own table to play with friends or AI bots.' : 'Заходите в лобби или создайте свой стол для игры с друзьями или ботами.'"
        current-mode="about"
      />

      <!-- Перелинковка на правила и разделы -->
      <section class="related-section">
        <h3>{{ i18n.locale === 'en' ? 'Explore Site' : 'Разделы сайта' }}</h3>
        <div class="related-cards">
          <router-link to="/rules/duo" class="related-card">
            <span class="related-card-badge">{{ i18n.locale === 'en' ? 'Rules' : 'Правила' }}</span>
            <h4>{{ i18n.t.footer.rulesDuo }}</h4>
            <p>{{ i18n.locale === 'en' ? 'Move rotation, team clocks, and pair tactics.' : 'Чередование ходов, командные часы и правила игры в паре.' }}</p>
            <span class="related-card-arrow">
              {{ i18n.locale === 'en' ? 'Read Rules' : 'Читать правила' }}
              <AppIcon name="arrow-right" :size="13" />
            </span>
          </router-link>

          <router-link to="/rules/bughouse" class="related-card">
            <span class="related-card-badge">{{ i18n.locale === 'en' ? 'Rules' : 'Правила' }}</span>
            <h4>{{ i18n.t.footer.rulesBughouse }}</h4>
            <p>{{ i18n.locale === 'en' ? 'Two boards, pocket reserves, drops, and team tactics.' : 'Две доски, карман фигур, дропы и тактика взаимодействия.' }}</p>
            <span class="related-card-arrow">
              {{ i18n.locale === 'en' ? 'Read Rules' : 'Читать правила' }}
              <AppIcon name="arrow-right" :size="13" />
            </span>
          </router-link>

          <router-link to="/leaderboard" class="related-card">
            <span class="related-card-badge">{{ i18n.locale === 'en' ? 'Leaderboard' : 'Рейтинг' }}</span>
            <h4>{{ i18n.t.nav.leaderboard }}</h4>
            <p>{{ i18n.locale === 'en' ? 'Player rankings, win rates, and statistics.' : 'Таблица лидеров и статистика побед.' }}</p>
            <span class="related-card-arrow">
              {{ i18n.locale === 'en' ? 'View Leaderboard' : 'Смотреть' }}
              <AppIcon name="arrow-right" :size="13" />
            </span>
          </router-link>
        </div>
      </section>

      <section id="agent-invitation" class="article-section">
        <h2>{{ invitation.heading }}</h2>
        <p>{{ invitation.beforeName }} <code>{{ invitation.nameFormat }}</code>. {{ invitation.afterName }}</p>
      </section>
    </div>
  </article>
</template>
