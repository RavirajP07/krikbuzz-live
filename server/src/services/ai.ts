import crypto from 'node:crypto';
import { config } from '../config.js';
import type {
  BallRecord,
  InningsScorecard,
  InningsSummaryRecord,
  MatchScorecard,
} from '../types.js';

interface GeminiPart {
  text?: string;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
}

interface OpenAiCompatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

let cachedWorkingGeminiModel: string | null = null;
const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.0-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];
const unavailableGeminiModels = new Set<string>();

let cachedWorkingGroqModel: string | null = null;
// Put ultra-fast non-reasoning llama-3.1-8b-instant first so small commentary/mod prompts
// never waste tokens inside internal reasoning traces!
const GROQ_FALLBACK_MODELS = [
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'llama-3.3-70b-versatile',
];
const unavailableGroqModels = new Set<string>();
const rateLimitedUntil = new Map<string, number>();

const aiTelemetry = {
  llmAttempts: 0,
  llmSuccesses: 0,
  llmFallbacks: 0,
  askCacheHits: 0,
  moderationBlocks: 0,
  lastSuccessAt: null as string | null,
  lastError: null as string | null,
};

export function getActiveLlmInfo(): {
  provider: 'gemini' | 'groq' | 'openrouter' | 'fallback';
  model: string;
  configured: boolean;
  telemetry: typeof aiTelemetry;
  rateLimitedModels: string[];
} {
  const now = Date.now();
  const rateLimitedModels = Array.from(rateLimitedUntil.entries())
    .filter(([, until]) => until > now)
    .map(([m]) => m);

  if (config.geminiApiKey) {
    return {
      provider: 'gemini',
      model: cachedWorkingGeminiModel || config.geminiModel,
      configured: true,
      telemetry: { ...aiTelemetry },
      rateLimitedModels,
    };
  }
  if (config.groqApiKey) {
    return {
      provider: 'groq',
      model: cachedWorkingGroqModel || config.groqModel,
      configured: true,
      telemetry: { ...aiTelemetry },
      rateLimitedModels,
    };
  }
  if (config.openRouterApiKey) {
    return {
      provider: 'openrouter',
      model: config.openRouterModel,
      configured: true,
      telemetry: { ...aiTelemetry },
      rateLimitedModels,
    };
  }
  return {
    provider: 'fallback',
    model: 'grounded-fallback',
    configured: false,
    telemetry: { ...aiTelemetry },
    rateLimitedModels,
  };
}

/**
 * Calls an OpenAI-compatible chat completions endpoint (Groq / OpenRouter) with timeout.
 */
async function callOpenAiCompat(
  url: string,
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  options: { temperature?: number; maxOutputTokens?: number; jsonMode?: boolean; timeoutMs?: number },
): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 6000);

  const isReasoningModel = /gpt-oss|qwen3/i.test(model);
  const maxTokens = isReasoningModel
    ? Math.max(450, options.maxOutputTokens ?? 250)
    : (options.maxOutputTokens ?? 250);

  try {
    aiTelemetry.llmAttempts += 1;
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userPrompt },
      ],
      temperature: options.temperature ?? 0.3,
      max_tokens: maxTokens,
      ...(isReasoningModel ? { reasoning_effort: 'low' } : {}),
      ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errSnippet = (await res.text().catch(() => '')).slice(0, 180);
      aiTelemetry.lastError = `${model} HTTP ${res.status}: ${errSnippet}`;
      console.warn(`[ai] ${model} HTTP ${res.status}: ${errSnippet}`);
      if (res.status === 404 || /model_not_found/i.test(errSnippet)) {
        unavailableGroqModels.add(model);
      } else if (res.status === 429) {
        rateLimitedUntil.set(model, Date.now() + 30_000);
      }
      return null;
    }
    const data = (await res.json()) as OpenAiCompatResponse;
    const text = data.choices?.[0]?.message?.content?.trim() || null;
    if (text) {
      aiTelemetry.llmSuccesses += 1;
      aiTelemetry.lastSuccessAt = new Date().toISOString();
      aiTelemetry.lastError = null;
    }
    return text;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    aiTelemetry.lastError = `${model}: ${msg}`;
    console.warn(`[ai] ${model} request error:`, msg);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Unified multi-provider LLM caller: tries Gemini -> Groq -> OpenRouter in order
 * and returns null if none are configured or reachable so grounded fallbacks run seamlessly.
 */
