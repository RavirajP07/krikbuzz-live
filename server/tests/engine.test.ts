import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMatchScorecard,
  formatOvers,
  getBucketForRuns,
  scorePredictionBucket,
} from '../src/engine/scorecard.js';
import { generateNextBall } from '../src/engine/simulator.js';
import { buildDemoMatch } from '../src/db/seed.js';
import { answerFromFacts, askTheMatch, clearAskCache, moderateChatMessage } from '../src/services/ai.js';
import { InMemorySlidingWindowLimiter } from '../src/services/rateLimit.js';
import { hashPassword, signToken, verifyPassword, verifyToken } from '../src/services/auth.js';
import { BallRingBuffer } from '../src/ws/ringBuffer.js';
import type { BallRecord } from '../src/types.js';

test('formatOvers counts legal balls only', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(11), '1.5');
  assert.equal(formatOvers(12), '2.0');
});

test('prediction bucket mapping and 10/3/0 scoring', () => {
  assert.equal(getBucketForRuns(0), '0-5');
  assert.equal(getBucketForRuns(5), '0-5');
  assert.equal(getBucketForRuns(6), '6-10');
  assert.equal(getBucketForRuns(10), '6-10');
  assert.equal(getBucketForRuns(11), '11+');
  assert.equal(getBucketForRuns(24), '11+');

  assert.equal(scorePredictionBucket('6-10', '6-10'), 10);
  assert.equal(scorePredictionBucket('0-5', '6-10'), 3);
  assert.equal(scorePredictionBucket('11+', '6-10'), 3);
  assert.equal(scorePredictionBucket('0-5', '11+'), 0);
  assert.equal(scorePredictionBucket('11+', '0-5'), 0);
});

test('scorecard handles wides, no-balls, byes, wickets, and run rate accurately', () => {
  const match = buildDemoMatch();
  const balls: BallRecord[] = [];
  let seq = 1;

  // Ball 1: 4 runs off bat (legal)
  balls.push(generateNextBall(match, balls, seq++, { runsOffBat: 4 })!.ball);
  // Ball 2: wide (extra 1, NOT legal — overs stay 0.1!)
  balls.push(generateNextBall(match, balls, seq++, { extraType: 'wide', extraRuns: 1 })!.ball);
  // Ball 3: no-ball with 2 off bat (3 total, NOT legal — overs stay 0.1!)
  balls.push(generateNextBall(match, balls, seq++, { extraType: 'noball', extraRuns: 1, runsOffBat: 2 })!.ball);
  // Ball 4: 1 leg-bye (legal — overs 0.2, not charged to batter or bowler)
  balls.push(generateNextBall(match, balls, seq++, { extraType: 'legbye', extraRuns: 1 })!.ball);
  // Ball 5: Wicket (legal — overs 0.3)
  balls.push(generateNextBall(match, balls, seq++, { isWicket: true, wicketType: 'bowled' })!.ball);

  const sc = computeMatchScorecard(match, balls);
  assert.equal(sc.runs, 9); // 4 + 1 + 3 + 1 + 0
  assert.equal(sc.wickets, 1);
  assert.equal(sc.legalBalls, 3);
  assert.equal(sc.overs, '0.3');
  assert.equal(sc.runRate, 18); // 9 runs in 0.5 overs = 18.00
  assert.equal(sc.innings1.extras.wides, 1);
  assert.equal(sc.innings1.extras.noballs, 1);
  assert.equal(sc.innings1.extras.legbyes, 1);
  assert.equal(sc.innings1.extras.total, 3);
  // Bowler conceded 4 + 1 + 3 + 0 = 8 (leg-bye excluded!)
  assert.equal(sc.innings1.bowlers[0].runs, 8);
  assert.equal(sc.innings1.bowlers[0].wickets, 1);
});

test('auth scrypt password hashing and JWT verification', () => {
  const hash = hashPassword('SuperSecret123!');
  assert.equal(verifyPassword('SuperSecret123!', hash), true);
  assert.equal(verifyPassword('WrongPassword', hash), false);

  const token = signToken({
    id: 'u1',
    email: 'test@example.com',
    name: 'Tester',
    role: 'admin',
  });
  const payload = verifyToken(token);
  assert.equal(payload?.sub, 'u1');
  assert.equal(payload?.role, 'admin');
  assert.equal(verifyToken(`${token}tampered`), null);
});

test('chat sliding-window rate limiter enforces 5 messages per 10 seconds', async () => {
  const limiter = new InMemorySlidingWindowLimiter(5, 10_000);
  for (let i = 0; i < 5; i++) {
    const res = await limiter.check('user-1');
    assert.equal(res.allowed, true);
  }
  const blocked = await limiter.check('user-1');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // Separate user is unaffected
  const other = await limiter.check('user-2');
  assert.equal(other.allowed, true);
});

