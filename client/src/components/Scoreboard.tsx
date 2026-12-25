import type { MatchInfo, MatchScorecard } from '../lib/types';

interface ScoreboardProps {
  match: MatchInfo;
  scorecard: MatchScorecard;
  eventFlash: { label: string; tone: 'wicket' | 'six' | 'four' } | null;
}

function getBallToneClass(label: string, isWicket: boolean): string {
  if (isWicket) return 'bg-[#B42318] text-white';
  if (label === '6') return 'bg-[#A16207] text-white';
  if (label === '4') return 'bg-[#1D4ED8] text-white';
  if (label.startsWith('WD') || label.startsWith('NB'))
    return 'bg-[#F3E8FF] text-[#6B21A8] border border-[#D8B4FE]';
  if (label === '0') return 'bg-[#ECEAE3] text-[#4B5158]';
  return 'bg-[#E6F0EB] text-[#135D3B] font-semibold';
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

  const statusText =
    scorecard.status === 'completed'
      ? 'Final'
      : scorecard.status === 'innings_break'
        ? 'Innings break'
        : `Innings ${scorecard.currentInnings}`;

  return (
    <section aria-label="Live scoreboard" className="pb-5 rule-b">
      {/* Match context line (sentence case, single row, no badge spam) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5158]">
        <p className="truncate">
          <span className="font-medium text-[#111315]">{match.subtitle}</span>
          <span className="mx-1.5 text-[#9AA0A6]">·</span>
          <span>{match.venue}</span>
        </p>

        <div className="flex items-center gap-3 shrink-0">
          {eventFlash && (
            <span
              key={`${eventFlash.label}-${scorecard.lastSeq}`}
              role="status"
              aria-live="assertive"
              className={`animate-event-banner text-xs font-semibold ${
                eventFlash.tone === 'wicket'
                  ? 'text-[#B42318]'
                  : eventFlash.tone === 'six'
                    ? 'text-[#A16207]'
                    : 'text-[#1D4ED8]'
              }`}
            >
              {eventFlash.label === 'MAXIMUM SIX!' ? 'Six' : eventFlash.label === 'FOUR!' ? 'Four' : 'Wicket'}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 font-medium text-[#111315]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                scorecard.status === 'live' ? 'bg-[#B42318] animate-pulse' : 'bg-[#6C737C]'
              }`}
            />
            {statusText}
          </span>
        </div>
      </div>

      {/* Main scoreline */}
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-bold tracking-tight text-[#111315]">
              {battingTeamInfo.name}
            </h2>
            <span className="text-sm text-[#6C737C]">vs {bowlingTeamInfo.name}</span>
          </div>

          <div
            className="mt-1 flex items-baseline gap-3"
            aria-live="polite"
            aria-atomic="true"
          >
            <span
              key={`${scorecard.runs}-${scorecard.wickets}`}
              className="animate-score-pulse font-[family-name:var(--font-display)] text-6xl sm:text-7xl font-bold leading-none tracking-[-0.02em] text-[#111315] tabular-nums"
            >
              {scorecard.runs}/{scorecard.wickets}
            </span>
            <span className="text-xl font-medium text-[#4B5158] tabular-nums">
              {scorecard.overs}
              <span className="text-base text-[#6C737C]"> / {match.oversPerInnings} ov</span>
            </span>
          </div>

          {scorecard.resultText ? (
            <p className="mt-2 text-sm font-semibold text-[#135D3B]">{scorecard.resultText}</p>
          ) : scorecard.runsNeeded !== null && scorecard.ballsRemaining !== null ? (
            <p className="mt-2 text-sm text-[#111315] tabular-nums">
              <span className="font-semibold">{scorecard.battingTeam}</span> need{' '}
              <span className="font-semibold">{scorecard.runsNeeded}</span> runs from{' '}
              <span className="font-semibold">{scorecard.ballsRemaining}</span> balls
              {scorecard.target !== null && (
                <span className="text-[#6C737C]">
                  {' '}
                  · {scorecard.innings1.battingTeam} {scorecard.innings1.runs}/
                  {scorecard.innings1.wickets} ({scorecard.innings1.overs})
                </span>
              )}
            </p>
          ) : (
            <p className="mt-2 text-sm text-[#4B5158] tabular-nums">
              Over {scorecard.currentOver} of {match.oversPerInnings}
              {projectedScore !== null && (
                <>
                  <span className="mx-1.5 text-[#9AA0A6]">·</span>
                  Projected {projectedScore}
                </>
              )}
            </p>
          )}
        </div>

        {/* Clean inline rate figures (no boxes) */}
        <dl className="flex items-baseline gap-6 text-right tabular-nums">
          <div>
            <dt className="text-xs text-[#6C737C]">Run rate</dt>
            <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#111315]">
              {scorecard.runRate.toFixed(2)}
            </dd>
          </div>
          {scorecard.requiredRunRate !== null && scorecard.status !== 'completed' ? (
            <div>
              <dt className="text-xs text-[#6C737C]">Required</dt>
              <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#B42318]">
                {scorecard.requiredRunRate.toFixed(2)}
              </dd>
            </div>
          ) : (
            <div>
              <dt className="text-xs text-[#6C737C]">Extras</dt>
              <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#111315]">
                {activeInnings.extras.total}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-[#6C737C]">Ball</dt>
            <dd className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#4B5158]">
              #{scorecard.lastSeq}
            </dd>
          </div>
        </dl>
      </div>

      {/* Crease & bowler ledger rows (single clean table row, zero card boxes) */}
      {(scorecard.striker || scorecard.currentBowler) && (
        <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-2 pt-3.5 rule-t sm:grid-cols-2 text-sm">
          <div className="space-y-1.5">
            {scorecard.striker && (
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-semibold text-[#111315]">
                  {scorecard.striker.name}*
                </span>
                <span className="shrink-0 tabular-nums text-[#111315]">
                  <strong>{scorecard.striker.runs}</strong>
                  <span className="text-[#6C737C]">
                    {' '}({scorecard.striker.balls}) · SR {scorecard.striker.strikeRate.toFixed(0)}
                  </span>
                </span>
              </div>
            )}
            {scorecard.nonStriker && (
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[#4B5158]">{scorecard.nonStriker.name}</span>
                <span className="shrink-0 tabular-nums text-[#4B5158]">
                  <span className="font-medium text-[#111315]">{scorecard.nonStriker.runs}</span>
                  <span className="text-[#6C737C]">
                    {' '}({scorecard.nonStriker.balls}) · SR {scorecard.nonStriker.strikeRate.toFixed(0)}
                  </span>
                </span>
              </div>
            )}
          </div>

          {scorecard.currentBowler && (
            <div className="flex items-baseline justify-between gap-2 sm:border-l sm:border-[#111315]/10 sm:pl-8">
              <div className="min-w-0">
                <p className="truncate font-medium text-[#111315]">
                  {scorecard.currentBowler.name}
                </p>
                <p className="text-xs text-[#6C737C]">
                  Bowling · econ {scorecard.currentBowler.economy.toFixed(2)}
                </p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums text-[#111315]">
                {scorecard.currentBowler.wickets}/{scorecard.currentBowler.runs}
                <span className="font-normal text-[#6C737C]">
                  {' '}({scorecard.currentBowler.overs})
                </span>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Current over ball sequence */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3 rule-t">
        <div className="flex items-center gap-2.5 overflow-x-auto">
          <span className="shrink-0 text-xs font-medium text-[#4B5158]">
            Over {currentOverSummary?.over ?? scorecard.currentOver}
          </span>
          <div className="flex items-center gap-1.5">
            {thisOverBalls.map((lbl, idx) => (
              <span
                key={`${currentOverSummary?.over}-${idx}-${lbl}`}
                className={`animate-ball-pop inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-medium tabular-nums ${getBallToneClass(lbl, lbl.startsWith('W') && !lbl.startsWith('WD'))}`}
              >
                {lbl}
              </span>
            ))}
            {Array.from({ length: remainingLegalSlots }).map((_, i) => (
              <span
                key={`empty-${i}`}
                aria-hidden="true"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-[#111315]/20"
              />
            ))}
          </div>
        </div>
        <span className="text-xs text-[#4B5158] tabular-nums">
          {currentOverSummary?.runs ?? 0} runs this over
        </span>
      </div>
    </section>
  );
}
