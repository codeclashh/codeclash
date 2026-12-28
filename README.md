# Trivia Showdown

[![CI](https://github.com/codeclashh/codeclash/actions/workflows/ci.yml/badge.svg)](https://github.com/codeclashh/codeclash/actions/workflows/ci.yml)

Timed tech-trivia web app. React + TypeScript + Vite, Node + Express + TypeScript, Redis.

## Run

```bash
cp .env.example .env        # fill in GOOGLE_CLIENT_ID/SECRET, JWT_SECRET, ADMIN_EMAILS, REDIS_URL
docker compose up -d redis  # Redis on :6379
(cd backend  && npm ci && npm run dev)   # http://localhost:4000
(cd frontend && npm ci && npm run dev)   # http://localhost:5173
```

Full stack in Docker (once the Dockerfiles exist): `docker compose --profile full up --build`.

Tests: `cd backend && npm test` (needs Redis running). Repo checks: `./scripts/check-repo.sh`.

## Architecture
1. The React SPA (:5173) logs in through Google OAuth2 handled by the Express API (:4000).
2. The API issues a 15-minute JWT access token (`sub`, `name`, `role`) plus a rotating refresh cookie.
3. Roles are `user` and `admin` (admins listed in `ADMIN_EMAILS`); `requireRole` guards routes.
4. `GET /api/questions/next` is cached in Redis (60 s TTL), reporting `X-Cache: HIT|MISS` and `/api/cache-stats`.
5. GitHub Actions builds, tests and scans every push; Dependabot keeps dependencies fresh.

## Security measures
- **XSS:** React escapes output, no `dangerouslySetInnerHTML`, security headers (helmet/CSP), refresh token in HttpOnly cookie.
- **CSRF:** `GET /api/csrf` token required on state-changing requests; SameSite cookies.
- **CORS:** strict allow-list, only `FRONTEND_ORIGIN`, credentials enabled.
- **Dependency scan:** `npm audit --audit-level=high` in CI + weekly Dependabot.
- **Secret scan:** gitleaks in CI, `.env` git-ignored, `.env.example` has names only.
- **Refresh rotation:** every `/auth/refresh` issues a new refresh token and invalidates the old one.

## Repo checks (secrets)
```bash
./scripts/check-repo.sh                      # git grep + .env untracked + gitleaks
git ls-files .env                            # must print nothing
gitleaks detect --source . --no-banner       # or: docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest detect --source /repo
```

## 2-minute demo script
1. (0:00) Open http://localhost:5173, click **Sign in with Google** as a normal user.
2. (0:20) Start a question; answer before the countdown ends and show the points awarded and leaderboard.
3. (0:50) Open DevTools > Network on `/api/questions/next`: first call `X-Cache: MISS`, reload, `X-Cache: HIT`; show `/api/cache-stats`.
4. (1:10) Visit `/admin` as the user: blocked (403 / redirect).
5. (1:25) Log out, log in as an admin (listed in `ADMIN_EMAILS`), add a question via the admin page.
6. (1:45) Open the GitHub **Actions** tab: show the green CI run (build-test + security).

### Teacher quiz builder

Use Node.js 24 for the backend. Sign in and open **My quizzes** to create, edit, save, and preview an ordered draft. Each account has its own library. SQLite stores drafts in `storage/quizzes.sqlite` relative to the backend working directory. Set `QUIZ_DB_PATH` to override it. Docker Compose mounts a named volume for this data. Development mock mode stores drafts in the current browser per mock account.

### AI drafting and publishing

Set `QUIZ_AI_API_KEY` in the backend environment (or `backend/.env` for local development), then restart the API. The default provider is OpenAI with `gpt-4o-mini`. Override `QUIZ_AI_MODEL` and `QUIZ_AI_ENDPOINT` for a compatible chat-completions endpoint supporting JSON mode. Run the frontend with mock mode off for generation.

Open **My quizzes → New quiz → Generate from lesson notes**. Paste notes, choose the audience and request 1–10 questions. Generation appends editable questions. Each includes a suggested key, explanation and a supporting quote checked against the input. Regeneration replaces one question using the current notes, or its saved excerpt after reopening. Full lesson notes are sent to the provider and stay out of the quiz database. **Publish quiz** saves the reviewed version in the teacher’s private library. **Save draft** returns it to draft status.

### Live quiz rooms

With the backend connected, open **My quizzes** and choose **Host live** on a published quiz. Give students the six-digit code or the student join link. They can open **Join a live quiz** on the sign-in page and enter a nickname without creating an account. Joining closes when the host selects **Start game**.

The host advances each question and finishes the game. Each round has a 15-second server deadline. A correct answer earns 100 points plus up to 50 for speed. Each player can score once per round. The lobby and scoreboard update by polling. Refreshing the same tab resumes the player's session. Rooms keep a snapshot of the quiz and store answers and scores in the existing SQLite database.

### Reports and independent practice

After a live game, select **View game report**, or return to **My quizzes → Reports**. The host can see each learner’s submitted choices, how often each option was selected, and how many answers were missing.

Select **Assign practice** on a published quiz and share the student link from its report. Students enter a nickname and answer at their own pace. Refreshing the same tab resumes the attempt. Teachers can reopen the report to see progress. Each assignment keeps a snapshot: edit and publish the source quiz, then assign it again to share the updated questions. Existing links and results keep their original questions.

### Classroom game setup

From **My quizzes**, choose **Create with AI** to open the lesson-note generator, or open a published quiz’s **Host live** settings. Select **Orbit Relay** or **Timed quiz**, choose the number of questions, and open the lobby. In Orbit Relay, students advance independently. A correct answer lets them bank two stars or risk the move for a four-star bonus on their next correct response (the bonus expires if that response is wrong). Teachers can see scores and answer counts on the shared screen and finish the session to open its question report.

For a local classroom, build the frontend (`cd frontend && npm run build`) before starting the API. The development API serves the compiled student pages and assets on its own port. Students on the same reachable network can scan the lobby QR code or open the displayed link. If a computer has multiple network adapters, set `STUDENT_ORIGIN` to its reachable student-facing origin. For deployment, set it to the public frontend origin and configure the frontend API URL as usual.
