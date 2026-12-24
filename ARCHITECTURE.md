# Krikbuzz Live — Architecture

## 1. High-Level System Architecture

```mermaid
flowchart LR
    Client["Mobile / Desktop PWA\n(React 19 + SW + Voice + Push)"]
    LB["Nginx Load Balancer\n(least_conn, WS Upgrade)"]
    API1["Node.js API + WS Hub\n(api-1 · Simulator ON)"]
    API2["Node.js API + WS Hub\n(api-2 · Simulator OFF)"]
    Redis[("Redis 7\nPub/Sub + Rate Limit")]
    PG[("PostgreSQL 16\n(SQLite in local dev)")]
    Gemini["Google Gemini API\n(Commentary · Mod · Q&A · Summary)"]
    Push["Web Push Service\n(VAPID Wicket Alerts)"]

    Client -->|"HTTPS /api/* & WSS /ws"| LB
    LB --> API1
    LB --> API2
    API1 <-->|"krikbuzz:match:<id>"| Redis
    API2 <-->|"krikbuzz:match:<id>"| Redis
    API1 --> PG
    API2 --> PG
    API1 -.->|"Async, non-blocking"| Gemini
    API1 -.->|"On wicket"| Push
```

Serving the static React PWA, REST API (`/api/*`), and native WebSocket hub (`/ws`) from a **single origin** removes cross-origin failures and keeps automated contract tests pointing at one URL.

---

## 2. Race-Free Reconnect Replay Protocol (`M3`)

A classic distributed-systems bug in live feeds is the **gap between reading missed rows from the DB and subscribing to live broadcasts**: a ball delivered during the DB query can be lost or sent out of order.

Krikbuzz Live avoids this completely:

```mermaid
sequenceDiagram
    participant C as Reconnecting Client
    participant WS as MatchWebSocketHub
    participant Bus as EventBus (Memory / Redis)
    participant DB as Database (balls)

    C->>WS: Connect /ws?matchId=demo&since=42
    Note over WS: 1. Register socket & set replaying=true
    WS->>Bus: Subscribe to match channel FIRST
    Bus-->>WS: Ball #46 arrives while DB is busy
    Note over WS: Buffered in socket.replayBuffer (not sent yet!)
    WS->>DB: SELECT * FROM balls WHERE seq > 42 ORDER BY seq ASC
    DB-->>WS: Returns balls [43, 44, 45, 46]
    WS-->>C: Send balls 43, 44, 45, 46 (lastSentSeq = 46)
    WS-->>C: Send replay_done (replayedCount=4)
    Note over WS: 2. Flush replayBuffer skipping seq <= lastSentSeq
    WS-->>WS: Skip duplicate #46
    Note over WS: 3. Set replaying=false (direct streaming)
    Bus-->>WS: Ball #47 arrives
    WS-->>C: Send ball #47 (lastSentSeq = 47)
```

Key guarantees:
- **Zero missed balls** across disconnects, tab sleeps, or network blips
- **Strictly ascending `seq`** — monotonic across infinite demo match cycles via atomic `UPDATE matches SET last_seq = last_seq + 1 RETURNING last_seq`
- **O(1) serialization per fan-out** — each broadcast event is `JSON.stringify`'d once and written to all ready streaming sockets
- **Backpressure guard** — sockets exceeding `2 MB` `bufferedAmount` are closed gracefully instead of stalling healthy clients

---

## 3. Data Model

```mermaid
erDiagram
    users ||--o{ predictions : submits
    users ||--o{ chat_messages : sends
    matches ||--o{ balls : contains
    matches ||--o{ predictions : scopes
    matches ||--o{ chat_messages : hosts
    matches ||--o{ innings_summaries : records

    users {
        text id PK
        text email UK
        text name
        text role "fan | admin"
        text password_hash "scrypt:salt:hash"
        timestamptz created_at
    }
    matches {
        text id PK
        text title
        int overs_per_innings
        jsonb team_a_json
        jsonb team_b_json
        text status "live | innings_break | completed"
        int current_cycle
        int last_seq "monotonic forever"
    }
    balls {
        text id PK
        text match_id FK
        int cycle
        int seq "UNIQUE(match_id, seq)"
        int innings
        int over_num
        int ball_in_over "0 for wide/noball"
        int runs_off_bat
        text extra_type
        int extra_runs
        int total_runs
        bool is_legal
        bool is_wicket
        text commentary
        bool ai_generated
    }
    predictions {
        text id PK
        text match_id FK
        int cycle
        text user_id FK
        int innings
        int over_num
        text bucket "0-5 | 6-10 | 11+"
        int actual_runs
        int points_awarded "10 | 3 | 0"
        bool scored
    }
    chat_messages {
        text id PK
        text match_id FK
        text user_id FK
        text user_name
        text role
        text text
        timestamptz created_at
    }
    innings_summaries {
        text id PK
        text match_id FK
        int cycle
        int innings
        text headline
        jsonb highlights_json "3 grounded bullets"
        bool ai_generated
    }
```

