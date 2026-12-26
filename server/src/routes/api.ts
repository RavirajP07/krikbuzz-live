import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { Database } from '../db/types.js';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { askTheMatch, getActiveLlmInfo, getAskCacheStats, moderateChatMessage } from '../services/ai.js';
import { fetchExternalLiveMatches } from '../services/liveCricketFeed.js';
import { hashPassword, signToken, toPublicUser, verifyPassword } from '../services/auth.js';
import type { EventBus } from '../services/bus.js';
import type { LiveMatchService } from '../services/matchEngine.js';
import type { PushNotificationService } from '../services/push.js';
import type { RateLimiter } from '../services/rateLimit.js';
import type { MatchWebSocketHub } from '../ws/hub.js';
import type { PredictionBucket } from '../types.js';

const signupSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]).optional(),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1).max(400),
});

const askSchema = z.object({
  question: z.string().trim().min(2).max(400),
});

const simulateSchema = z
  .object({
    action: z.enum(['ball', 'pause', 'resume', 'reset']).optional(),
    outcome: z
      .object({
        runsOffBat: z.number().int().min(0).max(6).optional(),
        extraType: z.enum(['none', 'wide', 'noball', 'bye', 'legbye']).optional(),
        extraRuns: z.number().int().min(0).max(5).optional(),
        isWicket: z.boolean().optional(),
        wicketType: z.string().max(40).optional(),
      })
      .optional(),
  })
  .optional();

const pushSubSchema = z.object({
  matchId: z.string().max(80).optional(),
  subscription: z.object({
    endpoint: z.string().url(),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  }),
});

