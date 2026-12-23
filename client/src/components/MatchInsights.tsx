import { Activity, Flame, Shield, TrendingUp, Users } from 'lucide-react';
import { useMemo } from 'react';
import type { BallItem, InningsScorecard, MatchInfo, MatchScorecard } from '../lib/types';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Transparent logistic win-probability estimator derived strictly from live match state
 * (target, runs remaining, balls remaining, wickets in hand, and run rate vs par/RRR).
 * Returns batting-team win % in [3..97] (or 0/100 when match is complete).
 */
export function estimateChaseWinProb(
  scorecard: MatchScorecard,
  runs: number,
  wickets: number,
  legalBalls: number,
  innings: 1 | 2,
  target: number | null,
): number {
  const totalBalls = scorecard.oversPerInnings * 6;
  const maxWkts = 10;
  const wktsLeft = Math.max(0, maxWkts - wickets);

  if (innings === 2 && target !== null) {
    if (runs >= target) return 100;
    const ballsLeft = totalBalls - legalBalls;
    if (ballsLeft <= 0 || wktsLeft === 0) return 0;
    const runsNeeded = target - runs;
    const rrr = (runsNeeded * 6) / ballsLeft;
    const crr = legalBalls > 0 ? (runs * 6) / legalBalls : 0;
    const parRrr = 9.0;
    // Favor batting team when RRR is low & wickets remain; penalize steep RRR & lost wickets
    const z = (parRrr - rrr) * 0.24 + (wktsLeft - 6) * 0.34 + (crr - rrr) * 0.14;
    const prob = 100 / (1 + Math.exp(-z));
    return Math.round(clamp(prob, 4, 96));
  }

  // 1st innings: compare current pace against par T6/T20 blitz rate of 9.0 RPO
  const crr = legalBalls > 0 ? (runs * 6) / legalBalls : 9.0;
  const z = (crr - 9.0) * 0.18 + (wktsLeft - 8.2) * 0.28;
  const prob = 100 / (1 + Math.exp(-z));
  return Math.round(clamp(prob, 12, 88));
}

