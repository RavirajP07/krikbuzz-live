import type { Database } from '../db/types.js';
import {
  computeMatchScorecard,
  getBucketForRuns,
  scorePredictionBucket,
} from '../engine/scorecard.js';
import { generateNextBall, type SimulatedOutcomeOverride } from '../engine/simulator.js';
import type { BallRecord, MatchRecord, MatchScorecard } from '../types.js';
import { generateBallCommentary, generateInningsSummary } from './ai.js';
import type { EventBus } from './bus.js';
import type { PushNotificationService } from './push.js';
import { config } from '../config.js';

export interface StepResult {
  ball: BallRecord;
  scorecard: MatchScorecard;
  inningsEnded: boolean;
  matchCompleted: boolean;
}

/**
 * Coordinates live delivery generation, persistence, sub-second WS fan-out,
 * prediction scoring, non-blocking AI commentary, innings summaries (G2),
 * wicket Web Push alerts (Bonus), and infinite demo match looping.
 */
export class LiveMatchService {
  private timers = new Map<string, NodeJS.Timeout>();
  private pausedMatches = new Set<string>();
  private busyMatches = new Set<string>();
  private resetPendingAt = new Map<string, number>();

  constructor(
    private readonly db: Database,
    private readonly bus: EventBus,
    private readonly push: PushNotificationService,
  ) {}

  isPaused(matchId: string): boolean {
    return this.pausedMatches.has(matchId);
  }

  startAutoSimulator(matchId: string): void {
    if (this.timers.has(matchId)) return;
    const intervalMs = Math.max(1200, config.simulatorIntervalMs);
    const timer = setInterval(() => {
      if (this.pausedMatches.has(matchId)) return;
      this.tick(matchId).catch((err) => {
        console.error(`[sim:${matchId}] tick error:`, err);
      });
    }, intervalMs);
    this.timers.set(matchId, timer);
    console.log(`[sim] Started live simulator for match "${matchId}" (${intervalMs}ms interval)`);
  }

