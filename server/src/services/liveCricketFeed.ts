import { config } from '../config.js';

export interface ExternalLiveMatch {
  id: string;
  name: string;
  matchType: string;
  status: string;
  venue: string;
  teams: string[];
  score: Array<{ r: number; w: number; o: number; inning: string }>;
}

let cachedMatches: { fetchedAt: number; data: ExternalLiveMatch[] } | null = null;
const CACHE_TTL_MS = 60_000;

/**
 * Optional adapter for real-world live cricket matches via CricketData.org (CricAPI).
 * Cached for 60s to respect free-tier quotas. Never replaces the always-live `demo` match.
 */
export async function fetchExternalLiveMatches(): Promise<{
  configured: boolean;
  matches: ExternalLiveMatch[];
}> {
  if (!config.cricketApiKey) {
    return { configured: false, matches: [] };
  }

  if (cachedMatches && Date.now() - cachedMatches.fetchedAt < CACHE_TTL_MS) {
    return { configured: true, matches: cachedMatches.data };
  }

  try {
    const url = `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(config.cricketApiKey)}&offset=0`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      return { configured: true, matches: cachedMatches?.data ?? [] };
    }
    const json = (await res.json()) as {
      data?: Array<{
        id: string;
        name: string;
        matchType?: string;
        status?: string;
        venue?: string;
        teams?: string[];
        score?: Array<{ r: number; w: number; o: number; inning: string }>;
      }>;
    };

    const matches: ExternalLiveMatch[] = (json.data ?? []).slice(0, 6).map((m) => ({
      id: m.id,
      name: m.name,
      matchType: m.matchType || 't20',
      status: m.status || 'Live',
      venue: m.venue || '',
      teams: m.teams || [],
      score: m.score || [],
    }));

    cachedMatches = { fetchedAt: Date.now(), data: matches };
    return { configured: true, matches };
  } catch {
    return { configured: true, matches: cachedMatches?.data ?? [] };
  }
}