export function WinProbabilityChart({
  match,
  scorecard,
  balls,
}: {
  match: MatchInfo;
  scorecard: MatchScorecard;
  balls: BallItem[];
}) {
  const series = useMemo(() => {
    const ordered = [...balls].sort((a, b) => a.seq - b.seq);
    if (ordered.length === 0) return [];

    let inn1Runs = 0;
    let inn1Wkts = 0;
    let inn1Balls = 0;
    let inn2Runs = 0;
    let inn2Wkts = 0;
    let inn2Balls = 0;
    let target: number | null = scorecard.target;

    const pts: Array<{ idx: number; teamAProb: number; isWicket: boolean; label: string }> = [
      { idx: 0, teamAProb: 50, isWicket: false, label: 'Start' },
    ];

    ordered.forEach((b, i) => {
      if (b.innings === 1) {
        inn1Runs += b.totalRuns;
        if (b.isWicket) inn1Wkts += 1;
        if (b.isLegal) inn1Balls += 1;
        const pTeamA = estimateChaseWinProb(scorecard, inn1Runs, inn1Wkts, inn1Balls, 1, null);
        pts.push({ idx: i + 1, teamAProb: pTeamA, isWicket: b.isWicket, label: `${b.label} (${b.battingTeam})` });
      } else {
        if (target === null) target = inn1Runs + 1;
        inn2Runs += b.totalRuns;
        if (b.isWicket) inn2Wkts += 1;
        if (b.isLegal) inn2Balls += 1;
        const pTeamB = estimateChaseWinProb(scorecard, inn2Runs, inn2Wkts, inn2Balls, 2, target);
        pts.push({
          idx: i + 1,
          teamAProb: 100 - pTeamB,
          isWicket: b.isWicket,
          label: `${b.label} (${b.battingTeam})`,
        });
      }
    });
    return pts;
  }, [balls, scorecard]);

  if (series.length < 2) return null;

  const currentTeamAProb = series[series.length - 1].teamAProb;
  const currentTeamBProb = 100 - currentTeamAProb;
  const width = 420;
  const height = 112;
  const padX = 8;
  const padY = 12;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const maxIdx = Math.max(1, series.length - 1);

  const xOf = (idx: number) => padX + (idx / maxIdx) * innerW;
  const yOf = (prob: number) => padY + innerH - (prob / 100) * innerH;
  const lineD = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.idx).toFixed(1)} ${yOf(p.teamAProb).toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L ${xOf(maxIdx)} ${yOf(0)} L ${xOf(0)} ${yOf(0)} Z`;

  return (
    <div className="stadium-card rounded-xl p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
            Live Win Probability
          </h4>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-bold tabular-nums">
          <span style={{ color: match.teamA.color }}>
            {match.teamA.code} {currentTeamAProb}%
          </span>
          <span className="text-slate-600">·</span>
          <span style={{ color: match.teamB.color }}>
            {match.teamB.code} {currentTeamBProb}%
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-28 w-full"
        role="img"
        aria-label={`Win probability timeline: ${match.teamA.code} ${currentTeamAProb}%, ${match.teamB.code} ${currentTeamBProb}%`}
      >
        <defs>
          <linearGradient id="wpFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={match.teamA.color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={match.teamA.color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* 50% coin-flip baseline */}
        <line
          x1={padX}
          x2={width - padX}
          y1={yOf(50)}
          y2={yOf(50)}
          stroke="rgba(148,163,184,0.28)"
          strokeDasharray="4 4"
        />
        <text x={padX + 2} y={yOf(50) - 3} fontSize="8" fill="#64748B">
          50%
        </text>

        <path d={areaD} fill="url(#wpFill)" />
        <path
          d={lineD}
          fill="none"
          stroke={match.teamA.color}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Wicket swing markers */}
        {series
          .filter((p) => p.isWicket)
          .map((p) => (
            <circle
              key={p.idx}
              cx={xOf(p.idx)}
              cy={yOf(p.teamAProb)}
              r={3.2}
              fill="#EF4444"
              stroke="#0B111C"
              strokeWidth="1.2"
            />
          ))}

        {/* Current probability dot */}
        <circle
          cx={xOf(maxIdx)}
          cy={yOf(currentTeamAProb)}
          r={4}
          fill="#FFFFFF"
          stroke={match.teamA.color}
          strokeWidth="2"
        />
      </svg>
      <p className="mt-1 text-[10px] text-slate-500">
        Computed from live runs, wickets in hand, and run rate vs par/RRR · red dots mark wickets
      </p>
    </div>
  );
}

export function ActivePartnershipBar({
  scorecard,
  balls,
}: {
  scorecard: MatchScorecard;
  balls: BallItem[];
}) {
  const data = useMemo(() => {
    const innBalls = balls
      .filter((b) => b.innings === scorecard.currentInnings)
      .sort((a, b) => a.seq - b.seq);
    if (innBalls.length === 0) return null;

    // Balls since the last wicket (or start of innings)
    let startIdx = 0;
    for (let i = innBalls.length - 1; i >= 0; i--) {
      if (innBalls[i].isWicket) {
        startIdx = i + 1;
        break;
      }
    }
    const pBalls = innBalls.slice(startIdx);
    if (pBalls.length === 0) return null;

    const totalRuns = pBalls.reduce((s, b) => s + b.totalRuns, 0);
    const legalBalls = pBalls.filter((b) => b.isLegal).length;
    const byBatter = new Map<string, { runs: number; balls: number }>();

    for (const b of pBalls) {
      const entry = byBatter.get(b.batter) ?? { runs: 0, balls: 0 };
      entry.runs += b.runsOffBat;
      if (b.extraType !== 'wide') entry.balls += 1;
      byBatter.set(b.batter, entry);
    }

    const pair = Array.from(byBatter.entries())
      .sort((a, b) => b[1].runs - a[1].runs)
      .slice(0, 2);

    return { totalRuns, legalBalls, pair };
  }, [balls, scorecard.currentInnings]);

  if (!data || data.legalBalls === 0) return null;
  const [p1, p2] = data.pair;
  const p1Runs = p1?.[1].runs ?? 0;
  const p2Runs = p2?.[1].runs ?? 0;
  const batTotal = Math.max(1, p1Runs + p2Runs);
  const p1Pct = Math.round((p1Runs / batTotal) * 100);

  return (
    <div className="stadium-card rounded-xl p-3.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-300">
          <Users className="h-3.5 w-3.5 text-sky-400" /> Current Partnership
        </span>
        <span className="font-bold text-white tabular-nums">
          {data.totalRuns}{' '}
          <span className="font-normal text-slate-400">({data.legalBalls} balls)</span>
        </span>
      </div>

      <div className="mt-2.5 flex items-center justify-between text-[11px] tabular-nums">
        <span className="truncate font-medium text-sky-300">
          {p1 ? `${p1[0]} ${p1[1].runs}(${p1[1].balls})` : '—'}
        </span>
        <span className="truncate font-medium text-emerald-300">
          {p2 ? `${p2[0]} ${p2[1].runs}(${p2[1].balls})` : '—'}
        </span>
      </div>
      <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div className="h-full bg-sky-400 transition-all duration-500" style={{ width: `${p1Pct}%` }} />
        <div
          className="h-full bg-emerald-400 transition-all duration-500"
          style={{ width: `${100 - p1Pct}%` }}
        />
      </div>
    </div>
  );
}

export function MatchAnalyticsStrip({
  innings,
  balls,
  oversPerInnings,
}: {
  innings: InningsScorecard;
  balls: BallItem[];
  oversPerInnings: number;
}) {
  const stats = useMemo(() => {
    const innBalls = balls.filter((b) => b.innings === innings.innings);
    if (innBalls.length === 0) return null;

    const legal = innBalls.filter((b) => b.isLegal);
    const dotBalls = legal.filter((b) => b.totalRuns === 0 && !b.isWicket).length;
    const dotPct = legal.length > 0 ? Math.round((dotBalls / legal.length) * 100) : 0;

    const boundaryRuns = innings.batters.reduce((s, b) => s + b.fours * 4 + b.sixes * 6, 0);
    const boundaryPct = innings.runs > 0 ? Math.round((boundaryRuns / innings.runs) * 100) : 0;

    // 3 match phases dynamically scaled to match length (e.g. T6 -> 1-2, 3-4, 5-6)
    const phaseSize = Math.max(1, Math.ceil(oversPerInnings / 3));
    const phases = [
      { label: `Overs 1–${phaseSize}`, start: 1, end: phaseSize },
      { label: `Overs ${phaseSize + 1}–${phaseSize * 2}`, start: phaseSize + 1, end: phaseSize * 2 },
      { label: `Death (${phaseSize * 2 + 1}–${oversPerInnings})`, start: phaseSize * 2 + 1, end: oversPerInnings },
    ]
      .filter((p) => p.start <= oversPerInnings)
      .map((p) => {
        const pb = innBalls.filter((b) => b.over >= p.start && b.over <= p.end);
        return {
          label: p.label,
          runs: pb.reduce((s, b) => s + b.totalRuns, 0),
          wickets: pb.filter((b) => b.isWicket).length,
          balls: pb.filter((b) => b.isLegal).length,
        };
      });

    return { dotBalls, dotPct, boundaryRuns, boundaryPct, phases };
  }, [balls, innings, oversPerInnings]);

  if (!stats) return null;

  return (
    <div className="space-y-3">
      {/* Pressure & Boundary Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="stadium-card rounded-xl p-3 text-center">
          <p className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <Shield className="h-3 w-3 text-slate-400" /> Dot Ball %
          </p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold text-white tabular-nums">
            {stats.dotPct}%
          </p>
          <p className="text-[10px] text-slate-500">{stats.dotBalls} dot balls</p>
        </div>

        <div className="stadium-card rounded-xl p-3 text-center">
          <p className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <Flame className="h-3 w-3 text-amber-400" /> Boundary %
          </p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold text-amber-300 tabular-nums">
            {stats.boundaryPct}%
          </p>
          <p className="text-[10px] text-slate-500">{stats.boundaryRuns} runs in 4s/6s</p>
        </div>

        <div className="stadium-card rounded-xl p-3 text-center">
          <p className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <Activity className="h-3 w-3 text-sky-400" /> Proj @ RR
          </p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold text-sky-300 tabular-nums">
            {innings.legalBalls > 0 ? Math.round(innings.runRate * oversPerInnings) : '—'}
          </p>
          <p className="text-[10px] text-slate-500">at {innings.runRate.toFixed(1)} rpo</p>
        </div>

        <div className="stadium-card rounded-xl p-3 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Proj @ 12 RR
          </p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold text-emerald-300 tabular-nums">
            {oversPerInnings * 12}
          </p>
          <p className="text-[10px] text-slate-500">blitz benchmark</p>
        </div>
      </div>

      {/* Phase-by-Phase Breakdown */}
      <div className="stadium-card rounded-xl p-3.5">
        <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-300">
          Phase-by-Phase ({innings.battingTeam})
        </h4>
        <div className="grid grid-cols-3 gap-2">
          {stats.phases.map((p) => (
            <div
              key={p.label}
              className="rounded-lg border border-slate-800/80 bg-slate-900/60 px-2.5 py-2 text-center"
            >
              <p className="text-[10px] font-medium text-slate-400 truncate">{p.label}</p>
              <p className="mt-0.5 text-sm font-bold text-white tabular-nums">
                {p.runs}/{p.wickets}
              </p>
              <p className="text-[10px] text-slate-500 tabular-nums">{p.balls} legal balls</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