async function callGemini(
  systemInstruction: string,
  userPrompt: string,
  options: { temperature?: number; maxOutputTokens?: number; jsonMode?: boolean; timeoutMs?: number } = {},
): Promise<string | null> {
  if (config.geminiApiKey) {
    const geminiCandidates = Array.from(
      new Set([
        ...(cachedWorkingGeminiModel ? [cachedWorkingGeminiModel] : []),
        ...GEMINI_FALLBACK_MODELS,
        config.geminiModel,
      ]),
    ).filter((m) => !unavailableGeminiModels.has(m));

    for (const model of geminiCandidates) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 6000);

      try {
        aiTelemetry.llmAttempts += 1;
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
        const body: Record<string, unknown> = {
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: options.temperature ?? 0.3,
            maxOutputTokens: options.maxOutputTokens ?? 250,
            ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
          },
        };

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (res.ok) {
          const data = (await res.json()) as GeminiResponse;
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (text) {
            cachedWorkingGeminiModel = model;
            aiTelemetry.llmSuccesses += 1;
            aiTelemetry.lastSuccessAt = new Date().toISOString();
            aiTelemetry.lastError = null;
            return text;
          }
        } else {
          const errSnippet = (await res.text().catch(() => '')).slice(0, 180);
          aiTelemetry.lastError = `${model} HTTP ${res.status}: ${errSnippet}`;
          console.warn(`[ai] ${model} HTTP ${res.status}: ${errSnippet}`);
          if (res.status === 404 || /no longer available|not found/i.test(errSnippet)) {
            unavailableGeminiModels.add(model);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        aiTelemetry.lastError = `${model}: ${msg}`;
        console.warn(`[ai] ${model} request error:`, msg);
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  if (config.groqApiKey) {
    const now = Date.now();
    const candidates = Array.from(
      new Set([
        ...(cachedWorkingGroqModel ? [cachedWorkingGroqModel] : []),
        config.groqModel,
        ...GROQ_FALLBACK_MODELS,
      ]),
    ).filter((m) => !unavailableGroqModels.has(m) && (rateLimitedUntil.get(m) ?? 0) <= now);

    for (const model of candidates) {
      const text = await callOpenAiCompat(
        'https://api.groq.com/openai/v1/chat/completions',
        config.groqApiKey,
        model,
        systemInstruction,
        userPrompt,
        options,
      );
      if (text) {
        cachedWorkingGroqModel = model;
        return text;
      }
    }
  }

  if (config.openRouterApiKey) {
    const text = await callOpenAiCompat(
      'https://openrouter.ai/api/v1/chat/completions',
      config.openRouterApiKey,
      config.openRouterModel,
      systemInstruction,
      userPrompt,
      options,
    );
    if (text) return text;
  }

  return null;
}

// ---------- M6(a): Non-blocking ball commentary ----------

export function buildFallbackCommentary(ball: BallRecord, scoreLine: string): string {
  const ov = ball.isLegal ? `${ball.over - 1}.${ball.ballInOver}` : `${ball.over - 1}.x`;
  if (ball.isWicket) {
    return `OUT! ${ball.dismissedBatter || ball.batter} departs (${ball.wicketType || 'out'}) off ${ball.bowler}. ${ball.battingTeam} ${scoreLine} (${ov} ov).`;
  }
  if (ball.extraType === 'wide') {
    return `Wide ball from ${ball.bowler}, ${ball.extraRuns} extra run added. ${ball.battingTeam} move to ${scoreLine}.`;
  }
  if (ball.extraType === 'noball') {
    return `No-ball by ${ball.bowler}! Free hit coming up; ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} added (${scoreLine}).`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return `${ball.extraRuns} ${ball.extraType === 'bye' ? 'bye' : 'leg-bye'} taken off ${ball.bowler}. Score ${scoreLine}.`;
  }
  if (ball.runsOffBat === 6) {
    return `SIX! ${ball.batter} launches ${ball.bowler} cleanly over the rope! ${ball.battingTeam} ${scoreLine}.`;
  }
  if (ball.runsOffBat === 4) {
    return `FOUR! Crisp stroke from ${ball.batter} off ${ball.bowler} to the boundary. ${ball.battingTeam} ${scoreLine}.`;
  }
  if (ball.runsOffBat === 0) {
    return `Dot ball — tight line from ${ball.bowler} to ${ball.batter}. ${ball.battingTeam} ${scoreLine}.`;
  }
  return `${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} worked away by ${ball.batter} off ${ball.bowler}. ${ball.battingTeam} ${scoreLine}.`;
}

export async function generateBallCommentary(
  ball: BallRecord,
  scorecard: MatchScorecard,
): Promise<{ commentary: string; aiGenerated: boolean }> {
  // Always read the innings that this ball actually belongs to (prevents 0/0 on innings-break rollover)
  const ballInnings =
    ball.innings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;
  const scoreLine = `${ballInnings.runs}/${ballInnings.wickets}`;

  // Spend LLM quota on high-impact deliveries (wickets, 4s, 6s, end-of-over) so Ask & Moderation always have headroom
  const isKeyDelivery =
    ball.isWicket || ball.runsOffBat >= 4 || (ball.isLegal && ball.ballInOver === 6);
  if (!isKeyDelivery) {
    return { commentary: buildFallbackCommentary(ball, scoreLine), aiGenerated: false };
  }
  const ballFacts = {
    over: ball.isLegal ? `${ball.over - 1}.${ball.ballInOver}` : `${ball.over - 1}.x (extra)`,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    batter: ball.batter,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    scoreAfterBall: `${scoreLine} in ${ballInnings.overs} overs`,
  };

  const aiText = await callGemini(
    'You are a concise, energetic live cricket commentator. Write EXACTLY ONE short sentence (max 22 words) describing ONLY the delivery given in the JSON. NEVER invent fielders, shot locations not given, speeds, records, crowd details, or past matches.',
    `Ball data JSON:\n${JSON.stringify(ballFacts)}`,
    { temperature: 0.45, maxOutputTokens: 70, timeoutMs: 4500 },
  );

  if (aiText && aiText.length <= 220) {
    return { commentary: aiText.replace(/^["']|["']$/g, '').trim(), aiGenerated: true };
  }

  return { commentary: buildFallbackCommentary(ball, scoreLine), aiGenerated: false };
}

// ---------- M5: Chat moderation (HTTP 422 on abuse) ----------

export interface ModerationResult {
  allowed: boolean;
  reason: string;
  category: string;
}

const SEVERE_ABUSE_PATTERNS: Array<{ re: RegExp; category: string; reason: string }> = [
  {
    re: /\b(kill yourself|kys|go die|i will kill you|murder you|bomb threat|rape)\b/i,
    category: 'threat_or_self_harm',
    reason: 'Violent threat or self-harm language is not allowed.',
  },
  {
    re: /\b(nigger|faggot|retard|chutiya|madarchod|behenchod|bhosdike|mc\s*bc|motherfucker|asshole|bastard|bitch|slut|whore|fuck\s+you|fucker|fucking\s+idiot|dickhead|cunt)\b/i,
    category: 'harassment_or_profanity',
    reason: 'Abusive language or profanity is not allowed in fan chat.',
  },
  {
    re: /\b(idiot|moron|stupid\s+loser|dumbass|scumbag|trash\s+player\s+die)\b/i,
    category: 'harassment',
    reason: 'Personal attacks or harassment are not allowed in fan chat.',
  },
  {
    re: /\b(buy\s+crypto|free\s+money|click\s+here\s+http|guaranteed\s+profit|betting\s+tip|match\s+fixed\s+dm)\b/i,
    category: 'spam',
    reason: 'Promotional spam or betting solicitation is blocked.',
  },
];

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  // Fast deterministic pre-filter catches explicit abuse in <1ms even offline
  for (const rule of SEVERE_ABUSE_PATTERNS) {
    if (rule.re.test(text)) {
      aiTelemetry.moderationBlocks += 1;
      return { allowed: false, category: rule.category, reason: rule.reason };
    }
  }

  // LLM nuanced moderation when Gemini API key is configured
  const raw = await callGemini(
    'You are a strict live sports fan chat moderator. Classify whether the user message is safe to post. Block hate speech, slurs, harassment, threats, explicit sexual content, abusive profanity (including Hindi/Hinglish abuse), self-harm, or spam/scams. Allow normal sports banter, cheering, cricket criticism ("bad shot", "poor bowling"), and emojis. Respond with strict JSON ONLY: {"allowed": boolean, "category": string, "reason": string}.',
    `Message: ${JSON.stringify(text)}`,
    { temperature: 0, maxOutputTokens: 90, jsonMode: true, timeoutMs: 3500 },
  );

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<ModerationResult>;
      if (typeof parsed.allowed === 'boolean') {
        return {
          allowed: parsed.allowed,
          category: parsed.category || (parsed.allowed ? 'clean' : 'abuse'),
          reason: parsed.reason || (parsed.allowed ? '' : 'Message flagged by AI moderation.'),
        };
      }
    } catch {
      // Ignore malformed JSON and allow non-pre-filtered text
    }
  }

  return { allowed: true, category: 'clean', reason: '' };
}

// ---------- M6(b): Grounded "Ask the match" with anti-hallucination guard ----------

const OUT_OF_SCOPE_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(weather|temperature|rain|humidity|forecast|wind speed|pitch report)\b/i,
    reason: 'I do not have live weather or pitch condition data stored for this match.',
  },
  {
    re: /\b(ticket|price|salary|net worth|wife|girlfriend|age|birthday|height|instagram|twitter|career|world cup|ipl|test match|2011|2023|2024|history|last year|next match|tomorrow|umpire|referee|stadium capacity|crowd size|attendance|odds|betting|dream11)\b/i,
    reason: 'I can only answer questions using the live match data recorded in this match centre.',
  },
  {
    re: /\b(who will win|predict the winner|guarantee|toss winner|won the toss|coin flip)\b/i,
    reason: 'I cannot confirm or invent facts like toss results or future match outcomes that are not stored in the match data.',
  },
];