  stopAutoSimulator(matchId: string): void {
    const timer = this.timers.get(matchId);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(matchId);
    }
  }

  pause(matchId: string): void {
    this.pausedMatches.add(matchId);
  }

  resume(matchId: string): void {
    this.pausedMatches.delete(matchId);
  }

  stopAll(): void {
    for (const id of Array.from(this.timers.keys())) {
      this.stopAutoSimulator(id);
    }
  }

  /** Self-healing startup helper: fills any balls whose async commentary missed completion before restart. */
  async backfillMissingCommentary(matchId: string): Promise<void> {
    const state = await this.getScorecard(matchId);
    if (!state) return;
    const missing = state.balls.filter((b) => !b.commentary);
    if (missing.length === 0) return;

    for (const ball of missing) {
      const upToBall = state.balls.filter((b) => b.seq <= ball.seq);
      const snap = computeMatchScorecard(state.match, upToBall);
      this.fireCommentaryJob(ball, snap);
    }
  }

  async getScorecard(matchId: string): Promise<{ match: MatchRecord; scorecard: MatchScorecard; balls: BallRecord[] } | null> {
    const match = await this.db.getMatch(matchId);
    if (!match) return null;
    const balls = await this.db.getCycleBalls(matchId, match.currentCycle);
    const scorecard = computeMatchScorecard(match, balls);
    return { match, scorecard, balls };
  }

  async resetCycle(matchId: string): Promise<{ match: MatchRecord; scorecard: MatchScorecard }> {
    const match = await this.db.getMatch(matchId);
    if (!match) throw new Error(`Match not found: ${matchId}`);

    const nextCycle = match.currentCycle + 1;
    await this.db.updateMatchState(matchId, 'live', nextCycle);
    // Keep last 2 cycles of balls so recent reconnects still replay cleanly while bounding DB growth
    await this.db.pruneOldCycles(matchId, Math.max(1, nextCycle - 1));
    this.resetPendingAt.delete(matchId);

    const updatedMatch = (await this.db.getMatch(matchId))!;
    const scorecard = computeMatchScorecard(updatedMatch, []);

    await this.bus.publish(matchId, {
      type: 'match_reset',
      matchId,
      cycle: nextCycle,
      lastSeq: scorecard.lastSeq,
      message: `New match cycle #${nextCycle} started!`,
    });
    await this.bus.publish(matchId, { type: 'scorecard', matchId, scorecard });
    return { match: updatedMatch, scorecard };
  }

  async tick(matchId: string, override?: SimulatedOutcomeOverride): Promise<StepResult | null> {
    if (this.busyMatches.has(matchId)) return null;
    this.busyMatches.add(matchId);

    try {
      const match = await this.db.getMatch(matchId);
      if (!match) return null;

      const cycleBalls = await this.db.getCycleBalls(matchId, match.currentCycle);
      const currentScorecard = computeMatchScorecard(match, cycleBalls);

      // Pause briefly after match completion so fans can see the result & summary before looping
      if (currentScorecard.status === 'completed') {
        const now = Date.now();
        const completedAt = this.resetPendingAt.get(matchId);
        if (!override && (!completedAt || now - completedAt < 10_000)) {
          if (!completedAt) this.resetPendingAt.set(matchId, now);
          return null;
        }
        await this.resetCycle(matchId);
        const freshMatch = (await this.db.getMatch(matchId))!;
        return this.deliverBall(freshMatch, [], override);
      }

      return this.deliverBall(match, cycleBalls, override);
    } finally {
      this.busyMatches.delete(matchId);
    }
  }

  private async deliverBall(
    match: MatchRecord,
    cycleBalls: BallRecord[],
    override?: SimulatedOutcomeOverride,
  ): Promise<StepResult | null> {
    const nextSeq = await this.db.getNextSeq(match.id);
    const step = generateNextBall(match, cycleBalls, nextSeq, override);
    if (!step) return null;

    const { ball, inningsEnded, matchCompleted, overCompleted, completedOverNumber } = step;

    // 1. Persist ball immediately
    await this.db.insertBall(ball);
    const allCycleBalls = [...cycleBalls, ball];
    const scorecard = computeMatchScorecard(match, allCycleBalls);

    // 2. Fan out ball + scorecard IMMEDIATELY — never wait on status write or LLM!
    await this.bus.publish(match.id, { ...ball, type: 'ball' });
    await this.bus.publish(match.id, { type: 'scorecard', matchId: match.id, scorecard });

    // Update match status asynchronously if changed
    if (scorecard.status !== match.status) {
      this.db.updateMatchState(match.id, scorecard.status, match.currentCycle).catch((err) =>
        console.error('[match] status update failed:', err),
      );
    }

    if (matchCompleted) {
      this.resetPendingAt.set(match.id, Date.now());
    }

    // 3. Score predictions immediately when an over finishes (6th legal ball)
    if (overCompleted) {
      this.scoreOverPredictions(match.id, match.currentCycle, ball.innings, completedOverNumber, allCycleBalls).catch(
        (err) => console.error('[predictions] Scoring failed:', err),
      );
    }

    // 4. Fire non-blocking AI commentary generation (M6a)
    this.fireCommentaryJob(ball, scorecard);

    // 5. Fire non-blocking AI innings summary when an innings completes (G2)
    if (inningsEnded) {
      const innCard = ball.innings === 1 ? scorecard.innings1 : scorecard.innings2;
      if (innCard) {
        this.fireInningsSummaryJob(match.id, match.currentCycle, innCard);
      }
    }

    // 6. Fire non-blocking Web Push alert on wicket (Bonus)
    if (ball.isWicket) {
      this.push
        .notifyWicket({
          matchId: match.id,
          seq: ball.seq,
          title: `WICKET! ${ball.dismissedBatter || ball.batter} OUT`,
          body: `${ball.battingTeam} ${scorecard.runs}/${scorecard.wickets} (${scorecard.overs} ov) · ${ball.bowler} strikes (${ball.wicketType || 'out'})`,
        })
        .catch(() => {});
    }

    return { ball, scorecard, inningsEnded, matchCompleted };
  }

  private async scoreOverPredictions(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    cycleBalls: BallRecord[],
  ): Promise<void> {
    const overBalls = cycleBalls.filter((b) => b.innings === innings && b.over === over);
    const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
    const actualBucket = getBucketForRuns(actualRuns);

    const pending = await this.db.getUnscoredPredictionsForOver(matchId, cycle, innings, over);
    if (pending.length === 0) return;

    const updates: Array<{ userId: string; userName: string; bucket: string; pointsAwarded: number }> = [];
    for (const pred of pending) {
      const pts = scorePredictionBucket(pred.bucket, actualBucket);
      await this.db.scorePrediction(pred.id, actualRuns, actualBucket, pts);
      updates.push({
        userId: pred.userId,
        userName: pred.userName || 'Fan',
        bucket: pred.bucket,
        pointsAwarded: pts,
      });
    }

    await this.bus.publish(matchId, {
      type: 'prediction_scored',
      matchId,
      innings,
      over,
      actualRuns,
      actualBucket,
      updates,
    });
  }

  private fireCommentaryJob(ball: BallRecord, scorecard: MatchScorecard): void {
    setImmediate(async () => {
      try {
        const { commentary, aiGenerated } = await generateBallCommentary(ball, scorecard);
        await this.db.updateBallCommentary(ball.matchId, ball.seq, commentary, aiGenerated);
        await this.bus.publish(ball.matchId, {
          type: 'commentary',
          matchId: ball.matchId,
          seq: ball.seq,
          commentary,
          aiGenerated,
        });
      } catch (err) {
        console.error('[ai:commentary] Error:', err);
      }
    });
  }

  private fireInningsSummaryJob(
    matchId: string,
    cycle: number,
    innCard: MatchScorecard['innings1'],
  ): void {
    setImmediate(async () => {
      try {
        const summary = await generateInningsSummary(matchId, cycle, innCard);
        await this.db.insertInningsSummary(summary);
        await this.bus.publish(matchId, {
          type: 'innings_summary',
          matchId,
          summary,
        });
      } catch (err) {
        console.error('[ai:summary] Error:', err);
      }
    });
  }
}
