# 20-Minute AI Walkthrough Cheat-Sheet & Submission Kit

This file is for your interview prep (50% of Round 2 score!). Read through these talking points so you can defend every single line confidently.

---

## Ready-to-Paste 3-Line Submission Summary (< 600 chars)

> Krikbuzz Live is a mobile-first real-time cricket match centre with live AI commentary, over predictions, leaderboard, moderated fan chat, grounded "Ask the match" Q&A, innings recaps, offline PWA scorecard, wicket push alerts, and voice input. Built with React 19, TypeScript, Express, native WebSockets (`ws`), Postgres/SQLite, Redis Pub/Sub (2-node Docker setup), and Gemini 2.5 Flash with anti-hallucination guards and race-free `since=<seq>` replay. Next, I'd add a Redis ring buffer for reconnect spikes, simulator leader election, and sharded chat rooms for 100k+ fans.

*(Length: ~545 characters — fits comfortably inside the 600-char limit!)*

---

## Your Honest 5-Day Commit Schedule (Dec 23 – Dec 27)

Do **NOT** backdate commits (GitHub exposes repo creation & push timestamps). You still have **4 days and 1 hour**, which covers **5 separate calendar days**:

- **Day 1 (Dec 23 — Tonight):** Core monorepo, DB layer, cricket engine, auth/RBAC, WebSocket hub, UI, tests, docs.
- **Day 2 (Dec 24):** Add your real `GEMINI_API_KEY` to `.env`, test live AI commentary, moderation, grounded Q&A, and innings summary; refine prompts and commit real improvements.
- **Day 3 (Dec 25):** Test `docker compose up --build` (G1: Postgres + Redis + 2 API nodes behind Nginx), test Web Push wicket alerts + offline PWA mode in Chrome DevTools, commit verification tweaks/screenshots.
- **Day 4 (Dec 26):** Deploy to Render or Railway + Neon Postgres (+ Upstash Redis), run `node scripts/contract-test.mjs https://YOUR_LIVE_URL`, fix any deployment issues, commit updated live link in README.
- **Day 5 (Dec 27):** Mobile viewport QA (375px + desktop), incognito window check, double-check no secrets in git history, review every line using this guide, submit before 11:59 PM IST.

---

## The 3 Questions the AI Walkthrough Will Definitely Ask

### 1. "How does a reconnecting fan get every missed ball without duplicates or gaps?"
- Client tracks `lastSeqRef.current` and opens `/ws?matchId=demo&since=<lastSeq>`.
- In `server/src/ws/hub.ts`:
  1. Register socket in `matchSockets`, subscribe to the `EventBus`, and set `replaying = true` **BEFORE** querying the DB.
  2. Any live ball arriving during the DB query goes into `ws.replayBuffer` instead of being sent immediately.
  3. Query DB `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` and send missed balls in order, updating `ws.lastSentSeq`.
  4. Flush `ws.replayBuffer`, skipping any ball with `seq <= ws.lastSentSeq` (strict dedupe).
  5. Flip `replaying = false` for zero-buffer streaming.
- Plus, `last_seq` on `matches` increments atomically (`UPDATE matches SET last_seq = last_seq + 1 RETURNING last_seq`) and never resets backwards across demo match loops.

### 2. "How do you stop the AI from inventing stats?"
- Three layers in `server/src/services/ai.ts`:
  1. **Pre-LLM scope guard:** Blocks unstored topics (weather, toss winner, ticket price, World Cup history, future predictions) before calling Gemini.
  2. **Authoritative snapshot grounding:** Calls `computeMatchScorecard()` (single source of truth) and sends ONLY that JSON with `temperature: 0` and strict system rules.
  3. **Post-LLM numeric verification (`numbersAreGrounded`):** Checks that every number in the AI answer exists in the `MATCH_DATA` JSON. If a number is fabricated or Gemini fails, we fall back to `answerFromFacts()` — deterministic exact calculations straight from the scorecard.

### 3. "What breaks first at 100,000 concurrent fans?"
1. **Single-process WS memory & fan-out** → scale horizontally with Redis Pub/Sub (**already wired in G1!**), tune OS `ulimit`, move to L4/edge fan-out.
2. **DB read storm on simultaneous reconnects** → serve `since=<seq>` replays from an in-memory/Redis ring buffer of recent balls instead of hitting Postgres.
3. **Chat fan-out amplification ($O(N \times M)$)** → batch/coalesce chat messages and shard rooms while keeping ball frames priority #1.
4. **LLM quota/cost** → cache Q&A answers by `(intent, match_seq)` in Redis; commentary is already 1 LLM call per ball shared across all fans.
5. **Simulator single point of failure** → leader election via Redis lock / Postgres advisory lock.

---

## Quick File Map for Live Questions
- Cricket rules & scorecard math: `server/src/engine/scorecard.ts`
- Ball simulator & strike rotation: `server/src/engine/simulator.ts`
- Auth (`scrypt` + HS256 JWT + RBAC): `server/src/services/auth.ts`, `server/src/middleware/auth.ts`
- Buffered WS replay hub: `server/src/ws/hub.ts`
- Redis / In-memory pub/sub: `server/src/services/bus.ts`
- Sliding-window rate limit (5/10s): `server/src/services/rateLimit.ts`
- Gemini AI + anti-hallucination guard: `server/src/services/ai.ts`
- Orchestrator (ball → WS → predictions → AI → summary → push): `server/src/services/matchEngine.ts`
- REST API contract routes: `server/src/routes/api.ts`
- PWA Service Worker + Web Push: `client/public/sw.js`
- Frontend WS client & reconnect logic: `client/src/App.tsx`
