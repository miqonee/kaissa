# DuoChess

**English** · [Русский](README.ru.md)

[Play chess without signing up](https://duochess.ru/?lang=en) · [Game rules](https://duochess.ru/rules/duo?lang=en) · [Report a bug](https://github.com/miqonee/kaissa/issues)

In Bughouse, the knight you capture on one board becomes a piece your partner can drop on the other. That’s one of eight ways to play on DuoChess, an ad-free browser chess club. Join a table as a guest, invite a friend by code, or fill empty seats with bots. The [source code is public on GitHub](https://github.com/miqonee/kaissa).

![A live Bughouse match showing both boards, the four players and their pockets](docs/screenshots/bughouse-en.webp)

## Pick a table

| Variant | How it plays |
| --- | --- |
| [Bughouse](https://duochess.ru/rules/bughouse?lang=en) | Four players, two boards and a single team result. Captures supply your partner, who plays the opposite colour. |
| [Alternating 2v2](https://duochess.ru/rules/duo?lang=en) | One standard board. You share a colour with your partner and take turns making that side’s moves. |
| [Duo Clash](https://duochess.ru/rules/duo-clash?lang=en) | Two simultaneous singles games. If the teams split the wins, the winners play a final. After two draws or a drawn final, all four play classic 2×2 at 5+0. A draw in that game means the match is drawn. Matches are unrated. |
| [Double chess](https://duochess.ru/rules/double?lang=en) | Four armies on one 16×8 board. You each command your own pieces; an ally can help defend your king. |
| [Crazyhouse](https://duochess.ru/rules/crazyhouse?lang=en) | Play 1v1 with your own pocket, or 2v2 with alternating partners and one pocket per team. |
| [Three-player](https://duochess.ru/play/three-player?lang=en) and [four-player](https://duochess.ru/play/four-player?lang=en) | Every player for themselves: a 96-cell hexagonal board for three, or a cross-shaped board for four. |

Want a different opening? The [shuffled setup](https://duochess.ru/play/shuffled-chess?lang=en) is available at alternating 2v2 and free-for-all tables. It keeps pawns in place, shuffles the back rank, and disables castling, bots and ratings. It isn’t Chess960.

![A double chess match on a single 16-by-8 board, with four colour-coded armies](docs/screenshots/double-en.webp)

## Playing as a guest

- Choose a mode and press **Play**, create a table, or join a friend by code. You don’t need an email or password to play. Quick Bughouse and Crazyhouse start without clocks; you can choose a time control when you create a table.
- **Save account** keeps your player ID and games. The guest session lasts 30 days from issue. Save it before clearing cookies or switching browsers: signing in to a different existing account does not merge histories.
- Registration unlocks the game archive, replays and PGN export for supported variants. In Duo Clash you can replay each board separately. The Bughouse replay follows both boards and their pockets in move order.
- Each rated mode has its own public rating, starting at 1200. Duo Clash records results without changing Elo. A resignation ending the match before 10 plies (individual moves across all boards) keeps the result but does not change public Elo. Guests normally play practice games. A standard four-player free-for-all with four guests can award a separate guest rating if everyone moves and the finishing places are recorded. Saving the account keeps that rating; it does not enter the public ladder.

## Run with Docker

From a fresh clone, with Docker Engine and the Compose plugin (or Docker Desktop):

```sh
git clone https://github.com/miqonee/kaissa.git
cd kaissa
cp .env.example .env
cp docker-compose.override.yml.example docker-compose.override.yml
```

Set your own `POSTGRES_PASSWORD` and a random `JWT_SECRET` of at least 32 characters in `.env`. Two separate runs of `openssl rand -hex 32` give you URL-safe values for both. Then:

```sh
docker compose up -d --build
docker compose ps
```

Open [http://localhost:8289](http://localhost:8289) with the sample `KAISSA_PORT`. The override publishes the client port; the base [Compose file](docker-compose.yml) is meant for a reverse proxy and does not publish it. For a local-only installation, bind the override port to `127.0.0.1`. The server container applies Prisma migrations at startup. On PowerShell, `Copy-Item` works in place of `cp`.

## Local development

Use Node.js 22, npm and a dedicated PostgreSQL 16 database. A local database for development can be started with:

```sh
docker run --name kaissa-dev-db -d -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=kaissa -e POSTGRES_PASSWORD=kaissa-local \
  -e POSTGRES_DB=kaissa postgres:16-alpine
npm ci
npm run build -w shared
npm run generate -w server
```

Create `server/.env` with the following local settings. Generate the secret separately, for example with `openssl rand -hex 32`, and put the result on the `JWT_SECRET` line.

```dotenv
DATABASE_URL=postgresql://kaissa:kaissa-local@localhost:5432/kaissa?schema=public
JWT_SECRET=
PORT=4000
CORS_ORIGIN=http://localhost:5173
```

```sh
npm run migrate:deploy -w server
npm run dev:server
# In a second terminal, from the repository root:
npm run dev:client
```

Open [http://localhost:5173](http://localhost:5173). Vite forwards `/api` and Socket.IO to the server. For local profile-page HTML, also build the client with `npm run build -w client`.

### DuoChess passwords and account emails

In **Profile → Email and security → Change password**, enter your current password and the new one twice. This works without email. Your browser stays signed in, all other sessions end, and outstanding codes expire. A verified address receives a change notification.

Registration and guest upgrades require a username and password. Players may verify an email at signup or later in **Profile → Email and security**. Only verified addresses work for sign-in and password recovery. A change requires the current password and verification of the new address. The previous address remains active until confirmation. Resetting the password revokes all existing sessions.

Connect the application server to the private Maddy network. The defaults in [.env.example](.env.example) use `duochess-smtp:2525` with mandatory STARTTLS. Configure `MADDY_SMTP_PASSWORD` and `MADDY_TLS_CERT_B64` (Base64 of the public TLS certificate) on the server. Match `MADDY_SMTP_USER` to the submission account and `MADDY_TLS_SERVERNAME` to the certificate name. Update the trusted certificate when rotating a self-signed certificate. Username registration and sign-in still work without mail configuration.

Migration `20261230120000_account_email` isolates verified addresses from public player data. Six-digit codes expire in 10 minutes, allow five attempts and are replaced on resend. Each purpose allows one send per address per minute and five per address and account per hour. Only the code HMAC is stored. Recovery requests return the same response for known and unknown addresses. Run `DUOCHESS_EMAIL_INTEGRATION=1 npm run test -w server -- account-access.test.ts` against a migrated local test database to test with mail captured in memory.

Recreate the `server` container after changing its environment. Run `node dist/mail/check.js` inside it to verify the certificate, STARTTLS and SMTP authentication without sending a message.

After `npm ci`, run `npm run preview:emails` and open `dist/mail/index.html`. Switch language, screen width and theme, hide the image or inspect the plain text. The preview uses sample codes, runs without a database and sends no mail.

[renderAccountEmail](server/src/mail/accountEmail.ts) renders English and Russian email. The [delivery module](server/src/mail/delivery.ts) submits both HTML and plain text with inline artwork to Maddy.

### Checks

```sh
npm test
npm run typecheck
npm run check:replay -w client
npm run check:seo -w client
npm run build
npm run check:prerender -w client
```

When adding or removing public pages, update the [sitemap routes](server/src/seo/sitemap.ts) and run `npm run sitemap:generate` before building. The static map lists Russian and English pages. The live server adds active player profiles and the last rating update. Tests compare the checked-in map with the generator and verify the URLs against the built HTML pages.

For HTTP and Socket.IO smoke tests use a **disposable local database** with `test` in its name, deploy the migrations, and run a separate server with `NODE_ENV=test` and `PORT=4417`. Give the test process the same `DATABASE_URL` and `JWT_SECRET`. These tests create accounts and games; never point them at a public installation.

```sh
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node --import tsx scripts/smoke-accounts-ratings.mjs
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node scripts/smoke-live-ux.mjs
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node scripts/smoke-game-regressions.mjs
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node scripts/smoke-double.mjs
KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node scripts/smoke-duo-clash.mjs
```

The [browser preview checks](scripts/check-mode-previews.mjs) cover both languages and mobile layouts. Use the [HTTP SEO checks](scripts/check-seo-http.mjs) for the prerendered pages behind a local Nginx and backend.

### Repository and upgrades

- [client/](client/): Vue 3, Pinia, Chessground and Vite. [server/](server/): Express, Socket.IO, clocks, bots and Prisma. [shared/](shared/): game modes, board logic and types.
- Deploy client and server from the same revision. Before an upgrade, back up PostgreSQL and apply the [migrations](server/prisma/migrations/) without resetting the database. A server restart ends unfinished games; the archive persists.
- Use `ADMIN_USER_IDS` (numeric IDs of existing permanent accounts), not usernames, to grant admin access. `DEMO_ENABLED=false` disables bot exhibitions. See [geography configuration](docs/geography.md) for opt-in server-side counts. The public site also uses Yandex Metrica.
- Upgrading a pre-mode-rating installation? Keep the original migration and audit data. See the [rating recovery and migration notes](docs/QA-2026-10-27.md) before touching historical results.

For a bug report, include the game ID if available, mode, device and steps to reproduce. Rule changes should include a regression case; check UI changes in both languages.

**Credits:** [Chessground](https://github.com/lichess-org/chessground) for the board, [chess.js](https://github.com/jhlywa/chess.js) for standard chess, [Stockfish.js](https://github.com/nmrugg/stockfish.js) and [Fairy-Stockfish WASM](https://github.com/fairy-stockfish/fairy-stockfish.wasm) for computer players. The [Fairy-Stockfish engine source](https://github.com/fairy-stockfish/Fairy-Stockfish) is also available. Chessground is GPL-3.0-or-later, the engine packages are GPL-3.0 and chess.js is BSD-2-Clause. These are the dependencies’ licences.
