import type { MatchInfo, MatchScorecard } from '../lib/types';

interface ScoreboardProps {
  match: MatchInfo;
  scorecard: MatchScorecard;
  eventFlash: { label: string; tone: 'wicket' | 'six' | 'four' } | null;
}

function getBallBadgeClasses(label: string, isWicket: boolean): string {
  if (isWicket) return 'bg-rose-500 text-white shadow-sm shadow-rose-500/40';
  if (label === '6') return 'bg-amber-500 text-slate-950 font-bold shadow-sm shadow-amber-500/40';
  if (label === '4') return 'bg-sky-500 text-slate-950 font-bold shadow-sm shadow-sky-500/40';
  if (label.startsWith('WD') || label.startsWith('NB'))
    return 'bg-purple-500/25 text-purple-200 border border-purple-500/40';
  if (label === '0') return 'bg-slate-800/80 text-slate-400 border border-slate-700/60';
  return 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/35';
}

export function Scoreboard({ match, scorecard, eventFlash }: ScoreboardProps) {
  const battingTeamInfo =
    scorecard.battingTeam === match.teamA.code ? match.teamA : match.teamB;
  const bowlingTeamInfo =
    scorecard.bowlingTeam === match.teamA.code ? match.teamA : match.teamB;

  const progressPct =
    scorecard.target && scorecard.target > 0
      ? Math.min(100, Math.round((scorecard.runs / scorecard.target) * 100))
      : Math.min(100, Math.round((scorecard.legalBalls / (match.oversPerInnings * 6)) * 100));

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-slate-800/90 bg-gradient-to-br from-[#0F1724] via-[#0C1420] to-[#0A111B] p-4 sm:p-5 shadow-xl shadow-black/30"
    >
      {/* Subtle stadium ambient glow */}
      <div
        className="pointer-events-none absolute -top-24 -right-24 h-56 w-56 rounded-full opacity-15 blur-3xl"
        style={{ backgroundColor: battingTeamInfo.color }}
      />
      <div className="pointer-events-none absolute -bottom-24 -left-24 h-56 w-56 rounded-full bg-emerald-500 opacity-10 blur-3xl" />

      {/* Match Header */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 pb-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-400">
            {match.subtitle}
          </p>
          <p className="text-xs text-slate-400">{match.venue}</p>
        </div>
        <div className="flex items-center gap-2">
          {eventFlash && (
            <span
              key={`${eventFlash.label}-${scorecard.lastSeq}`}
              role="status"
              aria-live="assertive"
              className={`animate-event-banner inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-extrabold tracking-wider uppercase shadow-md ${
                eventFlash.tone === 'wicket'
                  ? 'bg-rose-500 text-white shadow-rose-500/40'
                  : eventFlash.tone === 'six'
                    ? 'bg-amber-400 text-slate-950 shadow-amber-400/40'
                    : 'bg-sky-400 text-slate-950 shadow-sky-400/40'
              }`}
            >
              {eventFlash.label}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
              scorecard.status === 'completed'
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                : scorecard.status === 'innings_break'
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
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

      {/* Main Scoreline */}
      <div className="relative mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-extrabold text-slate-950"
              style={{ backgroundColor: battingTeamInfo.color }}
            >
              {battingTeamInfo.code}
            </span>
            <span className="text-sm font-medium text-slate-300">{battingTeamInfo.name}</span>
            <span className="text-xs text-slate-500">vs {bowlingTeamInfo.code}</span>
          </div>

          <div
            className="mt-2 flex items-baseline gap-2.5"
            aria-live="polite"
            aria-atomic="true"
          >
            <span className="font-[family-name:var(--font-display)] text-5xl sm:text-6xl font-bold tracking-tight text-white tabular-nums">
              {scorecard.runs}/{scorecard.wickets}
            </span>
            <span className="text-lg sm:text-xl font-medium text-slate-400 tabular-nums">
              ({scorecard.overs}
              <span className="text-sm text-slate-500">/{match.oversPerInnings}</span>)
            </span>
          </div>

          {/* 1st innings reference during chase */}
          {scorecard.innings2 && (
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {scorecard.innings1.battingTeam} posted{' '}
              <span className="font-semibold text-slate-200">
                {scorecard.innings1.runs}/{scorecard.innings1.wickets}
              </span>{' '}
              ({scorecard.innings1.overs} ov) · Target{' '}
              <span className="font-semibold text-amber-300">{scorecard.target}</span>
            </p>
          )}
        </div>

        {/* Rates */}
        <div className="flex flex-wrap gap-2 sm:justify-end">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-center min-w-[74px]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">CRR</p>
            <p className="mt-0.5 text-base font-bold text-emerald-300 tabular-nums">
              {scorecard.runRate.toFixed(2)}
            </p>
          </div>
          {scorecard.requiredRunRate !== null && scorecard.status !== 'completed' && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-center min-w-[74px]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">
                RRR
              </p>
              <p className="mt-0.5 text-base font-bold text-amber-300 tabular-nums">
                {scorecard.requiredRunRate.toFixed(2)}
              </p>
            </div>
          )}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-center min-w-[74px]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">SEQ</p>
            <p className="mt-0.5 text-base font-bold text-slate-200 tabular-nums">
              #{scorecard.lastSeq}
            </p>
          </div>
        </div>
      </div>

      {/* Chase / Innings Progress Bar */}
      <div className="relative mt-4">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-400 transition-all duration-500"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        {scorecard.resultText ? (
          <p className="mt-2 text-xs sm:text-sm font-semibold text-amber-300">
            {scorecard.resultText}
          </p>
        ) : scorecard.runsNeeded !== null && scorecard.ballsRemaining !== null ? (
          <p className="mt-2 text-xs sm:text-sm font-medium text-sky-300 tabular-nums">
            {scorecard.battingTeam} need <strong className="text-white">{scorecard.runsNeeded}</strong>{' '}
            runs in <strong className="text-white">{scorecard.ballsRemaining}</strong> balls
          </p>
        ) : (
          <p className="mt-2 text-xs text-slate-400">
            Over {scorecard.currentOver} of {match.oversPerInnings} · Cycle #{match.currentCycle}
          </p>
        )}
      </div>

      {/* Crease & Bowler Strip */}
      {(scorecard.striker || scorecard.currentBowler) && (
        <div className="relative mt-4 grid grid-cols-1 gap-2 border-t border-slate-800/70 pt-3.5 sm:grid-cols-3">
          {scorecard.striker && (
            <div className="flex items-center justify-between rounded-xl bg-slate-900/60 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">
                  {scorecard.striker.name} <span className="text-emerald-400">*</span>
                </p>
                <p className="text-[10px] text-slate-400">SR {scorecard.striker.strikeRate}</p>
              </div>
              <p className="ml-2 text-sm font-bold text-white tabular-nums">
                {scorecard.striker.runs}
                <span className="text-xs font-normal text-slate-400">
                  ({scorecard.striker.balls})
                </span>
              </p>
            </div>
          )}

          {scorecard.nonStriker && (
            <div className="flex items-center justify-between rounded-xl bg-slate-900/40 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-300">
                  {scorecard.nonStriker.name}
                </p>
                <p className="text-[10px] text-slate-500">SR {scorecard.nonStriker.strikeRate}</p>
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
            <div className="flex items-center justify-between rounded-xl bg-slate-900/60 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-200">
                  {scorecard.currentBowler.name}
                </p>
                <p className="text-[10px] text-slate-400">
                  Econ {scorecard.currentBowler.economy}
                </p>
              </div>
              <p className="ml-2 text-sm font-bold text-amber-300 tabular-nums">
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

      {/* Recent Deliveries Ribbon */}
      {scorecard.recentBalls.length > 0 && (
        <div className="relative mt-3.5 flex items-center gap-2 overflow-x-auto pb-1">
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Recent
          </span>
          <div className="flex items-center gap-1.5">
            {scorecard.recentBalls.map((b) => (
              <span
                key={b.seq}
                className={`animate-ball-pop inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${getBallBadgeClasses(b.label, b.isWicket)}`}
                title={`Ball #${b.seq} (Over ${b.over})`}
              >
                {b.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
