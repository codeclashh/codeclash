# Trivia Showdown

[![CI](https://github.com/codeclashh/codeclash/actions/workflows/ci.yml/badge.svg)](https://github.com/codeclashh/codeclash/actions/workflows/ci.yml)

A party trivia game: join with a six-digit code, host a match in one of 29 games, set homework, or play solo. React + TypeScript + Vite, Node + Express + TypeScript, Redis.

## Run

```bash
cp .env.example .env        # fill in GOOGLE_CLIENT_ID/SECRET, JWT_SECRET, ADMIN_EMAILS, REDIS_URL
docker compose up -d redis  # Redis on :6379
(cd backend  && npm ci && npm run dev)   # http://localhost:4000
(cd frontend && npm ci && npm run dev)   # http://localhost:5173
```

The API reads `backend/.env` first, then the `.env` in the repository root. It will not start without `JWT_SECRET`.

Full stack in Docker: `docker compose --profile full up --build`. `GET /health` reports whether the API is up.

Tests: `cd backend && npm test` (needs Redis running). Repo checks: `./scripts/check-repo.sh`.

## Architecture
1. The React SPA (:5173) logs in through Google OAuth2 handled by the Express API (:4000).
2. The API issues a 15-minute JWT access token (`sub`, `name`, `role`) plus a rotating refresh cookie.
3. Roles are `user` and `admin` (admins listed in `ADMIN_EMAILS`); `requireRole` guards routes.
4. `GET /api/questions/next` is cached in Redis (60 s TTL), reporting `X-Cache: HIT|MISS` and `/api/cache-stats`.
5. GitHub Actions builds, tests and scans every push; Dependabot keeps dependencies fresh.

## Security measures
- **XSS:** React escapes output, no `dangerouslySetInnerHTML`, security headers (helmet/CSP), refresh token in HttpOnly cookie.
- **CSRF:** `GET /api/csrf` token required on state-changing API requests, and requests from other origins are refused.
- **CORS:** strict allow-list, only `FRONTEND_ORIGIN`, credentials enabled.
- **Dependency scan:** `npm audit --audit-level=high` in CI + weekly Dependabot.
- **Secret scan:** gitleaks in CI, `.env` git-ignored, `.env.example` has names only.
- **Refresh rotation:** every `/auth/refresh` issues a new refresh token and invalidates the old one. Tabs in one browser take turns, so opening several does not sign you out.
- **Deployment:** in production the session and CSRF cookies are `SameSite=None; Secure`, so the frontend and the API can live on different sites, such as Vercel and Render. Browsers that block third-party cookies, such as Safari, still need both on one site (for example `play.example.com` and `api.example.com`).

## Repo checks (secrets)
```bash
./scripts/check-repo.sh                      # git grep + .env untracked + gitleaks
git ls-files .env                            # must print nothing
gitleaks detect --source . --no-banner       # or: docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest detect --source /repo
```

## 2-minute demo script
1. (0:00) Open http://localhost:5173, click **Sign in with Google** as a normal user, then **Start playing**.
2. (0:20) Start a question; answer before the countdown ends and show the points awarded and leaderboard.
3. (0:50) Open DevTools > Network on `/api/questions/next`: first call `X-Cache: MISS`, reload, `X-Cache: HIT`; show `/api/cache-stats`.
4. (1:10) Visit `/admin` as the user: blocked (403 / redirect).
5. (1:25) Log out, log in as an admin (listed in `ADMIN_EMAILS`), add a question via the admin page, then delete it.
6. (1:45) Open the GitHub **Actions** tab: show the green CI run (build-test + security).

### Decks

Use Node.js 24 for the backend. Sign in and open **My decks** to create, edit, save, and preview an ordered deck. Each account has its own library. SQLite stores decks in `storage/quizzes.sqlite` relative to the backend working directory. Set `QUIZ_DB_PATH` to override it. Docker Compose mounts a named volume for this data. Development mock mode stores decks in the current browser per mock account. The API and database still call a deck a `quiz`.

### AI generation and publishing

Set `QUIZ_AI_API_KEY` in the backend environment (or `backend/.env` for local development), then restart the API. The default provider is OpenAI with `gpt-4o-mini`. Override `QUIZ_AI_MODEL` and `QUIZ_AI_ENDPOINT` for a compatible chat-completions endpoint supporting JSON mode. Run the frontend with mock mode off for generation.

Open **My decks → Generate with AI**. Paste source material, choose a difficulty and request 1–10 questions. Generation appends editable questions. Each includes a suggested key, explanation and a supporting quote checked against the input. Regeneration replaces one question using the current material, or its saved excerpt after reopening. The full source material is sent to the provider and stays out of the database. **Publish deck** saves the reviewed version in your private library. **Save draft** returns it to draft status.

### Matches

With the backend connected, open **My decks** (or **Discover**) and choose **Host match** on a published deck. Pick a game and the number of questions, set the match time for a timed game, then open the lobby. Players enter the six-digit code on the home page, or scan the QR code, and pick a nickname without creating an account. Joining closes when the host selects **Start match**. The lobby and scoreboard update by polling. Refreshing the same tab resumes the player's session. Matches keep a snapshot of the deck and store answers and scores in the SQLite database.

**Limits:** a lobby holds 300 players (tested in code, not yet with 300 real devices), and the host can remove anyone before the match starts. Failed join attempts are limited to 20 a minute per address. Behind a hosting proxy, such as on Render, set `TRUST_PROXY=1`, or every visitor shares one limit.

**Classic:** everyone answers the same question. It closes after 15 seconds, or sooner once every player has answered. Only then does the server send the correct answer, the number of picks for each choice and the round's points. The host advances to the next question after that. A correct answer earns 100 points plus up to 50 for speed.

After each question players see their rank, how far behind the next player they are, and any streak of correct answers.

**Rematch:** both modes end on a podium. The host can select **Rematch** to open a new lobby with the same deck and settings. Players join it with one button and keep their nickname.

**Nicknames:** a repeated nickname gets a number, so the second Sam becomes “Sam 2”.

**Leaderboard:** points from a finished Classic match are added to the global leaderboard for players who were signed in when they joined. Guests are not counted, because anyone can type any nickname, and neither is the host. An account counts once per match. Scores belong to accounts, so players who share a name get separate rows, and your own row is shown even below the top ten.

**Orbit Relay:** players advance independently. A correct answer lets them bank two stars or risk the move for a four-star bonus on their next correct response (the bonus expires if that response is wrong).

### Timed games

Classic and Orbit Relay go through the deck once. The other 27 games run on a match clock of 1 to 60 minutes. Each player moves at their own pace; when the questions run out they come back with the order and the choices reshuffled. Each question allows 15 seconds, followed by a 2-second look at the right answer. A correct answer scores points or earns a move in the game. Freezes, steals and shields can be switched off for Time Attack and Road Rally. **Play it myself** starts any timed game alone.

| Group | Games |
| --- | --- |
| Head to head | Time Attack, Road Rally, Duel Arena (optional teams), Vault Raiders, Signal Heist, Trinket Raid, Glow Tag, Dig Camp |
| Build and grow | Gadget Works, Honey Hive, Night Diner, Council Chamber, Smoothie Cabana (teams) |
| Puzzle and aim | Pebble Mine, Capsule Pop, Brick Burst, Harbor Pool, Deep Cast, Night Watch, Tower Line, Tower Maze, Comet Run |
| Practice | Study (no 15-second limit) |
| Seasonal | Candy Dash, Toy Workshop, Egg Hunt, Tag or Treat (available all year) |

Game rules live in `backend/src/game/modes`, one object per game. The engine in `backend/src/game/engine.ts` handles the clock, question order and scoring.

Only first-time correct answers reach the global leaderboard, because repeated questions are easier.

### Public decks

A published deck can be set to **Public**. Signed-in users find it under **Discover**, where they can preview, favorite, copy, host or report it. The author's first name is shown. A preview shows the correct answers. Admins review reports on the admin page and can hide a deck. Six starter decks are included; check their answers before relying on them in class.

**My decks** also has folders, copy and merge. The editor imports CSV (question, four choices, correct number) or a Quizlet export (term, tab, definition), and each question can carry an audio clip up to 1 MB. Players can have questions read aloud by their browser.

### Sparks

Signed-in players earn tokens by finishing live matches and by answering built-in solo questions, up to 300 a day. Tokens open character packs, buy titles and banners from a shop that changes weekly, or build a custom character. There are no real-money purchases.

### Match recap and homework

After a match, select **View match recap**, or open **My decks → Match history**. The host sees each player's choices, how often each option was picked, and how many answers were missing.

Select **Homework** on a published deck, choose a plain quiz or a timed game, set a deadline of 1 to 365 days (14 by default) and share the link from its recap. In local development the link uses your network address, so it opens on other devices. People enter a nickname and play at their own pace; in a timed game each person gets their own clock. Refreshing the same tab resumes the attempt. Each assignment keeps a snapshot of the deck. The recap shows class accuracy and can be downloaded as a spreadsheet.

### Solo play

**Play solo** asks timed questions from the built-in tech set, which counts on the leaderboard. A round is ten questions, and skipping one counts as a miss. Pick one of your published decks to practise it instead; those scores stay off the leaderboard. The correct answer is shown after each question. Questions that admins add are stored in the database, and admins can delete them on the same page.

Deleting a deck in **My decks** cannot be undone. Past match recaps and homework links keep their own copy of the questions.

### Playing on a local network

Build the frontend (`cd frontend && npm run build`) before starting the API. The development API serves the compiled player pages and assets on its own port. Players on the same network can scan the lobby QR code or open the displayed link. If a computer has multiple network adapters, set `STUDENT_ORIGIN` to its reachable player-facing origin. For deployment, set it to the public frontend origin and configure the frontend API URL as usual.