test('AI moderation blocks abuse and allows normal cricket banter', async () => {
  const bad = await moderateChatMessage('you are a fucking idiot go die');
  assert.equal(bad.allowed, false);

  const good = await moderateChatMessage('What a cover drive! Come on IND!!');
  assert.equal(good.allowed, true);
});

test('Ask the match returns exact stored stats and refuses unanswerable questions', () => {
  const match = buildDemoMatch();
  const balls: BallRecord[] = [];
  balls.push(generateNextBall(match, balls, 1, { runsOffBat: 6 })!.ball);
  balls.push(generateNextBall(match, balls, 2, { runsOffBat: 4 })!.ball);
  const sc = computeMatchScorecard(match, balls);

  const top = answerFromFacts('Who is the top scorer?', sc, balls);
  assert.match(top.answer, /Aarav Sharma/);
  assert.match(top.answer, /10 runs off 2 balls/);

  const weather = answerFromFacts('What is the weather and temperature at the stadium?', sc, balls);
  assert.match(weather.answer, /do not have/i);

  const toss = answerFromFacts('Who won the toss today?', sc, balls);
  assert.match(toss.answer, /cannot confirm/i);
});

test('BallRingBuffer serves contiguous RAM replays and falls back cleanly on eviction', () => {
  const buf = new BallRingBuffer(3);
  assert.equal(buf.getSince(0), null); // empty cold buffer -> fallback to DB

  buf.push({ type: 'ball', matchId: 'demo', seq: 1, label: '1' });
  buf.push({ type: 'ball', matchId: 'demo', seq: 2, label: '4' });
  buf.push({ type: 'ball', matchId: 'demo', seq: 2, label: 'DUP' }); // ignored duplicate
  buf.push({ type: 'ball', matchId: 'demo', seq: 3, label: '6' });
  buf.patchCommentary(2, 'Crisp FOUR through cover!', true);

  assert.equal(buf.size, 3);
  const from0 = buf.getSince(0);
  assert.deepEqual(
    from0?.map((b) => b.seq),
    [1, 2, 3],
  );
  assert.equal(from0?.[1].commentary, 'Crisp FOUR through cover!');

  // Evict seq=1 by pushing seq=4
  buf.push({ type: 'ball', matchId: 'demo', seq: 4, label: 'W' });
  assert.equal(buf.minSeq, 2);
  assert.equal(buf.getSince(0), null); // gap before minSeq -> DB fallback
  assert.deepEqual(
    buf.getSince(1)?.map((b) => b.seq),
    [2, 3, 4],
  );
  assert.deepEqual(buf.getSince(4), []); // caught up
});

test('askTheMatch caches normalized questions per ball seq and refreshes on next ball', async () => {
  clearAskCache();
  const match = buildDemoMatch();
  const balls: BallRecord[] = [generateNextBall(match, [], 1, { runsOffBat: 4 })!.ball];
  const sc1 = computeMatchScorecard(match, balls);

  const first = await askTheMatch('Who is the top scorer?', sc1, balls);
  assert.equal(first.cached, false);

  // Different punctuation & casing should hit the exact same cache key for seq=1
  const second = await askTheMatch('who is the top scorer!!', sc1, balls);
  assert.equal(second.cached, true);
  assert.equal(second.answer, first.answer);

  // Next delivery advances lastSeq -> fresh calculation (cache miss)
  const balls2 = [...balls, generateNextBall(match, balls, 2, { runsOffBat: 6 })!.ball];
  const sc2 = computeMatchScorecard(match, balls2);
  const third = await askTheMatch('Who is the top scorer?', sc2, balls2);
  assert.equal(third.cached, false);
  assert.match(third.answer, /10 runs off 2 balls/);
});

test('answerFromFacts handles player-specific, bowler-specific, biggest over, and partnership queries', () => {
  const match = buildDemoMatch();
  const b1 = generateNextBall(match, [], 1, { runsOffBat: 6 })!.ball;
  const b2 = generateNextBall(match, [b1], 2, { runsOffBat: 4 })!.ball;
  const balls = [b1, b2];
  const sc = computeMatchScorecard(match, balls);

  const playerAns = answerFromFacts('How many runs did Aarav Sharma score?', sc, balls);
  assert.match(playerAns.answer, /Aarav Sharma/);
  assert.match(playerAns.answer, /10 runs off 2 balls/);

  const bowlerAns = answerFromFacts(`What are ${b1.bowler}'s bowling figures?`, sc, balls);
  assert.match(bowlerAns.answer, /0\/10/);

  const overAns = answerFromFacts('Which is the biggest over?', sc, balls);
  assert.match(overAns.answer, /over 1 with 10 runs/i);

  const partAns = answerFromFacts('What is the current partnership?', sc, balls);
  assert.match(partAns.answer, /10 runs from 2 legal balls/i);
});
