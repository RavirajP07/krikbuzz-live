import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { config } from './config.js';
import { createDatabase } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { createApiRouter } from './routes/api.js';
import { getActiveLlmInfo } from './services/ai.js';
import { createEventBus } from './services/bus.js';
import { LiveMatchService } from './services/matchEngine.js';
import { PushNotificationService } from './services/push.js';
import { createChatRateLimiter } from './services/rateLimit.js';
import { MatchWebSocketHub } from './ws/hub.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function bootstrap() {
  const db = await createDatabase();
  await seedDatabase(db);

  const bus = createEventBus();
  const rateLimiter = createChatRateLimiter();
  const push = new PushNotificationService(db);

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: config.clientOrigin === '*' ? true : config.clientOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const hub = new MatchWebSocketHub(server, db, bus);
  const matchService = new LiveMatchService(db, bus, push);

  // REST API routes
  app.use('/api', createApiRouter({ db, bus, hub, rateLimiter, matchService, push }));

  // Serve built React PWA from a single origin in production
  const candidateDistPaths = [
    path.resolve(__dirname, '../../client/dist'),
    path.resolve(process.cwd(), '../client/dist'),
    path.resolve(process.cwd(), 'client/dist'),
  ];
  const clientDist = candidateDistPaths.find((p) => fs.existsSync(path.join(p, 'index.html')));

  if (clientDist) {
    app.use(
      express.static(clientDist, {
        maxAge: '1h',
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );

    // SPA fallback for non-API/WS routes
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Krikbuzz Live API',
        status: 'ok',
        ws: '/ws?matchId=demo&since=0',
      });
    });
  }

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] Unhandled error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Start always-live demo simulator (only on primary instance or when enabled)
  if (config.simulatorEnabled) {
    // Seed initial opening balls if demo match has never started so first visitor immediately sees live cricket
    const existingBalls = await db.getBallsSince('demo', 0, 1);
    if (existingBalls.length === 0) {
      for (let i = 0; i < 6; i++) {
        await matchService.tick('demo');
      }
    }
    matchService.backfillMissingCommentary('demo').catch(() => {});
    matchService.startAutoSimulator('demo');
  }

  server.listen(config.port, '0.0.0.0', () => {
    const llm = getActiveLlmInfo();
    console.log(
      `[krikbuzz-live] Listening on http://0.0.0.0:${config.port} (ws: /ws?matchId=demo&since=0, db: ${db.kind}, bus: ${bus.kind}, ai: ${llm.provider}:${llm.model})`,
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`[krikbuzz-live] Received ${signal}, shutting down gracefully...`);
    matchService.stopAll();
    await Promise.allSettled([hub.close(), bus.close(), rateLimiter.close(), db.close()]);
    server.close(() => process.exit(0));
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('[krikbuzz-live] Fatal startup error:', err);
  process.exit(1);
});
