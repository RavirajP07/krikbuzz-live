import { Flame, TrendingUp } from 'lucide-react';
import type { MatchInfo, MatchScorecard } from '../lib/types';

interface ScoreboardProps {
  match: MatchInfo;
  scorecard: MatchScorecard;
  eventFlash: { label: string; tone: 'wicket' | 'six' | 'four' } | null;
}

function getBallBadgeClasses(label: string, isWicket: boolean): string {
  if (isWicket) return 'bg-rose-500 text-white shadow-sm shadow-rose-500/40 ring-1 ring-rose-300/40';
  if (label === '6') return 'bg-amber-400 text-slate-950 font-extrabold shadow-sm shadow-amber-400/40';
  if (label === '4') return 'bg-sky-400 text-slate-950 font-extrabold shadow-sm shadow-sky-400/40';
  if (label.startsWith('WD') || label.startsWith('NB'))
    return 'bg-purple-500/25 text-purple-200 border border-purple-400/40';
  if (label === '0') return 'bg-slate-800/90 text-slate-400 border border-slate-700/70';
  return 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35';
}

function computeMomentumPct(scorecard: MatchScorecard): number {
  if (scorecard.status === 'completed' && scorecard.resultText) {
    if (scorecard.resultText.includes(scorecard.battingTeam)) return 100;
    return 0;
  }
  const wicketsFactor = (10 - scorecard.wickets) * 3;
  if (scorecard.currentInnings === 2 && scorecard.requiredRunRate !== null) {
    const rateDelta = scorecard.runRate - scorecard.requiredRunRate;
    return Math.round(Math.max(8, Math.min(92, 50 + rateDelta * 6 + (wicketsFactor - 21) * 0.8)));
  }
  // 1st innings: compare current run rate against a par T6/T20 blitz rate of 9.0
  const parDelta = scorecard.runRate - 9.0;
  return Math.round(Math.max(12, Math.min(88, 50 + parDelta * 5 + (wicketsFactor - 21) * 0.7)));
}