### Authoritative Scorecard Reducer
Instead of storing mutable counters (`runs`, `wickets`, `overs`) that can drift on crash/retry, **`computeMatchScorecard(match, cycleBalls)`** is a pure, deterministic function over ordered ball records.
- Wides & no-balls do **not** increment `legalBalls` or batter `balls` (wides).
- Byes & leg-byes add to team total & extras, **not** batter runs or bowler runs conceded.
- This single function powers REST APIs, WS `scorecard` updates, prediction scoring, and AI Q&A context — zero inconsistency possible.

---

## 4. AI Grounding & Anti-Hallucination Pipeline (`M6` & `G2`)

1. **Non-blocking commentary (`M6a`):** The delivery is saved and fanned out over WS *immediately* (<10ms). Commentary runs in `setImmediate(...)` with a 4.5s `AbortController` timeout, receives **only** the structured JSON for that ball + score snapshot, updates DB, and broadcasts a `commentary` patch event.
2. **"Ask the match" (`M6b`) — 3-layer defense against hallucinations:**
   - **Layer 1 (Pre-LLM scope guard):** Out-of-scope questions (weather, toss coin flip, ticket prices, historical World Cup stats, future predictions) return an honest refusal before even calling the LLM.
   - **Layer 2 (Authoritative JSON grounding):** Gemini receives only the computed scorecard JSON (`MATCH_DATA`) with temperature `0` and explicit instructions never to invent numbers.
   - **Layer 3 (Post-LLM numeric verifier):** Every number appearing in Gemini's output is regex-extracted and checked against the set of numbers present in `MATCH_DATA`. If an ungrounded number appears (or if the LLM is unavailable/rate-limited), we fall back cleanly to our deterministic exact-stats responder `answerFromFacts()`.
3. **Chat moderation (`M5`):** Rate limit (`5 msgs / 10s`) runs **before** Gemini moderation to protect LLM quota and latency from flood attacks. Severe abuse/slurs/spam are caught in <1ms by deterministic regex rules, and nuanced toxicity is screened by Gemini returning strict JSON (`HTTP 422` when blocked).

---

## 5. Key Trade-offs

| Decision | Trade-off | Why Chosen |
|---|---|---|
| Pure reducer `computeMatchScorecard()` | Recomputes over current cycle balls (≤ ~100 rows in T6/T20) | Eliminates counter drift; single source of truth; negligible CPU cost |
| Monotonic `last_seq` on `matches` across cycles | Slightly more state than `seq` resetting to 1 | Guarantees reconnecting clients (`since=N`) never collide or miss balls during demo looping |
| Rate limit checked before moderation | A blocked `422` message also counts toward the 5/10s quota | Prevents attackers from spamming abusive text to burn Gemini API quota |
| Dual DB adapter (`pg` + built-in `node:sqlite`) | ~2 small adapters instead of an ORM | Zero native compile issues, instant local tests, real Postgres in prod |
| Native `ws` instead of Socket.IO | Manual reconnect/replay logic in client | Smaller payload, direct `/ws?matchId=...&since=...` contract compatibility, much lower memory per socket |

---

## 6. What Breaks First at 100,000 Concurrent Fans (and How We Fix It)

1. **Single-node WebSocket fan-out & memory (~15–30k sockets per Node process):**
   - *Symptom:* Event-loop stalls, GC pauses, OS file descriptor limits (`ulimit -n`), high outbound bandwidth on one host.
   - *Fix:* Horizontally scale stateless WS gateway pods behind an L4/L7 LB (already supported via **Redis Pub/Sub `G1`**), tune `ulimit`/kernel TCP buffers, consider clustering / uWebSockets.js / managed edge fan-out (Cloudflare Durable Objects or Ably/Centrifugo).
2. **Database read storm on reconnect spikes ("thundering herd" after a wicket or stadium Wi-Fi blip):**
   - *Symptom:* 50k fans reconnecting at once slam `SELECT * FROM balls WHERE seq > ?` on Postgres.
   - *Already Mitigated:* Each node runs a bounded 300-ball **`BallRingBuffer`** (`server/src/ws/ringBuffer.ts`) serving contiguous `since=<seq>` replays directly from RAM with **zero DB queries**, falling back cleanly to Postgres only for older ranges. Next step at multi-region scale: share the ring buffer in Redis Streams + jittered client reconnect backoff.
3. **LLM rate limits & token cost:**
   - *Symptom:* 100k fans firing "Ask the match" or chat simultaneously exhausts Gemini RPM/TPM immediately.
   - *Already Mitigated:* `askTheMatch()` caches normalized responses per `(matchId, lastSeq)` (`server/src/services/ai.ts`) so repeated questions between deliveries share one response and invalidate automatically on `seq + 1`; commentary is 1 async job per ball shared across all fans. Next step: move the cache to Redis for cross-replica sharing.
4. **Broadcast amplification for chat:**
   - *Symptom:* High-volume chat creates $O(N \times M)$ outbound traffic (100 msgs/sec × 100k fans = 10M msgs/sec!).
   - *Fix:* Shard chat rooms by regional/fan cohort, coalesce/batch chat updates every 250–500ms, and prioritize critical `ball`/`scorecard` frames over chat frames on slow clients.
5. **Single simulator leader (`api-1` SPOF):**
   - *Fix:* Use a Redis distributed lock / Postgres advisory lease so if `api-1` crashes, another replica cleanly assumes leadership without duplicate deliveries.
