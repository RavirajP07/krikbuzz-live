import type {
  BallRecord,
  BatterStat,
  BowlerStat,
  FallOfWicket,
  InningsScorecard,
  MatchRecord,
  MatchScorecard,
  OverSummary,
  PredictionBucket,
} from '../types.js';

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'];

/** Formats legal balls strictly as cricket overs, e.g. 0 -> "0.0", 7 -> "1.1", 12 -> "2.0". */
export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  const completed = Math.floor(safe / 6);
  const rem = safe % 6;
  return `${completed}.${rem}`;
}

/** Rounds a floating number safely to 2 decimal places. */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/** Maps total runs scored in an over to its prediction bucket. */
export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** Scores a prediction: 10 exact match, 3 adjacent bucket, 0 otherwise. */
export function scorePredictionBucket(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const pIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const aIdx = PREDICTION_BUCKETS.indexOf(actual);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function buildBallLabel(
  runsOffBat: number,
  extraType: BallRecord['extraType'],
  extraRuns: number,
  isWicket: boolean,
): string {
  if (isWicket) return runsOffBat > 0 ? `W+${runsOffBat}` : 'W';
  if (extraType === 'wide') return extraRuns > 1 ? `WD+${extraRuns - 1}` : 'WD';
  if (extraType === 'noball') return runsOffBat > 0 ? `NB+${runsOffBat}` : 'NB';
  if (extraType === 'bye') return `B${extraRuns}`;
  if (extraType === 'legbye') return `LB${extraRuns}`;
  return String(runsOffBat);
}

function createEmptyInnings(
  innings: 1 | 2,
  battingTeam: string,
  bowlingTeam: string,
): InningsScorecard {
  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0, total: 0 },
    batters: [],
    bowlers: [],
    overSummaries: [],
    fallOfWickets: [],
    completed: false,
    completionReason: null,
  };
}

export function computeInningsScorecard(
  innings: 1 | 2,
  balls: BallRecord[],
  battingTeam: string,
  bowlingTeam: string,
  oversPerInnings: number,
  maxWickets: number,
  target: number | null,
): InningsScorecard {
  const card = createEmptyInnings(innings, battingTeam, bowlingTeam);
  const batterMap = new Map<string, BatterStat>();
  const bowlerMap = new Map<string, BowlerStat>();
  const overMap = new Map<number, OverSummary>();

  const ensureBatter = (name: string): BatterStat => {
    let b = batterMap.get(name);
    if (!b) {
      b = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissal: null,
      };
      batterMap.set(name, b);
    }
    return b;
  };

  const ensureBowler = (name: string): BowlerStat => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = {
        name,
        legalBalls: 0,
        overs: '0.0',
        runs: 0,
        wickets: 0,
        wides: 0,
        noballs: 0,
        economy: 0,
      };
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  const ensureOver = (overNum: number): OverSummary => {
    let ov = overMap.get(overNum);
    if (!ov) {
      ov = { over: overNum, runs: 0, wickets: 0, legalBalls: 0, balls: [], completed: false };
      overMap.set(overNum, ov);
    }
    return ov;
  };

  for (const ball of balls) {
    card.runs += ball.totalRuns;
    if (ball.isLegal) card.legalBalls += 1;

    // Extras accounting
    if (ball.extraType === 'wide') {
      card.extras.wides += ball.extraRuns;
      card.extras.total += ball.extraRuns;
    } else if (ball.extraType === 'noball') {
      card.extras.noballs += ball.extraRuns;
      card.extras.total += ball.extraRuns;
    } else if (ball.extraType === 'bye') {
      card.extras.byes += ball.extraRuns;
      card.extras.total += ball.extraRuns;
    } else if (ball.extraType === 'legbye') {
      card.extras.legbyes += ball.extraRuns;
      card.extras.total += ball.extraRuns;
    }

    // Batter accounting
    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    if (ball.runsOffBat > 0) {
      batter.runs += ball.runsOffBat;
      if (ball.runsOffBat === 4) batter.fours += 1;
      if (ball.runsOffBat === 6) batter.sixes += 1;
    }

    // Bowler accounting (byes/legbyes are NOT charged to bowler)
    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) bowler.legalBalls += 1;
    if (ball.extraType === 'wide') {
      bowler.wides += 1;
      bowler.runs += ball.totalRuns;
    } else if (ball.extraType === 'noball') {
      bowler.noballs += 1;
      bowler.runs += ball.runsOffBat + ball.extraRuns;
    } else if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
      // No runs conceded by bowler
    } else {
      bowler.runs += ball.totalRuns;
    }

    // Over summary
    const over = ensureOver(ball.over);
    over.runs += ball.totalRuns;
    if (ball.isLegal) over.legalBalls += 1;
    over.balls.push(ball.label);
    if (over.legalBalls >= 6) over.completed = true;

    // Wicket accounting
    if (ball.isWicket) {
      card.wickets += 1;
      over.wickets += 1;
      const outName = ball.dismissedBatter || ball.batter;
      const outBatter = ensureBatter(outName);
      outBatter.out = true;
      const dismissalDesc = ball.wicketType || 'out';
      outBatter.dismissal =
        dismissalDesc === 'run out' ? 'run out' : `${dismissalDesc} b ${ball.bowler}`;
      if (dismissalDesc !== 'run out') {
        bowler.wickets += 1;
      }
      card.fallOfWickets.push({
        wicket: card.wickets,
        runs: card.runs,
        overs: formatOvers(card.legalBalls),
        batter: outName,
        dismissal: outBatter.dismissal,
      });
    }
  }

  // Finalize derived metrics
  card.overs = formatOvers(card.legalBalls);
  card.runRate = card.legalBalls > 0 ? round2((card.runs * 6) / card.legalBalls) : 0;

  card.batters = Array.from(batterMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? round2((b.runs * 100) / b.balls) : 0,
  }));

  card.bowlers = Array.from(bowlerMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? round2((bw.runs * 6) / bw.legalBalls) : 0,
  }));

  card.overSummaries = Array.from(overMap.values()).sort((a, b) => a.over - b.over);

  // Check completion conditions
  if (target !== null && card.runs >= target) {
    card.completed = true;
    card.completionReason = 'target_chased';
  } else if (card.wickets >= maxWickets) {
    card.completed = true;
    card.completionReason = 'all_out';
  } else if (card.legalBalls >= oversPerInnings * 6) {
    card.completed = true;
    card.completionReason = 'overs';
  }

  return card;
}

