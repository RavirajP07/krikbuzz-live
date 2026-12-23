import { Radio, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { BallItem } from '../lib/types';

interface BallFeedProps {
  balls: BallItem[];
  loading: boolean;
}

type FeedFilter = 'all' | 'boundaries' | 'wickets' | 'extras';

function outcomeBadgeClass(ball: BallItem): string {
  if (ball.isWicket) return 'bg-rose-500 text-white shadow-sm shadow-rose-500/30';
  if (ball.label === '6') return 'bg-amber-400 text-slate-950 font-extrabold';
  if (ball.label === '4') return 'bg-sky-400 text-slate-950 font-extrabold';
  if (ball.extraType === 'wide' || ball.extraType === 'noball')
    return 'bg-purple-500/25 text-purple-200 border border-purple-400/40';
  if (ball.totalRuns === 0) return 'bg-slate-800 text-slate-400 border border-slate-700/70';
  return 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35';
}

function leftAccentClass(ball: BallItem): string {
  if (ball.isWicket) return 'border-l-rose-500';
  if (ball.label === '6') return 'border-l-amber-400';
  if (ball.label === '4') return 'border-l-sky-400';
  if (ball.extraType !== 'none') return 'border-l-purple-400';
  if (ball.totalRuns > 0) return 'border-l-emerald-400/80';
  return 'border-l-slate-700';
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
      <div className="space-y-3" aria-label="Loading ball-by-ball commentary">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="skeleton-shimmer h-20 rounded-xl border border-slate-800/80"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Filter Pills */}
      {ordered.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter deliveries">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'boundaries', label: '4s & 6s' },
              { id: 'wickets', label: 'Wickets' },
              { id: 'extras', label: 'Extras' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                filter === f.id
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              <span>{f.label}</span>
              <span className="rounded-full bg-slate-800/90 px-1.5 text-[10px] text-slate-300 tabular-nums">
                {counts[f.id]}
              </span>
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/30 px-6 py-12 text-center">
          <Radio className="h-8 w-8 text-emerald-400/70" />
          <p className="mt-3 text-sm font-medium text-slate-200">
            {ordered.length === 0 ? 'Waiting for first delivery...' : `No ${filter} yet`}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {ordered.length === 0
              ? 'Balls stream live over WebSocket every ~2.5 seconds.'
              : 'Switch back to All to see the complete live feed.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5" role="feed" aria-label="Live ball-by-ball commentary">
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
                  <div className="mb-2 mt-3 first:mt-0 flex items-center gap-2.5">
                    <span className="h-px flex-1 bg-slate-800/80" />
                    <span className="inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900/80 px-3 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400 tabular-nums">
                      <span>
                        Inn {ball.innings} · Over {ball.over} ({ball.battingTeam})
                      </span>
                      <span className="text-emerald-400">{overRuns}r</span>
                      {overWkts > 0 && <span className="text-rose-400">{overWkts}w</span>}
                    </span>
                    <span className="h-px flex-1 bg-slate-800/80" />
                  </div>
                )}

                <article
                  className={`animate-ball-pop stadium-card rounded-xl border-l-[3px] p-3.5 transition-colors hover:border-slate-700/80 ${leftAccentClass(ball)} ${
                    ball.isWicket
                      ? 'bg-gradient-to-r from-rose-950/35 to-[#0D1522]'
                      : ball.label === '6'
                        ? 'bg-gradient-to-r from-amber-950/25 to-[#0D1522]'
                        : ball.label === '4'
                          ? 'bg-gradient-to-r from-sky-950/25 to-[#0D1522]'
                          : ''
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
                      <span
                        className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-xs font-semibold tabular-nums ${outcomeBadgeClass(ball)}`}
                      >
                        {ball.label}
                      </span>
                      <span className="text-[10px] font-medium text-slate-500 tabular-nums">
                        {ovLabel}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-100">
                          {ball.bowler}{' '}
                          <span className="font-normal text-slate-500">to</span> {ball.batter}
                        </p>
                        <div className="flex items-center gap-1.5">
                          {ball.replayed && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-400">
                              Synced
                            </span>
                          )}
                          {ball.commentary && (
                            <span
                              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                                ball.aiGenerated
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                              title={
                                ball.aiGenerated
                                  ? 'Generated by Gemini AI'
                                  : 'Grounded live feed commentary'
                              }
                            >
                              <Sparkles className="h-2.5 w-2.5" />
                              {ball.aiGenerated ? 'AI' : 'Live'}
                            </span>
                          )}
                          <span className="text-[10px] text-slate-600 tabular-nums">
                            #{ball.seq}
                          </span>
                        </div>
                      </div>

                      {ball.commentary ? (
                        <p className="mt-1.5 text-[13px] leading-relaxed text-slate-300">
                          {ball.commentary}
                        </p>
                      ) : (
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs italic text-slate-500">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/70 animate-pulse" />
                          Generating commentary...
                        </p>
                      )}
                    </div>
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
