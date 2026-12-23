import type {
  BallItem,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchInfo,
  MatchScorecard,
  PredictionBucket,
  PredictionItem,
  PublicUser,
} from './types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const CACHE_PREFIX = 'krikbuzz_offline_cache_';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function getStoredAuth(): { token: string | null; user: PublicUser | null } {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    return { token, user: rawUser ? (JSON.parse(rawUser) as PublicUser) : null };
  } catch {
    return { token: null, user: null };
  }
}

export function saveAuth(token: string, user: PublicUser): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function saveOfflineSnapshot(
  matchId: string,
  payload: { match: MatchInfo; scorecard: MatchScorecard; balls: BallItem[]; savedAt: string },
): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${matchId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadOfflineSnapshot(
  matchId: string,
): { match: MatchInfo; scorecard: MatchScorecard; balls: BallItem[]; savedAt: string } | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function request<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.reason || data.error || `Request failed (${res.status})`),
      data,
    );
  }
  return data as T;
}

export const api = {
  signup: (payload: { name: string; email: string; password: string }) =>
    request<{ token: string; user: PublicUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMatch: (matchId: string) =>
    request<{
      match: MatchInfo;
      scorecard: MatchScorecard;
      viewers: number;
      simulatorPaused: boolean;
      summaries: InningsSummary[];
    }>(`/api/matches/${matchId}`),

  getBallsSince: (matchId: string, since: number) =>
    request<{ balls: BallItem[] }>(`/api/matches/${matchId}/balls?since=${since}`),

  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${matchId}/leaderboard`),

  getMyPredictions: (matchId: string, token: string) =>
    request<{ predictions: PredictionItem[] }>(
      `/api/matches/${matchId}/predictions/me`,
      {},
      token,
    ),

  submitPrediction: (
    matchId: string,
    payload: { innings: 1 | 2; over: number; bucket: PredictionBucket },
    token: string,
  ) =>
    request<{ prediction: PredictionItem }>(
      `/api/matches/${matchId}/predictions`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${matchId}/chat`),

  sendChat: (matchId: string, text: string, token: string) =>
    request<{ message: ChatMessage }>(
      `/api/matches/${matchId}/chat`,
      { method: 'POST', body: JSON.stringify({ text }) },
      token,
    ),

  askMatch: (matchId: string, question: string, token?: string | null) =>
    request<{
      answer: string;
      grounded: boolean;
      aiGenerated: boolean;
      sourceSnapshot: { score: string; overs: string; seq: number };
    }>(
      `/api/matches/${matchId}/ask`,
      { method: 'POST', body: JSON.stringify({ question }) },
      token,
    ),

  simulate: (
    matchId: string,
    payload: { action?: 'ball' | 'pause' | 'resume' | 'reset'; outcome?: Record<string, unknown> },
    token: string,
  ) =>
    request<{ ok: boolean; simulatorPaused?: boolean; cycle?: number }>(
      `/api/matches/${matchId}/simulate`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  getVapidKey: () => request<{ publicKey: string }>('/api/push/vapid-public-key'),

  subscribePush: (matchId: string, subscription: PushSubscriptionJSON, token?: string | null) =>
    request<{ ok: boolean }>(
      '/api/push/subscribe',
      { method: 'POST', body: JSON.stringify({ matchId, subscription }) },
      token,
    ),
};
