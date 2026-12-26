import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load .env from server/ or monorepo root if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

function intEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  port: intEnv('PORT', 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-live-dev-secret-change-me-in-prod',
  clientOrigin: process.env.CLIENT_ORIGIN || '*',
  databaseUrl: process.env.DATABASE_URL?.trim() || '',
  sqlitePath: process.env.SQLITE_PATH?.trim() || path.resolve(process.cwd(), 'data', 'krikbuzz.db'),
  redisUrl: process.env.REDIS_URL?.trim() || '',
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  groqApiKey: process.env.GROQ_API_KEY?.trim() || '',
  groqModel: process.env.GROQ_MODEL?.trim() || 'llama-3.1-8b-instant',
  openRouterApiKey: process.env.OPENROUTER_API_KEY?.trim() || '',
  openRouterModel: process.env.OPENROUTER_MODEL?.trim() || 'meta-llama/llama-3.3-70b-instruct:free',
  cricketApiKey: process.env.CRICKET_API_KEY?.trim() || '',
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY?.trim() || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY?.trim() || '',
  vapidSubject: process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@krikbuzz.live',
  simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
  simulatorIntervalMs: intEnv('SIMULATOR_INTERVAL_MS', 2500),
  demoOversPerInnings: intEnv('DEMO_OVERS_PER_INNINGS', 6),
  seedAdminEmail: (process.env.SEED_ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase(),
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || 'AdminPass123!',
  seedFanEmail: (process.env.SEED_FAN_EMAIL || 'fan@krikbuzz.live').toLowerCase(),
  seedFanPassword: process.env.SEED_FAN_PASSWORD || 'FanPass123!',
};