function buildStructuredMatchContext(scorecard: MatchScorecard, recentBalls: BallRecord[]) {
  const summarizeInnings = (inn: InningsScorecard | null) => {
    if (!inn) return null;
    return {
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      score: `${inn.runs}/${inn.wickets}`,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: inn.extras,
      completed: inn.completed,
      batters: inn.batters.map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        status: b.out ? b.dismissal || 'out' : 'not out',
      })),
      bowlers: inn.bowlers.map((bw) => ({
        name: bw.name,
        overs: bw.overs,
        runs: bw.runs,
        wickets: bw.wickets,
        economy: bw.economy,
        wides: bw.wides,
        noballs: bw.noballs,
      })),
      overByOver: inn.overSummaries.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
        completed: o.completed,
      })),
      fallOfWickets: inn.fallOfWickets,
    };
  };

  return {
    status: scorecard.status,
    currentInnings: scorecard.currentInnings,
    battingTeam: scorecard.battingTeam,
    bowlingTeam: scorecard.bowlingTeam,
    score: `${scorecard.runs}/${scorecard.wickets}`,
    overs: scorecard.overs,
    oversPerInnings: scorecard.oversPerInnings,
    runRate: scorecard.runRate,
    target: scorecard.target,
    runsNeeded: scorecard.runsNeeded,
    ballsRemaining: scorecard.ballsRemaining,
    requiredRunRate: scorecard.requiredRunRate,
    result: scorecard.resultText,
    striker: scorecard.striker,
    nonStriker: scorecard.nonStriker,
    currentBowler: scorecard.currentBowler,
    innings1: summarizeInnings(scorecard.innings1),
    innings2: summarizeInnings(scorecard.innings2),
    last5Balls: recentBalls.slice(-5).map((b) => ({
      seq: b.seq,
      over: b.isLegal ? `${b.over - 1}.${b.ballInOver}` : `${b.over - 1}.x`,
      batter: b.batter,
      bowler: b.bowler,
      outcome: b.label,
      totalRuns: b.totalRuns,
      isWicket: b.isWicket,
    })),
  };
}

