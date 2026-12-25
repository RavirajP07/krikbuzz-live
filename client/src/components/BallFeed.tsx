import { useState } from 'react';
import type { BallItem } from '../lib/types';

interface BallFeedProps {
  balls: BallItem[];
  loading: boolean;
}

type FeedFilter = 'all' | 'boundaries' | 'wickets' | 'extras';

function outcomeBadgeClass(ball: BallItem): string {
  if (ball.isWicket) return 'bg-[#C81E1E] text-white font-semibold';
  if (ball.label === '6') return 'bg-[#D97706] text-white font-semibold';
  if (ball.label === '4') return 'bg-[#1D4ED8] text-white font-semibold';
  if (ball.extraType === 'wide' || ball.extraType === 'noball')
    return 'bg-[#F3E8FF] text-[#7E22CE] font-medium border border-[#D8B4FE]';
  if (ball.totalRuns === 0) return 'bg-[#E8ECEA] text-[#43504A]';
  return 'bg-[#157347] text-white font-medium';
}

export function BallFeed({ balls, loading }: BallFeedProps) {
  const [filter, setFilter] = useState<FeedFilter>('all');
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  const counts = {
    all: ordered.length,
    boundaries: ordered.filter((b) => b.runsOffBat === 4 || b.runsOffBat === 6).length,
    wickets: ordered.filter((b) => b.isWicket).length,
    extras: ordered.filter((b) => b.extraType !== 'none').length,
  };

  const filtered = ordered.filter((b) => {
    if (filter === 'boundaries') return b.runsOffBat === 4 || b.runsOffBat === 6;
    if (filter === 'wickets') return b.isWicket;
    if (filter === 'extras') return b.extraType !== 'none';
    return true;
  });

  if (loading && ordered.length === 0) {
    return (
      <div className="space-y-3 py-2" aria-label="Loading ball-by-ball commentary">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton-shimmer h-14 rounded-lg" />
        ))}
      </div>
    );
  }

  return (
    <div>
      {/* Plain text filter tabs */}
      {ordered.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-4 pb-2.5 rule-b text-xs"
          role="group"
          aria-label="Filter deliveries"
        >
          {(
            [
              { id: 'all', label: 'All balls' },
              { id: 'boundaries', label: 'Fours & sixes' },
              { id: 'wickets', label: 'Wickets' },
              { id: 'extras', label: 'Extras' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`inline-flex items-baseline gap-1 transition-colors ${
                filter === f.id
                  ? 'font-semibold text-[#111315]'
                  : 'text-[#6C737C] hover:text-[#111315]'
              }`}
            >
              <span>{f.label}</span>
              <span className="text-[11px] tabular-nums text-[#6C737C]">{counts[f.id]}</span>
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-sm text-[#6C737C]">
          {ordered.length === 0
            ? 'Waiting for first delivery.'
            : `No ${filter === 'boundaries' ? 'boundaries' : filter} recorded yet.`}
        </div>
      ) : (
        <div role="feed" aria-label="Ball-by-ball commentary">
          {filtered.map((ball, idx) => {
            const ovLabel = ball.isLegal
              ? `${ball.over - 1}.${ball.ballInOver}`
              : `${ball.over - 1}.x`;
            const prevBall = filtered[idx - 1];
            const showOverDivider =
              filter === 'all' &&
              (!prevBall || prevBall.over !== ball.over || prevBall.innings !== ball.innings);

            const overBalls = ordered.filter(
              (ob) => ob.innings === ball.innings && ob.over === ball.over,
            );
            const overRuns = overBalls.reduce((s, ob) => s + ob.totalRuns, 0);
            const overWkts = overBalls.filter((ob) => ob.isWicket).length;

            return (
              <div key={ball.seq}>
                {showOverDivider && (
                  <div className="flex items-baseline justify-between bg-[#E2F2EA] px-3 py-1.5 text-xs font-semibold text-[#0F4C35] mt-3 first:mt-2 rounded-md tabular-nums">
                    <span>
                      Innings {ball.innings} · Over {ball.over} ({ball.battingTeam})
                    </span>
                    <span>
                      {overRuns} run{overRuns === 1 ? '' : 's'}
                      {overWkts > 0 ? `, ${overWkts} wicket${overWkts === 1 ? '' : 's'}` : ''}
                    </span>
                  </div>
                )}

                <article
                  className={`animate-ball-pop flex items-start gap-3.5 px-3 py-3.5 rule-b ${
                    ball.isWicket
                      ? 'bg-[#FDEAEA]/75 border-l-[3px] border-l-[#C81E1E]'
                      : ball.label === '6'
                        ? 'bg-[#FEF3DC]/55 border-l-[3px] border-l-[#D97706]'
                        : ball.label === '4'
                          ? 'bg-[#E5EDFF]/50 border-l-[3px] border-l-[#1D4ED8]'
                          : 'bg-white'
                  }`}
                >
                  <div className="flex w-10 shrink-0 flex-col items-center gap-1 pt-0.5">
                    <span className="text-xs font-medium text-[#4B5158] tabular-nums">
                      {ovLabel}
                    </span>
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-medium tabular-nums ${outcomeBadgeClass(ball)}`}
                    >
                      {ball.label}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-[#111315]">
                        {ball.bowler}{' '}
                        <span className="font-normal text-[#6C737C]">to</span> {ball.batter}
                      </p>
                      <span className="text-[11px] text-[#6C737C] tabular-nums">
                        {ball.replayed ? 'Synced · ' : ''}
                        {ball.aiGenerated ? 'AI · ' : ''}#{ball.seq}
                      </span>
                    </div>

                    {ball.commentary ? (
                      <p className="mt-1 text-sm leading-relaxed text-[#4B5158]">
                        {ball.commentary}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs italic text-[#6C737C]">
                        Writing commentary…
                      </p>
                    )}
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
