import crypto from 'node:crypto';
import type { BallRecord, ExtraType, MatchRecord, Team } from '../types.js';
import { buildBallLabel, computeMatchScorecard } from './scorecard.js';

export interface SimulatedOutcomeOverride {
  runsOffBat?: number;
  extraType?: ExtraType;
  extraRuns?: number;
  isWicket?: boolean;
  wicketType?: string;
}

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'run out'];

interface OutcomeChoice {
  weight: number;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
}

const OUTCOMES: OutcomeChoice[] = [
  { weight: 25, runsOffBat: 0, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 32, runsOffBat: 1, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 10, runsOffBat: 2, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 2, runsOffBat: 3, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 11, runsOffBat: 4, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 6, runsOffBat: 6, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 6, runsOffBat: 0, extraType: 'none', extraRuns: 0, isWicket: true },
  { weight: 4, runsOffBat: 0, extraType: 'wide', extraRuns: 1, isWicket: false },
  { weight: 2, runsOffBat: 0, extraType: 'noball', extraRuns: 1, isWicket: false },
  { weight: 1, runsOffBat: 0, extraType: 'legbye', extraRuns: 1, isWicket: false },
  { weight: 1, runsOffBat: 0, extraType: 'bye', extraRuns: 1, isWicket: false },
];

const TOTAL_WEIGHT = OUTCOMES.reduce((sum, c) => sum + c.weight, 0);

function pickOutcome(override?: SimulatedOutcomeOverride): OutcomeChoice {
  if (override) {
    const extraType: ExtraType = override.extraType ?? 'none';
    const extraRuns =
      override.extraRuns ?? (extraType === 'none' ? 0 : 1);
    return {
      weight: 1,
      runsOffBat: override.runsOffBat ?? 0,
      extraType,
      extraRuns,
      isWicket: Boolean(override.isWicket),
    };
  }
  let r = Math.random() * TOTAL_WEIGHT;
  for (const choice of OUTCOMES) {
    r -= choice.weight;
    if (r <= 0) return choice;
  }
  return OUTCOMES[0];
}

function getBattingAndBowlingTeams(
  match: MatchRecord,
  innings: 1 | 2,
): { batting: Team; bowling: Team } {
  return innings === 1
    ? { batting: match.teamA, bowling: match.teamB }
    : { batting: match.teamB, bowling: match.teamA };
}

function pickBowlerForOver(bowling: Team, over: number): string {
  // Rotate through the last 4 players (bowlers / allrounders) cleanly
  const pool = bowling.players.slice(-4);
  return pool[(over - 1) % pool.length].name;
}

/**
 * Computes the next delivery state from the match and its current-cycle balls.
 * Never mutates inputs; returns null if the match is completed and needs a cycle reset.
 */
export function generateNextBall(
  match: MatchRecord,
  cycleBalls: BallRecord[],
  nextSeq: number,
  override?: SimulatedOutcomeOverride,
): { ball: BallRecord; inningsEnded: boolean; matchCompleted: boolean; overCompleted: boolean; completedOverNumber: number } | null {
  const scorecard = computeMatchScorecard(match, cycleBalls);
  if (scorecard.status === 'completed') {
    return null;
  }

  const innings: 1 | 2 = scorecard.status === 'innings_break' ? 2 : scorecard.currentInnings;
  const innBalls = cycleBalls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  const { batting, bowling } = getBattingAndBowlingTeams(match, innings);

  // Determine striker, non-striker, and next incoming batter
  const dismissedNames = new Set(
    innBalls.filter((b) => b.isWicket && b.dismissedBatter).map((b) => b.dismissedBatter as string),
  );
  const seenBatters: string[] = [];
  for (const b of innBalls) {
    if (!seenBatters.includes(b.batter)) seenBatters.push(b.batter);
    if (!seenBatters.includes(b.nonStriker)) seenBatters.push(b.nonStriker);
  }

  const nextAvailableBatter = (exclude: Set<string>): string => {
    const candidate = batting.players.find((p) => !dismissedNames.has(p.name) && !exclude.has(p.name));
    return candidate ? candidate.name : batting.players[batting.players.length - 1].name;
  };

  let striker: string;
  let nonStriker: string;

  const prev = innBalls[innBalls.length - 1];
  if (!prev) {
    striker = batting.players[0].name;
    nonStriker = batting.players[1].name;
  } else {
    striker = prev.batter;
    nonStriker = prev.nonStriker;

    // Replace dismissed batter from previous delivery
    if (prev.isWicket) {
      const outName = prev.dismissedBatter || prev.batter;
      const keepName = outName === striker ? nonStriker : striker;
      const incoming = nextAvailableBatter(new Set([keepName]));
      if (outName === striker) {
        striker = incoming;
      } else {
        nonStriker = incoming;
      }
    }

    // Rotate strike on odd runs off bat or odd bye/legbye
    const rotateRuns =
      prev.extraType === 'bye' || prev.extraType === 'legbye'
        ? prev.extraRuns
        : prev.runsOffBat;
    if (rotateRuns % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // Rotate strike at the end of an over
    if (prev.isLegal && prev.ballInOver === 6) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const legalBallsSoFar = innBalls.filter((b) => b.isLegal).length;
  const over = Math.floor(legalBallsSoFar / 6) + 1;
  const outcome = pickOutcome(override);
  const isLegal = outcome.extraType !== 'wide' && outcome.extraType !== 'noball';
  const ballInOver = isLegal ? (legalBallsSoFar % 6) + 1 : 0;

  const totalRuns = outcome.runsOffBat + outcome.extraRuns;
  const wicketType = outcome.isWicket
    ? override?.wicketType || WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)]
    : null;
  const dismissedBatter = outcome.isWicket ? striker : null;
  const label = buildBallLabel(outcome.runsOffBat, outcome.extraType, outcome.extraRuns, outcome.isWicket);
  const bowler = pickBowlerForOver(bowling, over);

  const ball: BallRecord = {
    id: crypto.randomUUID(),
    matchId: match.id,
    cycle: match.currentCycle,
    seq: nextSeq,
    innings,
    over,
    ballInOver,
    battingTeam: batting.code,
    bowlingTeam: bowling.code,
    batter: striker,
    nonStriker,
    bowler,
    runsOffBat: outcome.runsOffBat,
    extraType: outcome.extraType,
    extraRuns: outcome.extraRuns,
    totalRuns,
    isLegal,
    isWicket: outcome.isWicket,
    wicketType,
    dismissedBatter,
    label,
    commentary: null,
    aiGenerated: false,
    createdAt: new Date().toISOString(),
  };

  const afterScorecard = computeMatchScorecard(match, [...cycleBalls, ball]);
  const overCompleted = isLegal && ballInOver === 6;
  const inningsEnded =
    innings === 1
      ? afterScorecard.innings1.completed
      : Boolean(afterScorecard.innings2?.completed);
  const matchCompleted = afterScorecard.status === 'completed';

  return { ball, inningsEnded, matchCompleted, overCompleted, completedOverNumber: over };
}