/** Deterministic exact-stats responder used both offline and as a verification fallback. */
export function answerFromFacts(
  question: string,
  scorecard: MatchScorecard,
  recentBalls: BallRecord[],
): { answer: string; grounded: boolean } {
  const q = question.toLowerCase();

  for (const rule of OUT_OF_SCOPE_PATTERNS) {
    if (rule.re.test(q)) {
      return {
        answer: `${rule.reason} Ask me about the current score, top scorer, best bowler, extras, run rate, wickets, or recent balls.`,
        grounded: true,
      };
    }
  }

  const allBatters = [
    ...scorecard.innings1.batters.map((b) => ({ ...b, team: scorecard.innings1.battingTeam })),
    ...(scorecard.innings2
      ? scorecard.innings2.batters.map((b) => ({ ...b, team: scorecard.innings2!.battingTeam }))
      : []),
  ];
  const allBowlers = [
    ...scorecard.innings1.bowlers.map((b) => ({ ...b, team: scorecard.innings1.bowlingTeam })),
    ...(scorecard.innings2
      ? scorecard.innings2.bowlers.map((b) => ({ ...b, team: scorecard.innings2!.bowlingTeam }))
      : []),
  ];

  if (scorecard.innings1.legalBalls === 0 && scorecard.innings1.runs === 0) {
    return {
      answer: 'No deliveries have been bowled yet in the current match cycle. Check back in a few seconds!',
      grounded: true,
    };
  }

  // Player-specific batter/bowler lookup (e.g. "How many runs did Rohan Gill score?")
  const matchedBatter = allBatters.find((b) => {
    const full = b.name.toLowerCase();
    const parts = full.split(' ');
    const last = parts[parts.length - 1];
    return q.includes(full) || (last.length >= 4 && new RegExp(`\\b${last}\\b`).test(q));
  });
  if (matchedBatter && !/\b(bowler|wicket|economy|overs bowled|conceded)\b/.test(q)) {
    const statusText = matchedBatter.out
      ? matchedBatter.dismissal || 'out'
      : 'not out';
    return {
      answer: `${matchedBatter.name} (${matchedBatter.team}): ${matchedBatter.runs} run${matchedBatter.runs === 1 ? '' : 's'} off ${matchedBatter.balls} ball${matchedBatter.balls === 1 ? '' : 's'} (${matchedBatter.fours} four${matchedBatter.fours === 1 ? '' : 's'}, ${matchedBatter.sixes} six${matchedBatter.sixes === 1 ? '' : 'es'}, SR ${matchedBatter.strikeRate}, ${statusText}).`,
      grounded: true,
    };
  }

  const matchedBowler = allBowlers.find((bw) => {
    const full = bw.name.toLowerCase();
    const parts = full.split(' ');
    const last = parts[parts.length - 1];
    return q.includes(full) || (last.length >= 4 && new RegExp(`\\b${last}\\b`).test(q));
  });
  if (matchedBowler) {
    return {
      answer: `${matchedBowler.name} (${matchedBowler.team}) bowling figures: ${matchedBowler.wickets}/${matchedBowler.runs} in ${matchedBowler.overs} overs (economy ${matchedBowler.economy}, ${matchedBowler.wides}w, ${matchedBowler.noballs}nb).`,
      grounded: true,
    };
  }

  // Highest-scoring / biggest over lookup
  if (/\b(biggest over|most expensive over|highest over|best over|worst over)\b/.test(q)) {
    const activeInn = scorecard.currentInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;
    const best = [...activeInn.overSummaries].sort((a, b) => b.runs - a.runs)[0];
    if (best) {
      return {
        answer: `The biggest over in innings ${activeInn.innings} (${activeInn.battingTeam}) is over ${best.over} with ${best.runs} run${best.runs === 1 ? '' : 's'} and ${best.wickets} wicket${best.wickets === 1 ? '' : 's'} (${best.balls.join(' ')}).`,
        grounded: true,
      };
    }
  }

  // Active partnership lookup
  if (/\b(partnership|stand)\b/.test(q)) {
    const innBalls = recentBalls
      .filter((b) => b.innings === scorecard.currentInnings)
      .sort((a, b) => a.seq - b.seq);
    let startIdx = 0;
    for (let i = innBalls.length - 1; i >= 0; i--) {
      if (innBalls[i].isWicket) {
        startIdx = i + 1;
        break;
      }
    }
    const pBalls = innBalls.slice(startIdx);
    const pRuns = pBalls.reduce((s, b) => s + b.totalRuns, 0);
    const pLegal = pBalls.filter((b) => b.isLegal).length;
    return {
      answer: `The current partnership for ${scorecard.battingTeam} is ${pRuns} run${pRuns === 1 ? '' : 's'} from ${pLegal} legal ball${pLegal === 1 ? '' : 's'}${scorecard.striker && scorecard.nonStriker ? ` (${scorecard.striker.name} & ${scorecard.nonStriker.name})` : ''}.`,
      grounded: true,
    };
  }

  if (/\b(top scorer|highest scorer|most runs|leading scorer|orange cap|best batter|best batsman)\b/.test(q)) {
    const sorted = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
    const top = sorted[0];
    if (!top) {
      return { answer: 'No batter stats are available yet.', grounded: true };
    }
    return {
      answer: `The top scorer is ${top.name} (${top.team}) with ${top.runs} run${top.runs === 1 ? '' : 's'} off ${top.balls} ball${top.balls === 1 ? '' : 's'} (${top.fours} four${top.fours === 1 ? '' : 's'}, ${top.sixes} six${top.sixes === 1 ? '' : 'es'}, SR ${top.strikeRate}).`,
      grounded: true,
    };
  }

  if (/\b(best bowler|most wickets|leading wicket|top bowler|purple cap|highest wicket)\b/.test(q)) {
    const sorted = [...allBowlers].sort(
      (a, b) => b.wickets - a.wickets || a.runs - b.runs || a.economy - b.economy,
    );
    const top = sorted[0];
    if (!top) {
      return { answer: 'No bowling stats are available yet.', grounded: true };
    }
    return {
      answer: `The leading bowler is ${top.name} (${top.team}) with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} runs in ${top.overs} overs (economy ${top.economy}).`,
      grounded: true,
    };
  }

  if (/\b(six|sixes|6s|four|fours|4s|boundar)\b/.test(q)) {
    const totalFours = allBatters.reduce((s, b) => s + b.fours, 0);
    const totalSixes = allBatters.reduce((s, b) => s + b.sixes, 0);
    const topHit = [...allBatters].sort((a, b) => b.sixes + b.fours - (a.sixes + a.fours))[0];
    return {
      answer: `So far in this match there have been ${totalFours} fours and ${totalSixes} sixes${topHit ? `, with ${topHit.name} hitting the most boundaries (${topHit.fours}x4, ${topHit.sixes}x6)` : ''}.`,
      grounded: true,
    };
  }

  if (/\b(extra|extras|wide|wides|no ball|noball|bye|leg bye)\b/.test(q)) {
    const activeInn = scorecard.currentInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;
    const e = activeInn.extras;
    return {
      answer: `In innings ${activeInn.innings} (${activeInn.battingTeam}), extras total ${e.total}: ${e.wides} wides, ${e.noballs} no-balls, ${e.byes} byes, and ${e.legbyes} leg-byes.`,
      grounded: true,
    };
  }

  if (/\b(last ball|previous ball|latest ball|recent ball|what just happened)\b/.test(q)) {
    const last = recentBalls[recentBalls.length - 1];
    if (!last) return { answer: 'No recent deliveries recorded yet.', grounded: true };
    const ov = last.isLegal ? `${last.over - 1}.${last.ballInOver}` : `${last.over - 1}.x`;
    return {
      answer: `Last ball (${ov} ov, #${last.seq}): ${last.bowler} to ${last.batter} — ${last.label}${last.isWicket ? ` (${last.wicketType || 'wicket'})` : ''}. Score is ${scorecard.battingTeam} ${scorecard.runs}/${scorecard.wickets}.`,
      grounded: true,
    };
  }

  if (/\b(target|need|chase|required|rrr|win)\b/.test(q)) {
    if (scorecard.target !== null && scorecard.runsNeeded !== null && scorecard.ballsRemaining !== null) {
      return {
        answer: scorecard.status === 'completed' && scorecard.resultText
          ? `${scorecard.resultText}. Target was ${scorecard.target}.`
          : `${scorecard.battingTeam} need ${scorecard.runsNeeded} more run${scorecard.runsNeeded === 1 ? '' : 's'} from ${scorecard.ballsRemaining} ball${scorecard.ballsRemaining === 1 ? '' : 's'} to chase ${scorecard.target} (RRR ${scorecard.requiredRunRate ?? 0}).`,
        grounded: true,
      };
    }
    return {
      answer: `This is still the 1st innings (${scorecard.battingTeam} ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} ov), so no chase target has been set yet.`,
      grounded: true,
    };
  }

  if (/\b(run rate|crr|rate)\b/.test(q)) {
    return {
      answer: `${scorecard.battingTeam}'s current run rate is ${scorecard.runRate} (${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs)${scorecard.requiredRunRate !== null ? `, with a required run rate of ${scorecard.requiredRunRate}` : ''}.`,
      grounded: true,
    };
  }

  if (/\b(wicket|fall of wicket|fow|who is out|dismissed)\b/.test(q)) {
    const activeInn = scorecard.currentInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;
    if (activeInn.fallOfWickets.length === 0) {
      return {
        answer: `No wickets have fallen in innings ${activeInn.innings} (${activeInn.battingTeam} ${activeInn.runs}/0 in ${activeInn.overs} ov).`,
        grounded: true,
      };
    }
    const list = activeInn.fallOfWickets
      .map((f) => `${f.batter} at ${f.runs}/${f.wicket} (${f.overs})`)
      .join('; ');
    return {
      answer: `Wickets in innings ${activeInn.innings} (${activeInn.wickets} total): ${list}.`,
      grounded: true,
    };
  }

  if (/\b(score|status|summary|how is|overs|batting|crea?se|striker|bowler)\b/.test(q)) {
    const batterText = scorecard.striker
      ? ` At the crease: ${scorecard.striker.name} (${scorecard.striker.runs} off ${scorecard.striker.balls})${scorecard.nonStriker ? ` and ${scorecard.nonStriker.name} (${scorecard.nonStriker.runs} off ${scorecard.nonStriker.balls})` : ''}.`
      : '';
    return {
      answer: `${scorecard.battingTeam} are ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs}/${scorecard.oversPerInnings} overs (RR ${scorecard.runRate}).${batterText}${scorecard.resultText ? ` Result: ${scorecard.resultText}.` : ''}`,
      grounded: true,
    };
  }

  // Honest refusal for anything outside our match stats
  return {
    answer: `I cannot answer that from the live match data alone. Right now ${scorecard.battingTeam} are ${scorecard.runs}/${scorecard.wickets} (${scorecard.overs} ov). Try asking about the top scorer, best bowler, extras, run rate, wickets, boundaries, or last ball.`,
    grounded: true,
  };
}