export function createApiRouter(deps: {
  db: Database;
  bus: EventBus;
  hub: MatchWebSocketHub;
  rateLimiter: RateLimiter;
  matchService: LiveMatchService;
  push: PushNotificationService;
}): Router {
  const { db, bus, hub, rateLimiter, matchService, push } = deps;
  const router = Router();
  const paramId = (val: string | string[] | undefined): string =>
    Array.isArray(val) ? val[0] : (val ?? '');

  // ---------- Health ----------
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      db: db.kind,
      bus: bus.kind,
      instance: process.env.INSTANCE_ID || 'single',
      ai: {
        ...getActiveLlmInfo(),
        askCache: getAskCacheStats(),
      },
      replay: hub.getReplayStats(),
      timestamp: new Date().toISOString(),
    });
  });

  // Public AI telemetry endpoint (zero secrets exposed)
  router.get('/ai/status', (_req, res) => {
    res.json({
      ...getActiveLlmInfo(),
      askCache: getAskCacheStats(),
    });
  });

  // Optional real-world live matches feed (when CRICKET_API_KEY is configured)
  router.get('/live-matches', async (_req, res) => {
    const result = await fetchExternalLiveMatches();
    res.json(result);
  });

  // ---------- Auth (M1) ----------
  router.post('/auth/signup', async (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signup payload', details: parsed.error.flatten() });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await db.findUserByEmail(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Security: role is ALWAYS assigned server-side as 'fan' on public signup
    const user = await db.createUser({
      id: crypto.randomUUID(),
      email,
      name: parsed.data.name,
      role: 'fan',
      passwordHash: hashPassword(parsed.data.password),
    });

    const token = signToken(user);
    res.status(201).json({ token, user: toPublicUser(user) });
  });

  router.post('/auth/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid login payload' });
      return;
    }

    const user = await db.findUserByEmail(parsed.data.email.toLowerCase());
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signToken(user);
    res.json({ token, user: toPublicUser(user) });
  });

  router.get('/auth/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = await db.findUserById(req.user!.sub);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: toPublicUser(user) });
  });

  // ---------- Matches & Live Feed (M2) ----------
  router.get('/matches', async (_req, res) => {
    const matches = await db.listMatches();
    const enriched = await Promise.all(
      matches.map(async (m) => {
        const balls = await db.getCycleBalls(m.id, m.currentCycle);
        const state = await matchService.getScorecard(m.id);
        return {
          ...m,
          viewers: hub.getViewerCount(m.id),
          simulatorPaused: matchService.isPaused(m.id),
          ballCount: balls.length,
          scorecard: state?.scorecard ?? null,
        };
      }),
    );
    res.json({ matches: enriched });
  });

  router.get('/matches/:id', async (req, res) => {
    const state = await matchService.getScorecard(req.params.id);
    if (!state) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const summaries = await db.getInningsSummaries(req.params.id, state.match.currentCycle);
    res.json({
      match: state.match,
      scorecard: state.scorecard,
      viewers: hub.getViewerCount(req.params.id),
      simulatorPaused: matchService.isPaused(req.params.id),
      summaries,
    });
  });

  router.get('/matches/:id/balls', async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const rawSince = String(req.query.since ?? '0');
    const since = /^\d+$/.test(rawSince) ? Number.parseInt(rawSince, 10) : 0;
    const rawLimit = String(req.query.limit ?? '500');
    const limit = /^\d+$/.test(rawLimit)
      ? Math.min(1000, Math.max(1, Number.parseInt(rawLimit, 10)))
      : 500;

    const balls = await db.getBallsSince(req.params.id, since, limit);
    res.json({ balls });
  });

  router.get('/matches/:id/summaries', async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const summaries = await db.getInningsSummaries(req.params.id, match.currentCycle);
    res.json({ summaries });
  });

  // ---------- Predictions & Leaderboard (M4) ----------
  router.post(
    '/matches/:id/predictions',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const matchId = paramId(req.params.id);
      const parsed = predictionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid prediction. Expected { innings, over, bucket: "0-5" | "6-10" | "11+" }',
          details: parsed.error.flatten(),
        });
        return;
      }

      const state = await matchService.getScorecard(matchId);
      if (!state) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const innings: 1 | 2 = parsed.data.innings ?? state.scorecard.currentInnings;
      const { over, bucket } = parsed.data;

      if (over > state.match.oversPerInnings) {
        res.status(400).json({
          error: `Over must be between 1 and ${state.match.oversPerInnings}.`,
        });
        return;
      }

      // Lock rule enforced server-side: cannot predict an innings/over that has already started
      if (state.scorecard.status === 'completed') {
        res.status(409).json({ error: 'Predictions are closed — match is complete.' });
        return;
      }
      if (innings < state.scorecard.currentInnings) {
        res.status(409).json({ error: `Innings ${innings} is already complete.` });
        return;
      }
      const alreadyStarted = state.balls.some(
        (b) => b.innings === innings && b.over >= over,
      );
      if (alreadyStarted) {
        res.status(409).json({
          error: `Predictions for innings ${innings}, over ${over} are locked — the over has started.`,
        });
        return;
      }

      try {
        const prediction = await db.createPrediction({
          id: crypto.randomUUID(),
          matchId,
          cycle: state.match.currentCycle,
          userId: req.user!.sub,
          innings,
          over,
          bucket: bucket as PredictionBucket,
        });
        res.status(201).json({ prediction });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (/unique|constraint/i.test(msg)) {
          res.status(409).json({
            error: `You already submitted a prediction for innings ${innings}, over ${over}.`,
          });
          return;
        }
        throw err;
      }
    },
  );

  router.get(
    '/matches/:id/predictions/me',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const matchId = paramId(req.params.id);
      const match = await db.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const predictions = await db.getUserPredictions(
        matchId,
        match.currentCycle,
        req.user!.sub,
      );
      res.json({ predictions });
    },
  );

  router.get('/matches/:id/leaderboard', async (req, res) => {
    const matchId = paramId(req.params.id);
    const match = await db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const leaderboard = await db.getLeaderboard(matchId);
    res.json({ leaderboard });
  });

  // ---------- Fan Chat + Rate Limit + AI Moderation (M5) ----------
  router.get('/matches/:id/chat', async (req, res) => {
    const matchId = paramId(req.params.id);
    const match = await db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const messages = await db.getRecentChat(matchId, 60);
    res.json({ messages });
  });

  router.post(
    '/matches/:id/chat',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const matchId = paramId(req.params.id);
      const parsed = chatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Message text is required (1–400 chars).' });
        return;
      }

      const match = await db.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      // Enforce sliding-window rate limit: 5 messages per 10 seconds per user
      const rl = await rateLimiter.check(`chat:${req.user!.sub}`);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        res.status(429).json({
          error: 'Rate limit exceeded: max 5 messages per 10 seconds.',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
        return;
      }

      // AI + rule-based moderation -> HTTP 422 on abuse
      const moderation = await moderateChatMessage(parsed.data.text);
      if (!moderation.allowed) {
        res.status(422).json({
          error: 'Message blocked by AI moderation.',
          category: moderation.category,
          reason: moderation.reason,
        });
        return;
      }

      const message = await db.insertChatMessage({
        id: crypto.randomUUID(),
        matchId,
        userId: req.user!.sub,
        userName: req.user!.name,
        role: req.user!.role,
        text: parsed.data.text,
      });

      await bus.publish(matchId, {
        type: 'chat',
        matchId,
        message,
      });

      res.status(201).json({ message });
    },
  );

  // ---------- Ask the Match (M6b) ----------
  router.post('/matches/:id/ask', optionalAuth, async (req, res) => {
    const matchId = paramId(req.params.id);
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a question (2–400 chars).' });
      return;
    }

    const state = await matchService.getScorecard(matchId);
    if (!state) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const result = await askTheMatch(parsed.data.question, state.scorecard, state.balls);
    res.json(result);
  });

  // ---------- Simulator Control (Admin Only — M1) ----------
  router.post('/matches/:id/simulate', requireAdmin, async (req, res) => {
    const matchId = paramId(req.params.id);
    const match = await db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const parsed = simulateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid simulate payload', details: parsed.error.flatten() });
      return;
    }

    const action = parsed.data?.action ?? 'ball';
    if (action === 'pause') {
      matchService.pause(matchId);
      res.json({ ok: true, action: 'pause', simulatorPaused: true });
      return;
    }
    if (action === 'resume') {
      matchService.resume(matchId);
      res.json({ ok: true, action: 'resume', simulatorPaused: false });
      return;
    }
    if (action === 'reset') {
      const reset = await matchService.resetCycle(matchId);
      res.json({ ok: true, action: 'reset', cycle: reset.match.currentCycle, scorecard: reset.scorecard });
      return;
    }

    const step = await matchService.tick(matchId, parsed.data?.outcome);
    if (!step) {
      res.json({ ok: true, skipped: true, reason: 'Simulator busy or match resetting' });
      return;
    }

    res.json({
      ok: true,
      action: 'ball',
      ball: step.ball,
      scorecard: step.scorecard,
    });
  });

  // ---------- Web Push Notifications (Bonus) ----------
  router.get('/push/vapid-public-key', (_req, res) => {
    res.json({ publicKey: push.getPublicKey() });
  });

  router.post('/push/subscribe', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = pushSubSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid push subscription' });
      return;
    }
    await db.upsertPushSubscription({
      endpoint: parsed.data.subscription.endpoint,
      p256dh: parsed.data.subscription.keys.p256dh,
      auth: parsed.data.subscription.keys.auth,
      userId: req.user?.sub ?? null,
      matchId: parsed.data.matchId ?? 'demo',
    });
    res.status(201).json({ ok: true });
  });

  router.delete('/push/unsubscribe', async (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    if (!endpoint) {
      res.status(400).json({ error: 'endpoint required' });
      return;
    }
    await db.deletePushSubscription(endpoint);
    res.json({ ok: true });
  });

  return router;
}
