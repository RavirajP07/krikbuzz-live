import { CheckCircle2, Lock, Trophy } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import type {
  LeaderboardEntry,
  MatchScorecard,
  PredictionBucket,
  PredictionItem,
  PublicUser,
} from '../lib/types';

interface PredictionsPanelProps {
  matchId: string;
  scorecard: MatchScorecard;
  user: PublicUser | null;
  token: string | null;
  predictions: PredictionItem[];
  leaderboard: LeaderboardEntry[];
  onRequireAuth: () => void;
  onSubmitted: (item: PredictionItem) => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5', hint: 'Tight over' },
  { value: '6-10', label: '6–10', hint: 'Balanced' },
  { value: '11+', label: '11+', hint: 'Big over!' },
];

export function PredictionsPanel({
  matchId,
  scorecard,
  user,
  token,
  predictions,
  leaderboard,
  onRequireAuth,
  onSubmitted,
}: PredictionsPanelProps) {
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Target the next unstarted over in the active innings (or over 1 of innings 2 on innings break)
  const targetInnings: 1 | 2 =
    scorecard.status === 'innings_break' ? 2 : scorecard.currentInnings;
  const targetOver =
    scorecard.status === 'innings_break'
      ? 1
      : scorecard.currentOver + 1;
  const canPredict =
    scorecard.status !== 'completed' && targetOver <= scorecard.oversPerInnings;

  const existingForTarget = predictions.find(
    (p) => p.innings === targetInnings && p.over === targetOver,
  );

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    setSubmitting(bucket);
    setFeedback(null);
    try {
      const { prediction } = await api.submitPrediction(
        matchId,
        { innings: targetInnings, over: targetOver, bucket },
        token,
      );
      onSubmitted(prediction);
      setFeedback({
        tone: 'ok',
        text: `Locked "${bucket}" for Inn ${targetInnings}, Over ${targetOver}. Scored after over ends!`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Could not save prediction right now.';
      setFeedback({ tone: 'err', text: msg });
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0D1522] p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Predict Next Over Runs</h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              10 pts exact · 3 pts adjacent · locks when over starts
            </p>
          </div>
          {canPredict ? (
            <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300 border border-emerald-500/30">
              Inn {targetInnings} · Ov {targetOver}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-slate-400">
              <Lock className="h-3 w-3" /> Closed
            </span>
          )}
        </div>

        {canPredict ? (
          existingForTarget ? (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                You predicted <strong className="text-white">{existingForTarget.bucket} runs</strong>{' '}
                for Inn {targetInnings}, Over {targetOver}. Waiting for over to finish!
              </span>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {BUCKETS.map((b) => (
                <button
                  key={b.value}
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => handlePredict(b.value)}
                  className="group flex flex-col items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/70 px-2 py-3 transition-all hover:border-emerald-400 hover:bg-emerald-500/10 focus-visible:outline-2 focus-visible:outline-emerald-400 disabled:opacity-50"
                >
                  <span className="font-[family-name:var(--font-display)] text-lg font-bold text-white group-hover:text-emerald-300">
                    {b.label}
                  </span>
                  <span className="text-[10px] text-slate-400">{b.hint}</span>
                </button>
              ))}
            </div>
          )
        ) : (
          <p className="mt-3 rounded-xl bg-slate-900/60 px-3 py-2.5 text-xs text-slate-400">
            All overs in this innings have started. Next prediction window opens automatically.
          </p>
        )}

        {!user && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-3 w-full rounded-lg bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30"
          >
            Sign in to submit predictions
          </button>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-2.5 text-xs ${feedback.tone === 'ok' ? 'text-emerald-300' : 'text-rose-300'}`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {/* My Recent Predictions */}
      {predictions.length > 0 && (
        <div className="rounded-xl border border-slate-800/80 bg-[#0D1522] p-3.5">
          <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Your Picks (This Match)
          </h4>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {[...predictions].reverse().map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg bg-slate-900/60 px-3 py-1.5 text-xs tabular-nums"
              >
                <span className="text-slate-300">
                  Inn {p.innings} Ov {p.over} · <strong className="text-white">{p.bucket}</strong>
                </span>
                {p.scored ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      p.pointsAwarded === 10
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : p.pointsAwarded === 3
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    +{p.pointsAwarded} pts ({p.actualRuns}r)
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-500">Pending</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Leaderboard */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0D1522] overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-800/80 px-4 py-2.5">
          <Trophy className="h-4 w-4 text-amber-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Live Leaderboard
          </h3>
        </div>

        {leaderboard.length === 0 ? (
          <p className="p-4 text-center text-xs text-slate-500">
            No predictions scored yet. Make the first pick above!
          </p>
        ) : (
          <ul className="divide-y divide-slate-800/60">
            {leaderboard.map((entry) => (
              <li
                key={entry.userId}
                className={`flex items-center justify-between px-4 py-2.5 text-xs ${
                  entry.userId === user?.id ? 'bg-emerald-500/10' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      entry.rank === 1
                        ? 'bg-amber-400 text-slate-950'
                        : entry.rank === 2
                          ? 'bg-slate-300 text-slate-950'
                          : entry.rank === 3
                            ? 'bg-amber-700 text-white'
                            : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-100">
                      {entry.name}
                      {entry.userId === user?.id && (
                        <span className="ml-1 text-[10px] text-emerald-400">(you)</span>
                      )}
                    </p>
                    <p className="text-[10px] text-slate-500 tabular-nums">
                      {entry.exactHits} exact · {entry.nearHits} close · {entry.totalPredictions} picks
                    </p>
                  </div>
                </div>
                <span className="ml-2 font-[family-name:var(--font-display)] text-sm font-bold text-amber-300 tabular-nums">
                  {entry.points} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
