import { useMemo } from 'react';
import type { BallItem, InningsScorecard, MatchInfo, MatchScorecard } from '../lib/types';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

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
    const z = (parRrr - rrr) * 0.24 + (wktsLeft - 6) * 0.34 + (crr - rrr) * 0.14;
    return Math.round(clamp(100 / (1 + Math.exp(-z)), 4, 96));
  }

  const crr = legalBalls > 0 ? (runs * 6) / legalBalls : 9.0;
  const z = (crr - 9.0) * 0.18 + (wktsLeft - 8.2) * 0.28;
  return Math.round(clamp(100 / (1 + Math.exp(-z)), 12, 88));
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

    const pts: Array<{ idx: number; teamAProb: number; isWicket: boolean }> = [
      { idx: 0, teamAProb: 50, isWicket: false },
    ];

    ordered.forEach((b, i) => {
      if (b.innings === 1) {
        inn1Runs += b.totalRuns;
        if (b.isWicket) inn1Wkts += 1;
        if (b.isLegal) inn1Balls += 1;
        pts.push({
          idx: i + 1,
          teamAProb: estimateChaseWinProb(scorecard, inn1Runs, inn1Wkts, inn1Balls, 1, null),
          isWicket: b.isWicket,
        });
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
        });
      }
    });
    return pts;
  }, [balls, scorecard]);

  if (series.length < 2) return null;

  const currentTeamAProb = series[series.length - 1].teamAProb;
  const currentTeamBProb = 100 - currentTeamAProb;
  const width = 460;
  const height = 120;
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
    <div className="panel rounded-lg p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold text-[#111315]">Win probability</h4>
        <p className="text-xs tabular-nums text-[#4B5158]">
          <span className="font-semibold text-[#135D3B]">
            {match.teamA.code} {currentTeamAProb}%
          </span>
          <span className="mx-1.5 text-[#9AA0A6]">·</span>
          <span className="font-semibold text-[#A16207]">
            {match.teamB.code} {currentTeamBProb}%
          </span>
        </p>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-28 w-full"
        role="img"
        aria-label={`Win probability timeline: ${match.teamA.code} ${currentTeamAProb}%, ${match.teamB.code} ${currentTeamBProb}%`}
      >
        <defs>
          <linearGradient id="wpFillLight" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#135D3B" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#135D3B" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        <line
          x1={padX}
          x2={width - padX}
          y1={yOf(50)}
          y2={yOf(50)}
          stroke="rgba(17,19,21,0.16)"
          strokeDasharray="4 4"
        />
        <text x={padX + 2} y={yOf(50) - 4} fontSize="9" fill="#6C737C">
          50%
        </text>

        <path d={areaD} fill="url(#wpFillLight)" />
        <path
          d={lineD}
          fill="none"
          stroke="#135D3B"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {series
          .filter((p) => p.isWicket)
          .map((p) => (
            <circle
              key={p.idx}
              cx={xOf(p.idx)}
              cy={yOf(p.teamAProb)}
              r={3.2}
              fill="#B42318"
              stroke="#FFFFFF"
              strokeWidth="1.2"
            />
          ))}

        <circle
          cx={xOf(maxIdx)}
          cy={yOf(currentTeamAProb)}
          r={4}
          fill="#135D3B"
          stroke="#FFFFFF"
          strokeWidth="1.8"
        />
      </svg>
      <p className="mt-1 text-xs text-[#6C737C]">
        Estimated from runs, wickets in hand, and run rate vs par. Red dots mark wickets.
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
    <div className="py-3.5 rule-b">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-semibold text-[#111315]">Partnership</span>
        <span className="font-semibold text-[#111315] tabular-nums">
          {data.totalRuns}{' '}
          <span className="font-normal text-[#6C737C]">({data.legalBalls} balls)</span>
        </span>
      </div>

      <div className="mt-2 flex items-baseline justify-between text-xs tabular-nums">
        <span className="truncate font-medium text-[#1D4ED8]">
          {p1 ? `${p1[0]} ${p1[1].runs} (${p1[1].balls})` : '—'}
        </span>
        <span className="truncate font-medium text-[#135D3B]">
          {p2 ? `${p2[0]} ${p2[1].runs} (${p2[1].balls})` : '—'}
        </span>
      </div>
      <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[#ECEAE3]">
        <div className="h-full bg-[#1D4ED8] transition-all duration-500" style={{ width: `${p1Pct}%` }} />
        <div
          className="h-full bg-[#135D3B] transition-all duration-500"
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
    <div className="panel rounded-lg p-4 space-y-4">
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 tabular-nums">
        <div>
          <dt className="text-xs text-[#6C737C]">Dot balls</dt>
          <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#111315]">
            {stats.dotPct}%
          </dd>
          <dd className="text-xs text-[#6C737C]">{stats.dotBalls} dots</dd>
        </div>
        <div>
          <dt className="text-xs text-[#6C737C]">Boundary share</dt>
          <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#111315]">
            {stats.boundaryPct}%
          </dd>
          <dd className="text-xs text-[#6C737C]">{stats.boundaryRuns} runs</dd>
        </div>
        <div>
          <dt className="text-xs text-[#6C737C]">Projected (CRR)</dt>
          <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#111315]">
            {innings.legalBalls > 0 ? Math.round(innings.runRate * oversPerInnings) : '—'}
          </dd>
          <dd className="text-xs text-[#6C737C]">at {innings.runRate.toFixed(1)} rpo</dd>
        </div>
        <div>
          <dt className="text-xs text-[#6C737C]">At 12 rpo</dt>
          <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#111315]">
            {oversPerInnings * 12}
          </dd>
          <dd className="text-xs text-[#6C737C]">par blitz</dd>
        </div>
      </dl>

      <div className="pt-3 rule-t">
        <h4 className="mb-2 text-xs font-semibold text-[#4B5158]">
          By phase ({innings.battingTeam})
        </h4>
        <div className="grid grid-cols-3 gap-4 tabular-nums">
          {stats.phases.map((p) => (
            <div key={p.label}>
              <p className="text-xs text-[#6C737C]">{p.label}</p>
              <p className="text-base font-semibold text-[#111315]">
                {p.runs}/{p.wickets}
              </p>
              <p className="text-xs text-[#6C737C]">{p.balls} legal balls</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
