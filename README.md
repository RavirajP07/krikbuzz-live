# Krikbuzz Live

![CI](https://github.com/RavirajP07/krikbuzz-live/actions/workflows/ci.yml/badge.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![WebSockets](https://img.shields.io/badge/WebSockets-7.2ms_@50_clients-10B981)
![License](https://img.shields.io/badge/India_AI_Open-Full_Stack_Build-F59E0B)

> Real-time, mobile-first AI cricket match centre built for the **India AI Open** (Full Stack Developer · Build).
>
> **Live Demo:** https://krikbuzz-live-r11l.onrender.com

Sub-second WebSocket score fan-out (**~7 ms** max across 50 concurrent clients locally), race-free reconnect replay by sequence number, over-by-over predictions with live leaderboard, AI-moderated fan chat, non-blocking Gemini commentary, zero-hallucination **"Ask the match"** Q&A, AI innings summaries, offline PWA scorecard, Web Push wicket alerts, and Voice Ask.

---

## Feature Status Matrix

| ID | Requirement | Status | Implementation |
|---|---|---|---|
| **M1** | Auth & server-enforced roles (`fan` / `admin`) | Done | `scrypt` salted hashing + HS256 JWT; role always forced to `fan` on signup; `requireAdmin` on `/simulate` |
| **M2** | Sequenced live feed & exact scorecard | Done | Atomic monotonic `seq` per match; legal-balls-only overs, extras (w/nb/b/lb), RR/RRR, FOW, batter/bowler stats |
| **M3** | Realtime WS fan-out (<1s) & reconnect replay | Done | Native `ws` hub at `/ws?matchId=<id>&since=<seq>` with hot 300-ball RAM `BallRingBuffer`, race-free replay & dedupe |
| **M4** | Predictions & live leaderboard | Done | `0-5`, `6-10`, `11+` locked once over starts, DB `UNIQUE` per fan/over, 10/3/0 scoring on 6th legal ball |
| **M5** | Fan chat + 5/10s rate limit + AI moderation | Done | Realtime WS chat, sliding-window rate limiter (`429`), fast rule + Gemini moderation (`422`), quick reactions |
| **M6** | Grounded AI commentary & "Ask the match" | Done | Non-blocking per-ball commentary + per-`(match, seq)` cached Q&A with numeric verification & honest refusal |
| **M7** | Responsive mobile UI, states & a11y | Done | Dark stadium UI, Hawk-Eye Wagon Wheel & Pitch Map, Win Probability, Partnership, Playing XI, Phase stats |
| **G1** | Scale WS hub across 2 instances (Redis pub/sub) | Done | `RedisEventBus` + `RedisSlidingWindowLimiter` + `docker-compose.yml` (2 API nodes behind Nginx) |
| **G2** | AI innings summary with 3 highlights | Done | Auto-generated on innings end, stored in `innings_summaries`, broadcast over WS |
| **B1** | Push notifications for wickets | Done | VAPID Web Push (`web-push` + Service Worker `push` / `notificationclick`) |
| **B2** | Offline-capable PWA scorecard | Done | Web manifest + `sw.js` app-shell/API caching + `localStorage` snapshot fallback |
| **B3** | Voice "Ask the match" | Done | Web Speech API (`SpeechRecognition`) mic input + optional `SpeechSynthesis` read-aloud |

---

## Required API & WebSocket Contract

| Endpoint | Auth | Notes |
|---|---|---|
| `GET /api/health` | Public | Returns `{ "status": "ok", "db", "bus", "instance" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (role always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/matches` | Public | Lists matches including always-live `demo` match |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` strictly ascending after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | JSON `{ type: "ball", seq, ... }` + replay before live |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket: "0-5" \| "6-10" \| "11+" }` |
| `GET /api/matches/:id/leaderboard` | Public | Ranked leaderboard (`points`, `exactHits`, `nearHits`) |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` — `429` over 5 msgs/10s, `422` if abusive |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, grounded, aiGenerated, sourceSnapshot }` |
| `POST /api/matches/:id/simulate` | Admin | `401` unauth, `403` fan; triggers ball / pause / resume / reset |

Additional supporting endpoints: `GET /api/matches/:id`, `GET /api/matches/:id/summaries`, `GET /api/matches/:id/predictions/me`, `GET /api/matches/:id/chat`, `GET /api/push/vapid-public-key`, `POST /api/push/subscribe`.

---

## Test Logins (Seeded Automatically)

| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.live` | `FanPass123!` |
| Admin | `admin@krikbuzz.live` | `AdminPass123!` |

*(You can override these via `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_FAN_EMAIL`, `SEED_FAN_PASSWORD` in `.env`.)*

---

## Local Setup

### Prerequisites
- Node.js `>= 22` (Node 24 recommended — uses built-in `node:sqlite` when `DATABASE_URL` is unset)
- Optional: Docker Desktop (for G1 Postgres + Redis + 2-instance Nginx demo)
- Optional: Free LLM API key from [Google AI Studio (Gemini)](https://aistudio.google.com/apikey), [Groq](https://console.groq.com/keys), or [OpenRouter](https://openrouter.ai/keys) — auto-detected in that order, with grounded deterministic fallbacks if none are set.

### 1. Configure Environment
```bash
cp .env.example .env
# Edit .env and add GEMINI_API_KEY and a strong JWT_SECRET
```

### 2. Install & Run (Single-Origin Production Mode)
```bash
npm run install:all
npm run build
npm start
```
Open `http://localhost:3000`.

### 3. Run in Dev Mode (Hot Reload)
```bash
# Terminal 1
npm run dev:server

# Terminal 2
npm run dev:client
```
Open `http://localhost:5173` (Vite proxies `/api` and `/ws` to `:3000`).

### 4. Multi-Instance Scaling Mode (G1 — Docker Compose)
```bash
docker compose up --build
```
Starts PostgreSQL 16 + Redis 7 + **`api-1`** (simulator enabled) + **`api-2`** (simulator disabled, receives balls via Redis Pub/Sub) behind Nginx at `http://localhost:8080`.

---

## Verification & Tests

```bash
# Unit tests (scorecard math, extras, predictions, auth, rate limit, moderation, Q&A grounding)
npm run test:unit

# End-to-end contract, RBAC, 422 moderation, 429 rate limit, 50-client WS latency & reconnect replay
npm run test:contract
# Or test against your live deployed URL:
node scripts/contract-test.mjs https://your-live-url.onrender.com
```

Latest production benchmark (`node scripts/contract-test.mjs https://krikbuzz-live-r11l.onrender.com`):
- Unit tests: **9/9 passing**
- 50-client live WebSocket fan-out (public internet, Render free tier): **50/50 received** | avg **310.8 ms** | max **342.6 ms** (< 1000 ms SLA)
- Local 50-client WS fan-out: **50/50 received** | avg **3.6 ms** | max **4.2 ms**
- Reconnect replay (`since=14`): **6 missed balls** delivered in strict ascending order `[15, 16, 17, 18, 19, 20]`

---

## Deployment (Single Live URL for UI + API + WS)

Serving React PWA + Express API + native WebSocket `/ws` from **one origin** eliminates CORS issues and ensures automated tests hit `/api/*` and `/ws` at the exact same URL.

- **Render:** Connect repo → Render detects `render.yaml` (`Dockerfile`). Set `DATABASE_URL` (free Neon/Supabase/Render Postgres), `GEMINI_API_KEY`, and optional `REDIS_URL` (free Upstash Redis).
- **Railway:** Connect repo → Railway detects `railway.json` (`Dockerfile`). Add Postgres & Redis plugins and set `GEMINI_API_KEY`.

---

## AI Usage Log

This project was built with assistance from AI coding tools (Antigravity / Gemini) for architecture scaffolding, TypeScript boilerplate, unit/contract test authoring, and documentation drafting. Every module—especially the cricket scorecard reducer, buffered WebSocket replay algorithm, RBAC enforcement, prediction locking/scoring, rate limiter, and grounded AI verification pipeline—was reviewed, tested against automated unit and 50-client load tests, and is fully understood for the live walkthrough.

At runtime, **Gemini 2.5 Flash / Groq (Llama 3.3) / OpenRouter** (auto-selected from env, falling back deterministically if unset) power:
1. Non-blocking one-line commentary per delivery (grounded strictly in ball JSON)
2. Nuanced chat moderation supplementing fast rule-based abuse filtering (`HTTP 422`)
3. "Ask the match" Q&A with pre-LLM scope guard + post-LLM numeric verification
4. Innings summary generation with 3 highlights (`G2`)
