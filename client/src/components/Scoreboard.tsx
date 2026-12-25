import type { MatchInfo, MatchScorecard } from '../lib/types';

interface ScoreboardProps {
  match: MatchInfo;
  scorecard: MatchScorecard;
  eventFlash: { label: string; tone: 'wicket' | 'six' | 'four' } | null;
}

function getBallToneClass(label: string, isWicket: boolean): string {
  if (isWicket) return 'bg-[#C81E1E] text-white font-semibold';
  if (label === '6') return 'bg-[#D97706] text-white font-semibold';
  if (label === '4') return 'bg-[#1D4ED8] text-white font-semibold';
  if (label.startsWith('WD') || label.startsWith('NB'))
    return 'bg-[#F3E8FF] text-[#7E22CE] font-medium border border-[#D8B4FE]';
  if (label === '0') return 'bg-[#E8ECEA] text-[#43504A]';
  return 'bg-[#157347] text-white font-medium';
}

const TEAM_ACCENT: Record<string, { bar: string; badge: string; text: string }> = {
  IND: { bar: '#0B5E9A', badge: '#0B5E9A', text: '#0B5E9A' },
  BHR: { bar: '#C26B06', badge: '#C26B06', text: '#B45309' },
};

export function Scoreboard({ match, scorecard, eventFlash }: ScoreboardProps) {
  const battingTeamInfo =
    scorecard.battingTeam === match.teamA.code ? match.teamA : match.teamB;
  const bowlingTeamInfo =
    scorecard.bowlingTeam === match.teamA.code ? match.teamA : match.teamB;
  const teamTheme = TEAM_ACCENT[battingTeamInfo.code] ?? {
    bar: '#0F4C35',
    badge: '#0F4C35',
    text: '#0F4C35',
  };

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

  const progressPct =
    scorecard.target && scorecard.target > 0
      ? Math.min(100, Math.round((scorecard.runs / scorecard.target) * 100))
      : Math.min(100, Math.round((scorecard.legalBalls / (match.oversPerInnings * 6)) * 100));

  const statusText =
    scorecard.status === 'completed'
      ? 'Final'
      : scorecard.status === 'innings_break'
        ? 'Innings break'
        : `Innings ${scorecard.currentInnings}`;

  return (
    <section
      aria-label="Live scoreboard"
      className="overflow-hidden rounded-xl bg-white border border-[#0F4C35]/12 shadow-sm"
    >
      {/* Solid team-jersey accent bar across the top */}
      <div className="h-1.5 w-full" style={{ backgroundColor: teamTheme.bar }} />

      <div className="p-4 sm:p-5">
        {/* Match context line */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#43504A]">
          <p className="truncate">
            <span className="font-semibold text-[#11181C]">{match.subtitle}</span>
            <span className="mx-1.5 text-[#94A39D]">·</span>
            <span>{match.venue}</span>
          </p>

          <div className="flex items-center gap-2.5 shrink-0">
            {eventFlash && (
              <span
                key={`${eventFlash.label}-${scorecard.lastSeq}`}
                role="status"
                aria-live="assertive"
                className={`animate-event-banner rounded px-2 py-0.5 text-xs font-bold text-white ${
                  eventFlash.tone === 'wicket'
                    ? 'bg-[#C81E1E]'
                    : eventFlash.tone === 'six'
                      ? 'bg-[#D97706]'
                      : 'bg-[#1D4ED8]'
                }`}
              >
                {eventFlash.label === 'MAXIMUM SIX!'
                  ? 'Six!'
                  : eventFlash.label === 'FOUR!'
                    ? 'Four!'
                    : 'Wicket!'}
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                scorecard.status === 'live'
                  ? 'bg-[#FDEAEA] text-[#C81E1E]'
                  : scorecard.status === 'innings_break'
                    ? 'bg-[#E5EDFF] text-[#1D4ED8]'
                    : 'bg-[#E2F2EA] text-[#0F4C35]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  scorecard.status === 'live' ? 'bg-[#C81E1E] animate-pulse' : 'bg-current'
                }`}
              />
              {statusText}
            </span>
          </div>
        </div>

        {/* Main scoreline */}
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-8 min-w-10 items-center justify-center rounded-md px-2 font-[family-name:var(--font-display)] text-base font-bold tracking-wide text-white"
                style={{ backgroundColor: teamTheme.badge }}
              >
                {battingTeamInfo.code}
              </span>
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold leading-none text-[#11181C]">
                  {battingTeamInfo.name}
                </h2>
                <p className="text-xs text-[#64716B] mt-0.5">vs {bowlingTeamInfo.name}</p>
              </div>
            </div>

            <div
              className="mt-3 flex items-baseline gap-3"
              aria-live="polite"
              aria-atomic="true"
            >
              <span
                key={`${scorecard.runs}-${scorecard.wickets}`}
                className="animate-score-pulse font-[family-name:var(--font-display)] text-6xl sm:text-7xl font-bold leading-none tracking-[-0.02em] text-[#11181C] tabular-nums"
              >
                {scorecard.runs}/{scorecard.wickets}
              </span>
              <span className="text-xl font-semibold text-[#43504A] tabular-nums">
                {scorecard.overs}
                <span className="text-base font-normal text-[#64716B]">
                  {' '}/ {match.oversPerInnings} ov
                </span>
              </span>
            </div>
          </div>

          {/* Crisp tinted stat figures */}
          <dl className="flex items-stretch gap-3 tabular-nums">
            <div className="rounded-lg bg-[#E2F2EA] px-3 py-2 text-center min-w-[70px]">
              <dt className="text-[11px] font-medium text-[#0F4C35]">Run rate</dt>
              <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0F4C35]">
                {scorecard.runRate.toFixed(2)}
              </dd>
            </div>
            {scorecard.requiredRunRate !== null && scorecard.status !== 'completed' ? (
              <div className="rounded-lg bg-[#FDEAEA] px-3 py-2 text-center min-w-[70px]">
                <dt className="text-[11px] font-medium text-[#C81E1E]">Required</dt>
                <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#C81E1E]">
                  {scorecard.requiredRunRate.toFixed(2)}
                </dd>
              </div>
            ) : (
              <div className="rounded-lg bg-[#E5EDFF] px-3 py-2 text-center min-w-[70px]">
                <dt className="text-[11px] font-medium text-[#1D4ED8]">Projected</dt>
                <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1D4ED8]">
                  {projectedScore ?? '—'}
                </dd>
              </div>
            )}
            <div className="rounded-lg bg-[#F2F4F3] px-3 py-2 text-center min-w-[64px]">
              <dt className="text-[11px] font-medium text-[#64716B]">Ball</dt>
              <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#11181C]">
                #{scorecard.lastSeq}
              </dd>
            </div>
          </dl>
        </div>

        {/* Team-colored progress bar + chase equation */}
        <div className="mt-4">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8ECEA]">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${progressPct}%`, backgroundColor: teamTheme.bar }}
            />
          </div>

          {scorecard.resultText ? (
            <p className="mt-2 text-sm font-bold text-[#0F4C35]">{scorecard.resultText}</p>
          ) : scorecard.runsNeeded !== null && scorecard.ballsRemaining !== null ? (
            <p className="mt-2 text-sm text-[#11181C] tabular-nums">
              <strong style={{ color: teamTheme.text }}>{scorecard.battingTeam}</strong> need{' '}
              <strong>{scorecard.runsNeeded}</strong> runs from{' '}
              <strong>{scorecard.ballsRemaining}</strong> balls
              {scorecard.target !== null && (
                <span className="text-[#64716B]">
                  {' '}
                  · {scorecard.innings1.battingTeam} {scorecard.innings1.runs}/
                  {scorecard.innings1.wickets} ({scorecard.innings1.overs})
                </span>
              )}
            </p>
          ) : (
            <p className="mt-2 text-xs text-[#64716B] tabular-nums">
              Over {scorecard.currentOver} of {match.oversPerInnings} · Cycle #{match.currentCycle}
            </p>
          )}
        </div>

        {/* Crease & bowler ledger */}
        {(scorecard.striker || scorecard.currentBowler) && (
          <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 pt-3.5 rule-t sm:grid-cols-2 text-sm">
            <div className="space-y-1.5">
              {scorecard.striker && (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold text-[#11181C]">
                    {scorecard.striker.name}{' '}
                    <span style={{ color: teamTheme.text }}>*</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[#11181C]">
                    <strong>{scorecard.striker.runs}</strong>
                    <span className="text-[#64716B]">
                      {' '}({scorecard.striker.balls}) · SR {scorecard.striker.strikeRate.toFixed(0)}
                    </span>
                  </span>
                </div>
              )}
              {scorecard.nonStriker && (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[#43504A]">{scorecard.nonStriker.name}</span>
                  <span className="shrink-0 tabular-nums text-[#43504A]">
                    <span className="font-medium text-[#11181C]">{scorecard.nonStriker.runs}</span>
                    <span className="text-[#64716B]">
                      {' '}({scorecard.nonStriker.balls}) · SR {scorecard.nonStriker.strikeRate.toFixed(0)}
                    </span>
                  </span>
                </div>
              )}
            </div>

            {scorecard.currentBowler && (
              <div className="flex items-baseline justify-between gap-2 sm:border-l sm:border-[#0F4C35]/12 sm:pl-8">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[#11181C]">
                    {scorecard.currentBowler.name}
                  </p>
                  <p className="text-xs text-[#64716B]">
                    Bowling · econ {scorecard.currentBowler.economy.toFixed(2)}
                  </p>
                </div>
                <span className="shrink-0 font-bold tabular-nums text-[#0F4C35]">
                  {scorecard.currentBowler.wickets}/{scorecard.currentBowler.runs}
                  <span className="font-normal text-[#64716B]">
                    {' '}({scorecard.currentBowler.overs})
                  </span>
                </span>
              </div>
            )}
          </div>
        )}

        {/* Current over ball sequence */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F2F4F3] px-3 py-2">
          <div className="flex items-center gap-2.5 overflow-x-auto">
            <span className="shrink-0 text-xs font-semibold text-[#43504A]">
              Over {currentOverSummary?.over ?? scorecard.currentOver}
            </span>
            <div className="flex items-center gap-1.5">
              {thisOverBalls.map((lbl, idx) => (
                <span
                  key={`${currentOverSummary?.over}-${idx}-${lbl}`}
                  className={`animate-ball-pop inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] tabular-nums shadow-xs ${getBallToneClass(lbl, lbl.startsWith('W') && !lbl.startsWith('WD'))}`}
                >
                  {lbl}
                </span>
              ))}
              {Array.from({ length: remainingLegalSlots }).map((_, i) => (
                <span
                  key={`empty-${i}`}
                  aria-hidden="true"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-[#0F4C35]/25 bg-white/70"
                />
              ))}
            </div>
          </div>
          <span className="text-xs font-semibold text-[#11181C] tabular-nums">
            {currentOverSummary?.runs ?? 0} runs
          </span>
        </div>
      </div>
    </section>
  );
}