export function Scoreboard({ match, scorecard, eventFlash }: ScoreboardProps) {
  const battingTeamInfo =
    scorecard.battingTeam === match.teamA.code ? match.teamA : match.teamB;
  const bowlingTeamInfo =
    scorecard.bowlingTeam === match.teamA.code ? match.teamA : match.teamB;

  const activeInnings =
    scorecard.currentInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;
  const currentOverSummary =
    activeInnings.overSummaries.find((o) => o.over === scorecard.currentOver) ??
    activeInnings.overSummaries[activeInnings.overSummaries.length - 1];
  const thisOverBalls = currentOverSummary?.balls ?? [];
  const remainingLegalSlots = Math.max(0, 6 - (currentOverSummary?.legalBalls ?? 0));

  const projectedScore =
    scorecard.currentInnings === 1 && scorecard.legalBalls > 0
      ? Math.round(scorecard.runRate * match.oversPerInnings)
      : null;

  const momentumPct = computeMomentumPct(scorecard);
  const progressPct =
    scorecard.target && scorecard.target > 0
      ? Math.min(100, Math.round((scorecard.runs / scorecard.target) * 100))
      : Math.min(100, Math.round((scorecard.legalBalls / (match.oversPerInnings * 6)) * 100));

  const boundaryCount = activeInnings.batters.reduce((s, b) => s + b.fours + b.sixes, 0);

  return (
    <section
      aria-label="Live scoreboard"
      className="stadium-hero relative overflow-hidden rounded-2xl p-4 sm:p-5"
    >
      {/* Subtle tactical pitch grid */}
      <div className="pitch-grid pointer-events-none absolute inset-0 opacity-60" />

      {/* Top Match Meta Row */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/40 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-400">
              {match.subtitle}
            </p>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-400">{match.venue}</p>
        </div>

        <div className="flex items-center gap-2">
          {eventFlash && (
            <span
              key={`${eventFlash.label}-${scorecard.lastSeq}`}
              role="status"
              aria-live="assertive"
              className={`animate-event-banner inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold tracking-wider uppercase shadow-md ${
                eventFlash.tone === 'wicket'
                  ? 'bg-rose-500 text-white shadow-rose-500/40'
                  : eventFlash.tone === 'six'
                    ? 'bg-amber-400 text-slate-950 shadow-amber-400/40'
                    : 'bg-sky-400 text-slate-950 shadow-sky-400/40'
              }`}
            >
              <Flame className="h-3 w-3" />
              {eventFlash.label}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
              scorecard.status === 'completed'
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                : scorecard.status === 'innings_break'
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/35'
                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                scorecard.status === 'live' ? 'bg-emerald-400 animate-pulse' : 'bg-current'
              }`}
            />
            {scorecard.status === 'completed'
              ? 'Result'
              : scorecard.status === 'innings_break'
                ? 'Innings Break'
                : `Innings ${scorecard.currentInnings}`}
          </span>
        </div>
      </div>

      {/* Main Broadcast Scoreline */}
      <div className="relative mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-xs font-black text-slate-950 shadow-lg"
              style={{
                backgroundColor: battingTeamInfo.color,
                boxShadow: `0 8px 20px -6px ${battingTeamInfo.color}66`,
              }}
            >
              {battingTeamInfo.code}
            </span>
            <div>
              <p className="text-sm font-semibold text-white leading-tight">
                {battingTeamInfo.name}
              </p>
              <p className="text-[11px] text-slate-400">
                vs <span className="font-medium text-slate-300">{bowlingTeamInfo.name}</span>
              </p>
            </div>
          </div>

          <div
            className="mt-2.5 flex items-baseline gap-2.5"
            aria-live="polite"
            aria-atomic="true"
          >
            <span
              key={`${scorecard.runs}-${scorecard.wickets}`}
              className="animate-score-pulse font-[family-name:var(--font-display)] text-5xl sm:text-6xl font-bold tracking-tight text-white tabular-nums"
            >
              {scorecard.runs}/{scorecard.wickets}
            </span>
            <span className="text-lg sm:text-xl font-medium text-slate-400 tabular-nums">
              ({scorecard.overs}
              <span className="text-sm text-slate-500">/{match.oversPerInnings}</span>)
            </span>
          </div>

          {scorecard.innings2 && (
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {scorecard.innings1.battingTeam} posted{' '}
              <span className="font-semibold text-slate-200">
                {scorecard.innings1.runs}/{scorecard.innings1.wickets}
              </span>{' '}
              ({scorecard.innings1.overs}) · Target{' '}
              <span className="font-semibold text-amber-300">{scorecard.target}</span>
            </p>
          )}
        </div>

        {/* Telemetry Strip */}
        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <div className="rounded-xl border border-slate-700/60 bg-slate-900/75 px-3 py-2 text-center min-w-[74px]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">CRR</p>
            <p className="mt-0.5 text-base font-bold text-emerald-300 tabular-nums">
              {scorecard.runRate.toFixed(2)}
            </p>
          </div>
          {scorecard.requiredRunRate !== null && scorecard.status !== 'completed' ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-center min-w-[74px]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">
                RRR
              </p>
              <p className="mt-0.5 text-base font-bold text-amber-300 tabular-nums">
                {scorecard.requiredRunRate.toFixed(2)}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-center min-w-[74px]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-300/80">
                Proj
              </p>
              <p className="mt-0.5 text-base font-bold text-sky-300 tabular-nums">
                {projectedScore ?? '—'}
              </p>
            </div>
          )}
          <div className="rounded-xl border border-slate-700/60 bg-slate-900/75 px-3 py-2 text-center min-w-[74px]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              4s/6s
            </p>
            <p className="mt-0.5 text-base font-bold text-white tabular-nums">{boundaryCount}</p>
          </div>
        </div>
      </div>

      {/* Match Progress & Chase Status */}
      <div className="relative mt-4">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-teal-400 to-sky-400 transition-all duration-500"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {scorecard.resultText ? (
            <p className="text-xs sm:text-sm font-bold text-amber-300">{scorecard.resultText}</p>
          ) : scorecard.runsNeeded !== null && scorecard.ballsRemaining !== null ? (
            <p className="text-xs sm:text-sm font-medium text-sky-300 tabular-nums">
              {scorecard.battingTeam} need{' '}
              <strong className="text-white">{scorecard.runsNeeded}</strong> runs from{' '}
              <strong className="text-white">{scorecard.ballsRemaining}</strong> balls
            </p>
          ) : (
            <p className="text-xs text-slate-400">
              Over {scorecard.currentOver} of {match.oversPerInnings} · Cycle #{match.currentCycle} ·
              Seq #{scorecard.lastSeq}
            </p>
          )}

          {/* Compact Momentum Meter */}
          <div
            className="flex items-center gap-2 text-[10px] font-semibold"
            title="Momentum derived deterministically from run rate, target, and wickets in hand"
          >
            <TrendingUp className="h-3 w-3 text-slate-400" />
            <span style={{ color: battingTeamInfo.color }}>{battingTeamInfo.code}</span>
            <div className="flex h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full transition-all duration-700"
                style={{ width: `${momentumPct}%`, backgroundColor: battingTeamInfo.color }}
              />
              <div
                className="h-full transition-all duration-700"
                style={{ width: `${100 - momentumPct}%`, backgroundColor: bowlingTeamInfo.color }}
              />
            </div>
            <span style={{ color: bowlingTeamInfo.color }}>{bowlingTeamInfo.code}</span>
          </div>
        </div>
      </div>

      {/* Crease & Bowler Cards */}
      {(scorecard.striker || scorecard.currentBowler) && (
        <div className="relative mt-4 grid grid-cols-1 gap-2 border-t border-slate-700/40 pt-3.5 sm:grid-cols-3">
          {scorecard.striker && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">
                  {scorecard.striker.name}{' '}
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400 align-middle animate-pulse" />
                </p>
                <p className="text-[10px] text-slate-400 tabular-nums">
                  {scorecard.striker.fours}×4 · {scorecard.striker.sixes}×6 · SR{' '}
                  {scorecard.striker.strikeRate.toFixed(0)}
                </p>
              </div>
              <p className="ml-2 text-base font-bold text-white tabular-nums">
                {scorecard.striker.runs}
                <span className="text-xs font-normal text-slate-400">
                  ({scorecard.striker.balls})
                </span>
              </p>
            </div>
          )}

          {scorecard.nonStriker && (
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/50 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-200">
                  {scorecard.nonStriker.name}
                </p>
                <p className="text-[10px] text-slate-500 tabular-nums">
                  {scorecard.nonStriker.fours}×4 · {scorecard.nonStriker.sixes}×6 · SR{' '}
                  {scorecard.nonStriker.strikeRate.toFixed(0)}
                </p>
              </div>
              <p className="ml-2 text-sm font-semibold text-slate-200 tabular-nums">
                {scorecard.nonStriker.runs}
                <span className="text-xs font-normal text-slate-500">
                  ({scorecard.nonStriker.balls})
                </span>
              </p>
            </div>
          )}

          {scorecard.currentBowler && (
            <div className="flex items-center justify-between rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-100">
                  {scorecard.currentBowler.name}
                </p>
                <p className="text-[10px] text-slate-400 tabular-nums">
                  Econ {scorecard.currentBowler.economy.toFixed(2)}
                </p>
              </div>
              <p className="ml-2 text-base font-bold text-amber-300 tabular-nums">
                {scorecard.currentBowler.wickets}-{scorecard.currentBowler.runs}
                <span className="text-xs font-normal text-slate-400">
                  {' '}
                  ({scorecard.currentBowler.overs})
                </span>
              </p>
            </div>
          )}
        </div>
      )}

      {/* This Over Ball Slots */}
      <div className="relative mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/45 px-3 py-2">
        <div className="flex items-center gap-2 overflow-x-auto">
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            This Over ({currentOverSummary?.over ?? scorecard.currentOver})
          </span>
          <div className="flex items-center gap-1.5">
            {thisOverBalls.map((lbl, idx) => (
              <span
                key={`${currentOverSummary?.over}-${idx}-${lbl}`}
                className={`animate-ball-pop inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[10px] font-bold tabular-nums ${getBallBadgeClasses(lbl, lbl.startsWith('W') && !lbl.startsWith('WD'))}`}
              >
                {lbl}
              </span>
            ))}
            {Array.from({ length: remainingLegalSlots }).map((_, i) => (
              <span
                key={`empty-${i}`}
                aria-hidden="true"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-slate-700/80 bg-slate-900/40"
              />
            ))}
          </div>
        </div>
        <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
          {currentOverSummary?.runs ?? 0} runs
        </span>
      </div>
    </section>
  );
}