/**
 * Pure reducer that builds the authoritative match scorecard from ordered balls
 * of the current match cycle. Single source of truth for UI, API, and AI Q&A.
 */
export function computeMatchScorecard(
  match: MatchRecord,
  cycleBalls: BallRecord[],
): MatchScorecard {
  const ordered = [...cycleBalls].sort((a, b) => a.seq - b.seq);
  const inn1Balls = ordered.filter((b) => b.innings === 1);
  const inn2Balls = ordered.filter((b) => b.innings === 2);

  const maxWickets = Math.max(1, match.teamA.players.length - 1);

  const innings1 = computeInningsScorecard(
    1,
    inn1Balls,
    match.teamA.code,
    match.teamB.code,
    match.oversPerInnings,
    maxWickets,
    null,
  );

  const target = innings1.completed ? innings1.runs + 1 : null;

  const innings2 =
    inn2Balls.length > 0 || innings1.completed
      ? computeInningsScorecard(
          2,
          inn2Balls,
          match.teamB.code,
          match.teamA.code,
          match.oversPerInnings,
          maxWickets,
          target,
        )
      : null;

  const active = innings2 && (inn2Balls.length > 0 || innings1.completed) ? innings2 : innings1;
  const activeBalls = active.innings === 2 ? inn2Balls : inn1Balls;
  const lastBall = ordered[ordered.length - 1] ?? null;
  const lastActiveBall = activeBalls[activeBalls.length - 1] ?? null;

  let status: MatchScorecard['status'] = 'live';
  let resultText: string | null = null;
  if (innings2 && innings2.completed && target !== null) {
    status = 'completed';
    if (innings2.runs >= target) {
      const wicketsLeft = maxWickets - innings2.wickets;
      resultText = `${match.teamB.code} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (innings2.runs === innings1.runs) {
      resultText = 'Match tied!';
    } else {
      const margin = innings1.runs - innings2.runs;
      resultText = `${match.teamA.code} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
  } else if (innings1.completed && inn2Balls.length === 0) {
    status = 'innings_break';
  }

  const runsNeeded =
    active.innings === 2 && target !== null ? Math.max(0, target - active.runs) : null;
  const ballsRemaining =
    active.innings === 2 ? Math.max(0, match.oversPerInnings * 6 - active.legalBalls) : null;
  const requiredRunRate =
    runsNeeded !== null && ballsRemaining !== null && ballsRemaining > 0
      ? round2((runsNeeded * 6) / ballsRemaining)
      : null;

  // Derive striker / non-striker / current bowler cleanly from last active ball
  let striker: BatterStat | null = null;
  let nonStriker: BatterStat | null = null;
  let currentBowler: BowlerStat | null = null;

  if (lastActiveBall) {
    const b1 = active.batters.find((b) => b.name === lastActiveBall.batter && !b.out) ?? null;
    const b2 = active.batters.find((b) => b.name === lastActiveBall.nonStriker && !b.out) ?? null;
    striker = b1 || active.batters.find((b) => !b.out && b.name !== b2?.name) || null;
    nonStriker =
      b2 || active.batters.find((b) => !b.out && b.name !== striker?.name) || null;
    currentBowler = active.bowlers.find((bw) => bw.name === lastActiveBall.bowler) ?? null;
  }

  const completedOvers = Math.floor(active.legalBalls / 6);
  const currentBallInOver = active.legalBalls % 6;
  const currentOver = Math.min(match.oversPerInnings, completedOvers + 1);

  return {
    matchId: match.id,
    cycle: match.currentCycle,
    status,
    currentInnings: active.innings,
    currentOver,
    currentBallInOver,
    lastSeq: lastBall ? lastBall.seq : 0,
    oversPerInnings: match.oversPerInnings,
    battingTeam: active.battingTeam,
    bowlingTeam: active.bowlingTeam,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    resultText,
    striker,
    nonStriker,
    currentBowler,
    recentBalls: activeBalls.slice(-12).map((b) => ({
      seq: b.seq,
      label: b.label,
      totalRuns: b.totalRuns,
      isWicket: b.isWicket,
      isLegal: b.isLegal,
      over: b.over,
    })),
    innings1,
    innings2,
  };
}
