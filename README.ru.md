# DuoChess

[English](README.md) · **Русский**

[Играть в шахматы без регистрации](https://duochess.ru/) · [Правила игры](https://duochess.ru/rules/duo) · [Сообщить об ошибке](https://github.com/miqonee/kaissa/issues)

В багхаусе можно взять коня на своей доске, а напарник тут же поставит его на другую. Это один из восьми форматов DuoChess, браузерного шахматного клуба без рекламы. Садитесь за стол гостем, приглашайте друзей по коду или отдайте свободные места ботам. [Исходный код доступен на GitHub](https://github.com/miqonee/kaissa).

![Партия в багхаусе: обе доски, все четыре игрока и фигуры в резерве](docs/screenshots/bughouse-ru.webp)

## За какой стол сесть

| Формат | Как играть |
| --- | --- |
| [Багхаус](https://duochess.ru/rules/bughouse) | Четверо играют на двух досках одновременно. Вы и напарник играете разными цветами; взятые фигуры переходят ему в резерв. |
| [2×2 на одной доске](https://duochess.ru/rules/duo) | У команды один цвет на обычной доске. Вы с напарником ходите за него по очереди. |
| [Duo Clash](https://duochess.ru/rules/duo-clash) | Две дуэли 1×1 одновременно. Если победы разделились, победители встречаются в финале. После двух ничьих или ничьей в финале играют классический 2×2 с контролем 5+0. Ничья в этой партии завершает матч вничью. Матчи идут без рейтинга. |
| [Двойные шахматы](https://duochess.ru/rules/double) | Четыре армии на общем поле 16×8. У каждого игрока свои фигуры, а союзник может прийти на помощь вашему королю. |
| [Crazyhouse](https://duochess.ru/rules/crazyhouse) | В 1×1 взятые фигуры переходят в ваш резерв. В командном 2×2 резерв общий, а партнёры ходят по очереди. |
| [Шахматы на троих](https://duochess.ru/play/three-player) и [на четверых](https://duochess.ru/play/four-player) | Каждый сам за себя. На троих играют на шестиугольной доске из 96 клеток, на четверых берут доску в форме креста. |

Хотите другой дебют? В 2×2 на одной доске и в игре «каждый за себя» есть [случайная расстановка](https://duochess.ru/play/shuffled-chess). Пешки остаются на месте, остальные фигуры перемешиваются. В этом варианте нет рокировки, ботов и начисления рейтинга. Это не Chess960.

![Четыре армии разного цвета на общей доске 16×8 в двойных шахматах](docs/screenshots/double-ru.webp)

## Игра без регистрации

- Выберите режим и нажмите **«Играть»**, создайте стол или введите код друга. Почта и пароль для партии не нужны. В быстрой игре багхаус и Crazyhouse по умолчанию без часов; за своим столом можно задать контроль времени.
- **«Сохранить аккаунт»** оставит за вами тот же ID игрока и сыгранные партии. Гостевая сессия действует 30 дней с момента выдачи. Сохраните аккаунт до очистки cookies или перехода в другой браузер: вход в другой существующий аккаунт не объединяет истории.
- После регистрации доступны архив, повторы и выгрузка PGN для поддерживаемых режимов. В Duo Clash можно отдельно посмотреть ходы каждой доски. В повторе багхауса можно проследить ходы и передачу фигур на обеих досках по порядку.
- У каждого рейтингового режима свой публичный рейтинг со стартом в 1200. Duo Clash сохраняет результат без изменения Elo. Гостевые партии обычно считаются тренировочными. Исключение: обычная игра на четверых между четырьмя гостями может начислить отдельный гостевой рейтинг, если все успели сходить и зафиксированы итоговые места. При сохранении аккаунта этот рейтинг остаётся у игрока, но не попадает в публичную таблицу.

## Запуск через Docker

Для запуска с нуля нужен Docker Engine с плагином Compose или Docker Desktop:

```sh
git clone https://github.com/miqonee/kaissa.git
cd kaissa
cp .env.example .env
cp docker-compose.override.yml.example docker-compose.override.yml
```

Задайте в `.env` свой `POSTGRES_PASSWORD` и случайный `JWT_SECRET` длиной не менее 32 символов. Удобно дважды выполнить `openssl rand -hex 32`: получите два независимых значения без спецсимволов URL. Затем:

```sh
docker compose up -d --build
docker compose ps
```

Откройте [http://localhost:8289](http://localhost:8289), если оставили `KAISSA_PORT` из примера. Порт публикует файл override: базовый [Compose-файл](docker-compose.yml) рассчитан на обратный прокси и сам порт не открывает. Для доступа только с этого компьютера привяжите порт в override к `127.0.0.1`. Контейнер сервера применяет миграции Prisma при запуске. В PowerShell вместо `cp` можно использовать `Copy-Item`.

## Локальная разработка

Нужны Node.js 22, npm и отдельная база PostgreSQL 16. Например, так можно поднять базу для разработки:

```sh
docker run --name kaissa-dev-db -d -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=kaissa -e POSTGRES_PASSWORD=kaissa-local \
  -e POSTGRES_DB=kaissa postgres:16-alpine
npm ci
npm run build -w shared
npm run generate -w server
```

Создайте `server/.env` с локальными настройками. Сгенерируйте секрет, например командой `openssl rand -hex 32`, и подставьте результат в строку `JWT_SECRET`.

```dotenv
DATABASE_URL=postgresql://kaissa:kaissa-local@localhost:5432/kaissa?schema=public
JWT_SECRET=
PORT=4000
CORS_ORIGIN=http://localhost:5173
```

```sh
npm run migrate:deploy -w server
npm run dev:server
# Во втором терминале из корня репозитория:
npm run dev:client
```

Откройте [http://localhost:5173](http://localhost:5173). Vite проксирует `/api` и Socket.IO на сервер. Если нужен HTML страниц профилей, соберите клиент командой `npm run build -w client`.

### Проверки

```sh
npm test
npm run typecheck
npm run check:replay -w client
npm run check:seo -w client
npm run build
npm run check:prerender -w client
```

Для проверок через HTTP и Socket.IO нужна **одноразовая локальная БД** с `test` в названии. Примените миграции и запустите отдельный сервер с `NODE_ENV=test` и `PORT=4417`. Передайте скриптам те же `DATABASE_URL` и `JWT_SECRET`, что и серверу. Скрипты создают аккаунты и партии: не направляйте их на публичную установку.

```sh
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node --import tsx scripts/smoke-accounts-ratings.mjs
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node scripts/smoke-live-ux.mjs
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node scripts/smoke-game-regressions.mjs
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node scripts/smoke-double.mjs
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node scripts/smoke-duo-clash.mjs
```

[Браузерные проверки предпросмотра](scripts/check-mode-previews.mjs) охватывают оба языка и мобильные экраны. Для готовых HTML-страниц за локальным Nginx с работающим бэкендом есть [проверка SEO по HTTP](scripts/check-seo-http.mjs).

### Структура проекта и обновления

- [client/](client/): Vue 3, Pinia, Chessground и Vite. [server/](server/): Express, Socket.IO, часы, боты и Prisma. [shared/](shared/): режимы, логика досок и типы.
- Разворачивайте клиент и сервер из одной ревизии. Перед обновлением сделайте резервную копию PostgreSQL и примените [миграции](server/prisma/migrations/) без сброса БД. При перезапуске сервера незавершённые партии прерываются; архив сохраняется.
- Права администратора задаются через `ADMIN_USER_IDS`: нужны числовые ID уже существующих постоянных аккаунтов, а не ники. `DEMO_ENABLED=false` выключает показательные партии ботов. [Серверный учёт географии](docs/geography.md) включается отдельно. На публичном сайте также используется Яндекс Метрика.
- Обновляете установку, где ещё не было рейтингов по режимам? Сохраните прежние миграции и данные аудита. Перед изменением исторических результатов сверьтесь с [заметками о восстановлении рейтинга](docs/QA-2026-10-27.md).

В сообщении об ошибке укажите номер партии, если он есть, режим, устройство и шаги для воспроизведения. Для изменений правил нужен регрессионный тест; изменения интерфейса проверяйте на обоих языках.

**Используемые проекты:** [Chessground](https://github.com/lichess-org/chessground) для доски, [chess.js](https://github.com/jhlywa/chess.js) для обычных шахмат, [Stockfish.js](https://github.com/nmrugg/stockfish.js) и [Fairy-Stockfish WASM](https://github.com/fairy-stockfish/fairy-stockfish.wasm) для игры с компьютером. Доступны и [исходники движка Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish). У Chessground лицензия GPL-3.0-or-later, у пакетов движков GPL-3.0, у chess.js BSD-2-Clause. Это лицензии зависимостей.
