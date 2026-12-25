import { CheckCircle2, Lock } from 'lucide-react';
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
  { value: '0-5', label: '0–5', hint: 'Quiet over' },
  { value: '6-10', label: '6–10', hint: 'Average' },
  { value: '11+', label: '11+', hint: 'Big over' },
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

  const targetInnings: 1 | 2 =
    scorecard.status === 'innings_break' ? 2 : scorecard.currentInnings;
  const targetOver = scorecard.status === 'innings_break' ? 1 : scorecard.currentOver + 1;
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
        text: `Saved ${bucket} runs for Innings ${targetInnings}, Over ${targetOver}.`,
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
    <div className="space-y-5">
      {/* Prediction picker */}
      <div className="pb-5 rule-b">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#111315]">Predict next over</h3>
          {canPredict ? (
            <span className="text-xs font-medium text-[#135D3B] tabular-nums">
              Inn {targetInnings}, Over {targetOver}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs text-[#6C737C]">
              <Lock className="h-3 w-3" /> Closed
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-[#6C737C]">
          10 pts exact, 3 pts adjacent bucket. Locks when the over begins.
        </p>

        {canPredict ? (
          existingForTarget ? (
            <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#E6F0EB] px-3 py-2.5 text-xs text-[#135D3B]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Picked <strong>{existingForTarget.bucket} runs</strong> for Inn {targetInnings}, Over{' '}
                {targetOver}. Scores after the over ends.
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
                  className="flex flex-col items-center justify-center rounded-lg border border-[#111315]/15 bg-white px-2 py-3 transition hover:border-[#135D3B] hover:bg-[#E6F0EB]/60 focus-visible:outline-2 focus-visible:outline-[#135D3B] disabled:opacity-50"
                >
                  <span className="font-[family-name:var(--font-display)] text-xl font-bold text-[#111315]">
                    {b.label}
                  </span>
                  <span className="text-[11px] text-[#6C737C]">{b.hint}</span>
                </button>
              ))}
            </div>
          )
        ) : (
          <p className="mt-3 rounded-lg bg-[#ECEAE3] px-3 py-2.5 text-xs text-[#4B5158]">
            All overs in this innings have started. Next window opens automatically.
          </p>
        )}

        {!user && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-3 w-full rounded-lg bg-[#0F4C35] py-2 text-xs font-semibold text-white hover:bg-[#0B3B29] transition"
          >
            Sign in to predict
          </button>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-2.5 text-xs ${
              feedback.tone === 'ok' ? 'text-[#135D3B]' : 'text-[#B42318]'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {/* My picks */}
      {predictions.length > 0 && (
        <div className="pb-4 rule-b">
          <h4 className="mb-2 text-xs font-semibold text-[#4B5158]">Your picks</h4>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {[...predictions].reverse().map((p) => (
              <div
                key={p.id}
                className="flex items-baseline justify-between text-xs tabular-nums"
              >
                <span className="text-[#4B5158]">
                  Inn {p.innings}, Ov {p.over} ·{' '}
                  <strong className="text-[#111315]">{p.bucket}</strong>
                </span>
                {p.scored ? (
                  <span
                    className={`font-semibold ${
                      p.pointsAwarded === 10
                        ? 'text-[#135D3B]'
                        : p.pointsAwarded === 3
                          ? 'text-[#A16207]'
                          : 'text-[#6C737C]'
                    }`}
                  >
                    +{p.pointsAwarded} pts ({p.actualRuns}r)
                  </span>
                ) : (
                  <span className="text-[#6C737C]">Pending</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Leaderboard */}
      <div>
        <h3 className="mb-2.5 text-sm font-semibold text-[#111315]">Leaderboard</h3>
        {leaderboard.length === 0 ? (
          <p className="py-4 text-xs text-[#6C737C]">
            No scored predictions yet.
          </p>
        ) : (
          <ul className="divide-y divide-[#111315]/10">
            {leaderboard.map((entry) => (
              <li
                key={entry.userId}
                className={`flex items-baseline justify-between py-2.5 text-sm ${
                  entry.userId === user?.id ? 'font-medium' : ''
                }`}
              >
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <span
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                      entry.rank === 1
                        ? 'bg-[#D97706] text-white'
                        : entry.rank === 2
                          ? 'bg-[#475569] text-white'
                          : entry.rank === 3
                            ? 'bg-[#9A3412] text-white'
                            : 'bg-[#E8ECEA] text-[#43504A]'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[#111315]">
                      {entry.name}
                      {entry.userId === user?.id && (
                        <span className="ml-1.5 text-xs font-normal text-[#135D3B]">(you)</span>
                      )}
                    </p>
                    <p className="text-xs text-[#6C737C] tabular-nums">
                      {entry.exactHits} exact · {entry.nearHits} close · {entry.totalPredictions} picks
                    </p>
                  </div>
                </div>
                <span className="ml-2 font-[family-name:var(--font-display)] text-base font-bold text-[#111315] tabular-nums">
                  {entry.points}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