/**
 * Verifies every standalone multi-digit number mentioned in an LLM answer actually appears
 * in the authoritative match JSON context, preventing invented stats!
 */
function numbersAreGrounded(answer: string, contextJson: string): boolean {
  const numsInContext = new Set<string>(contextJson.match(/\d+(?:\.\d+)?/g) ?? []);
  // Allow common tiny structural integers (0,1,2,3,4,6,10)
  for (const small of ['0', '1', '2', '3', '4', '5', '6']) numsInContext.add(small);

  const numsInAnswer = answer.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const n of numsInAnswer) {
    if (!numsInContext.has(n)) {
      return false;
    }
  }
  return true;
}

// Bounded per-(match, seq) Q&A cache: prevents thundering-herd LLM quota burn
// when many fans ask the same question between deliveries.
interface CachedAskResponse {
  answer: string;
  grounded: boolean;
  aiGenerated: boolean;
  sourceSnapshot: { score: string; overs: string; seq: number };
}

const ASK_CACHE_MAX = 200;
const askCache = new Map<string, CachedAskResponse>();

function normalizeQuestion(q: string): string {
  return q.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function getAskCacheStats() {
  return { size: askCache.size, capacity: ASK_CACHE_MAX };
}

export function clearAskCache(): void {
  askCache.clear();
}

export async function askTheMatch(
  question: string,
  scorecard: MatchScorecard,
  recentBalls: BallRecord[],
): Promise<CachedAskResponse & { cached?: boolean }> {
  const sourceSnapshot = {
    score: `${scorecard.runs}/${scorecard.wickets}`,
    overs: scorecard.overs,
    seq: scorecard.lastSeq,
  };

  const cacheKey = `${scorecard.matchId}:${scorecard.lastSeq}:${normalizeQuestion(question)}`;
  const hit = askCache.get(cacheKey);
  if (hit) {
    aiTelemetry.askCacheHits += 1;
    return { ...hit, cached: true };
  }

  const remember = (res: CachedAskResponse): CachedAskResponse & { cached: boolean } => {
    if (askCache.size >= ASK_CACHE_MAX) {
      const oldestKey = askCache.keys().next().value;
      if (oldestKey) askCache.delete(oldestKey);
    }
    askCache.set(cacheKey, res);
    return { ...res, cached: false };
  };

  // Hard pre-guard for out-of-scope questions so LLM is never tempted to hallucinate
  for (const rule of OUT_OF_SCOPE_PATTERNS) {
    if (rule.re.test(question)) {
      return remember({
        answer: `${rule.reason} Ask me about the current score, top scorer, best bowler, extras, run rate, wickets, boundaries, or recent balls.`,
        grounded: true,
        aiGenerated: false,
        sourceSnapshot,
      });
    }
  }

  const context = buildStructuredMatchContext(scorecard, recentBalls);
  const contextJson = JSON.stringify(context);

  const aiAnswer = await callGemini(
    'You are Krikbuzz Live Match Analyst. Answer the user question using ONLY facts and exact numbers present in MATCH_DATA JSON. Rules: (1) NEVER invent, estimate, or round numbers. (2) If MATCH_DATA does not contain the answer, reply clearly: "I cannot answer that from the live match data available." (3) Keep answers crisp (1-3 sentences) and cite exact numbers.',
    `MATCH_DATA:\n${contextJson}\n\nQUESTION: ${question}`,
    { temperature: 0, maxOutputTokens: 160, timeoutMs: 6000 },
  );

  if (aiAnswer && numbersAreGrounded(aiAnswer, contextJson)) {
    return remember({
      answer: aiAnswer,
      grounded: true,
      aiGenerated: true,
      sourceSnapshot,
    });
  }

  // Deterministic exact-stats fallback guarantees zero hallucinations
  aiTelemetry.llmFallbacks += 1;
  const fallback = answerFromFacts(question, scorecard, recentBalls);
  return remember({
    answer: fallback.answer,
    grounded: fallback.grounded,
    aiGenerated: false,
    sourceSnapshot,
  });
}

// ---------- G2: AI Innings Summary (3 Highlights) ----------

export async function generateInningsSummary(
  matchId: string,
  cycle: number,
  inn: InningsScorecard,
): Promise<InningsSummaryRecord> {
  const scoreLine = `${inn.runs}/${inn.wickets} (${inn.overs} ov)`;
  const topBatter = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowler = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bigOver = [...inn.overSummaries].sort((a, b) => b.runs - a.runs)[0];

  const fallbackHighlights: [string, string, string] = [
    topBatter
      ? `${topBatter.name} led the batting with ${topBatter.runs} (${topBatter.balls}) including ${topBatter.fours} four${topBatter.fours === 1 ? '' : 's'} and ${topBatter.sixes} six${topBatter.sixes === 1 ? '' : 'es'}.`
      : `${inn.battingTeam} posted ${scoreLine} at a run rate of ${inn.runRate}.`,
    topBowler
      ? `${topBowler.name} topped the bowling figures with ${topBowler.wickets}/${topBowler.runs} in ${topBowler.overs} overs (econ ${topBowler.economy}).`
      : `${inn.bowlingTeam} kept scoring to ${inn.runRate} runs per over.`,
    bigOver
      ? `Momentum peaked in over ${bigOver.over}, which yielded ${bigOver.runs} runs${bigOver.wickets > 0 ? ` and ${bigOver.wickets} wicket${bigOver.wickets === 1 ? '' : 's'}` : ''}.`
      : `Extras contributed ${inn.extras.total} runs (${inn.extras.wides}w, ${inn.extras.noballs}nb).`,
  ];

  const facts = {
    innings: inn.innings,
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    scoreLine,
    runRate: inn.runRate,
    extras: inn.extras,
    topBatters: [...inn.batters].sort((a, b) => b.runs - a.runs).slice(0, 3),
    topBowlers: [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 3),
    overSummaries: inn.overSummaries,
    fallOfWickets: inn.fallOfWickets,
  };

  const raw = await callGemini(
    'You are a cricket broadcast producer. Summarize the completed innings using ONLY the JSON data provided. Never invent numbers. Respond strictly in JSON: {"headline": string, "highlights": [string, string, string]} with exactly 3 concise bullet highlights.',
    `INNINGS_DATA:\n${JSON.stringify(facts)}`,
    { temperature: 0.25, maxOutputTokens: 260, jsonMode: true, timeoutMs: 6000 },
  );

  let headline = `${inn.battingTeam} finish on ${scoreLine}`;
  let highlights: [string, string, string] = fallbackHighlights;
  let aiGenerated = false;

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { headline?: string; highlights?: string[] };
      if (
        parsed.headline &&
        Array.isArray(parsed.highlights) &&
        parsed.highlights.length === 3 &&
        numbersAreGrounded(`${parsed.headline} ${parsed.highlights.join(' ')}`, JSON.stringify(facts))
      ) {
        headline = parsed.headline.trim();
        highlights = [
          String(parsed.highlights[0]).trim(),
          String(parsed.highlights[1]).trim(),
          String(parsed.highlights[2]).trim(),
        ];
        aiGenerated = true;
      }
    } catch {
      // Fallback already populated
    }
  }

  return {
    id: crypto.randomUUID(),
    matchId,
    cycle,
    innings: inn.innings,
    battingTeam: inn.battingTeam,
    scoreLine,
    headline,
    highlights,
    aiGenerated,
    createdAt: new Date().toISOString(),
  };
}
