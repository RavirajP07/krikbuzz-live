/**
 * Automated Contract + 50-Client WebSocket Latency + Reconnect Replay Verification
 * Usage: node scripts/contract-test.mjs [http://localhost:3000]
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const WebSocket = require('../server/node_modules/ws');

const BASE_URL = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const WS_BASE = BASE_URL.replace(/^http/, 'ws');

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'AdminPass123!';

async function req(path, opts = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function waitForBall(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error(`Timed out waiting for ball (${timeoutMs}ms)`));
    }, timeoutMs);
    const onMsg = (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball' && predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve({ msg, receivedAt: performance.now() });
      }
    };
    ws.on('message', onMsg);
  });
}

async function run() {
  console.log(`\n=== Krikbuzz Live Contract & Load Test (${BASE_URL}) ===\n`);

  // 1. Health check
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  console.log(`[PASS] GET /api/health -> ok (db=${health.data.db}, bus=${health.data.bus})`);

  // 2. Auth signup + login + RBAC
  const uniqueEmail = `tester-${Date.now()}@example.com`;
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: uniqueEmail, password: 'Password123!', name: 'Contract Tester', role: 'admin' }),
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  assert.equal(signup.data.user.role, 'fan', 'Server must ignore client-supplied admin role on signup!');
  const fanToken = signup.data.token;

  const login = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: uniqueEmail, password: 'Password123!' }),
  });
  assert.equal(login.status, 200);
  assert.ok(login.data.token);

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  const adminToken = adminLogin.data.token;

  // Simulate endpoint RBAC enforcement
  const unauthSim = await req('/api/matches/demo/simulate', { method: 'POST', body: '{}' });
  assert.equal(unauthSim.status, 401);
  const fanSim = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: '{}',
  });
  assert.equal(fanSim.status, 403);
  console.log('[PASS] M1 Auth & server-side RBAC (401 unauth, 403 fan, role escalation blocked)');

  // 3. Matches & sequenced balls
  const matches = await req('/api/matches');
  assert.equal(matches.status, 200);
  assert.ok(matches.data.matches.some((m) => m.id === 'demo'));

  const initialBalls = await req('/api/matches/demo/balls?since=0');
  assert.equal(initialBalls.status, 200);
  assert.ok(Array.isArray(initialBalls.data.balls));
  const lastSeqBefore = initialBalls.data.balls.reduce((m, b) => Math.max(m, b.seq), 0);
  console.log(`[PASS] M2 GET /api/matches & /balls?since=0 (${initialBalls.data.balls.length} balls, lastSeq=${lastSeqBefore})`);

  // 4. Predictions: lock check + valid submit + duplicate block (409)
  const matchInfo = await req('/api/matches/demo');
  const currInnings = matchInfo.data.scorecard.currentInnings;
  const currOver = matchInfo.data.scorecard.currentOver;
  const futureOver = Math.min(matchInfo.data.match.oversPerInnings, currOver + 1);

  if (futureOver > currOver) {
    const validPred = await req('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: currInnings, over: futureOver, bucket: '6-10' }),
    });
    assert.equal(validPred.status, 201);

    const dupPred = await req('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: currInnings, over: futureOver, bucket: '11+' }),
    });
    assert.equal(dupPred.status, 409, 'Duplicate prediction for same over must return 409');
  }

  const lockedPred = await req('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
  });
  assert.equal(lockedPred.status, 409, 'Started over prediction must be locked (409)');

  const lb = await req('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.data.leaderboard));
  console.log('[PASS] M4 Predictions (valid submit, duplicate 409, locked over 409, leaderboard)');

  // 5. Chat moderation (422) + rate limit (5 per 10s -> 429)
  const badChat = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'you are a fucking idiot' }),
  });
  assert.equal(badChat.status, 422, 'Abusive message must return HTTP 422');

  let okCount = 0;
  let rateLimited = false;
  for (let i = 0; i < 6; i++) {
    const res = await req('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: `Go team! Cheer #${i}` }),
    });
    if (res.status === 201) okCount += 1;
    if (res.status === 429) rateLimited = true;
  }
  assert.ok(rateLimited, 'Chat must enforce 5 msgs / 10s with HTTP 429');
  console.log(`[PASS] M5 Chat moderation (HTTP 422) & sliding-window rate limit (${okCount} allowed, 429 enforced)`);

  // 6. Ask the match (grounded stats + cache hit + refusal)
  const askStats = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is the top scorer?' }),
  });
  assert.equal(askStats.status, 200);
  assert.ok(typeof askStats.data.answer === 'string' && askStats.data.answer.length > 10);

  const askCached = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'who is the top scorer?' }),
  });
  assert.equal(askCached.status, 200);
  assert.equal(askCached.data.cached, true, 'Repeated question on same ball seq must hit cache');

  const askRefusal = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What is the stadium weather temperature right now?' }),
  });
  assert.equal(askRefusal.status, 200);
  assert.match(askRefusal.data.answer, /do not have|cannot/i);
  console.log('[PASS] M6 Ask the match (grounded answer, per-seq cache hit, honest refusal)');

  // 7. REALTIME 50-CLIENT WEBSOCKET FAN-OUT TEST (<1000ms SLA!)
  const latestResp = await req('/api/matches/demo');
  const startSeq = latestResp.data.scorecard.lastSeq;
  const CLIENT_COUNT = 50;
  const sockets = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${startSeq}`);
        ws.once('open', () => resolve(ws));
        ws.once('error', reject);
      }),
    ),
  );

  // Wait briefly for all sockets to finish empty replay
  await new Promise((r) => setTimeout(r, 200));

  const targetWaiters = sockets.map((ws) =>
    waitForBall(ws, (m) => m.seq > startSeq, 5000),
  );

  const triggerAt = performance.now();
  const simRes = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'ball' }),
  });
  assert.equal(simRes.status, 200);

  const deliveries = await Promise.all(targetWaiters);
  const latencies = deliveries.map((d) => d.receivedAt - triggerAt);
  const maxLatency = Math.max(...latencies);
  const avgLatency = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const receivedSeqs = new Set(deliveries.map((d) => d.msg.seq));

  assert.equal(receivedSeqs.size, 1, 'All 50 clients must receive the same ball seq');
  assert.ok(maxLatency < 1000, `Expected max latency < 1000ms, got ${maxLatency.toFixed(1)}ms`);
  console.log(
    `[PASS] M3 50-client WS fan-out: 50/50 received seq=${[...receivedSeqs][0]} | avg=${avgLatency.toFixed(1)}ms | max=${maxLatency.toFixed(1)}ms (<1000ms SLA)`,
  );

  for (const ws of sockets) ws.close();

  // 8. Reconnect replay test (since = startSeq - 3 must replay exactly missed balls in strict order)
  const replaySince = Math.max(0, startSeq - 3);
  const { replayedSeqs, replaySource } = await new Promise((resolve, reject) => {
    const seqs = [];
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${replaySince}`);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('Replay timed out'));
    }, 4000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') seqs.push(msg.seq);
      if (msg.type === 'replay_done') {
        clearTimeout(timer);
        ws.close();
        resolve({ replayedSeqs: seqs, replaySource: msg.source });
      }
    });
    ws.on('error', reject);
  });

  assert.ok(replayedSeqs.length >= 3, `Expected >= 3 replayed balls, got ${replayedSeqs.length}`);
  for (let i = 1; i < replayedSeqs.length; i++) {
    assert.ok(replayedSeqs[i] > replayedSeqs[i - 1], 'Replayed balls must be strictly ascending by seq');
  }
  console.log(
    `[PASS] M3 Reconnect replay (${replaySource}): since=${replaySince} replayed ${replayedSeqs.length} balls strictly ordered [${replayedSeqs.join(', ')}]`,
  );

  console.log('\nALL CONTRACT, RBAC, MODERATION, AI & 50-CLIENT WS TESTS PASSED!\n');
}

run().catch((err) => {
  console.error('\n[FAIL]', err);
  process.exit(1);
});
