import pg from 'pg';
import type {
  BallRecord,
  ChatMessageRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  PredictionBucket,
  PredictionRecord,
  PushSubscriptionRecord,
  Role,
  UserRecord,
} from '../types.js';
import type { CreateChatInput, CreatePredictionInput, CreateUserInput, Database } from './types.js';

const { Pool } = pg;

export class PostgresAdapter implements Database {
  readonly kind = 'postgres' as const;
  private pool: pg.Pool;

  constructor(connectionString: string) {
    const needsSsl =
      /neon\.tech|supabase\.co|render\.com|railway\.app|sslmode=require/i.test(connectionString);
    this.pool = new Pool({
      connectionString,
      max: 20,
      idleTimeoutMillis: 30_000,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('fan', 'admin')),
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        venue TEXT NOT NULL,
        format TEXT NOT NULL,
        overs_per_innings INTEGER NOT NULL,
        team_a_json JSONB NOT NULL,
        team_b_json JSONB NOT NULL,
        status TEXT NOT NULL,
        current_cycle INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS balls (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        batting_team TEXT NOT NULL,
        bowling_team TEXT NOT NULL,
        batter TEXT NOT NULL,
        non_striker TEXT NOT NULL,
        bowler TEXT NOT NULL,
        runs_off_bat INTEGER NOT NULL,
        extra_type TEXT NOT NULL,
        extra_runs INTEGER NOT NULL,
        total_runs INTEGER NOT NULL,
        is_legal BOOLEAN NOT NULL,
        is_wicket BOOLEAN NOT NULL,
        wicket_type TEXT,
        dismissed_batter TEXT,
        label TEXT NOT NULL,
        commentary TEXT,
        ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(match_id, seq)
      );
      CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, seq);

      CREATE TABLE IF NOT EXISTS predictions (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL,
        actual_runs INTEGER,
        actual_bucket TEXT,
        points_awarded INTEGER,
        scored BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(match_id, cycle, user_id, innings, over_num)
      );
      CREATE INDEX IF NOT EXISTS idx_pred_lookup ON predictions(match_id, cycle, innings, over_num, scored);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, created_at);

      CREATE TABLE IF NOT EXISTS innings_summaries (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        batting_team TEXT NOT NULL,
        score_line TEXT NOT NULL,
        headline TEXT NOT NULL,
        highlights_json JSONB NOT NULL,
        ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(match_id, cycle, innings)
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        user_id TEXT,
        match_id TEXT,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private mapUser(row: Record<string, unknown>): UserRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as Role,
      passwordHash: String(row.password_hash),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  private mapMatch(row: Record<string, unknown>): MatchRecord {
    return {
      id: String(row.id),
      title: String(row.title),
      subtitle: String(row.subtitle),
      venue: String(row.venue),
      format: String(row.format),
      oversPerInnings: Number(row.overs_per_innings),
      teamA: typeof row.team_a_json === 'string' ? JSON.parse(row.team_a_json) : row.team_a_json,
      teamB: typeof row.team_b_json === 'string' ? JSON.parse(row.team_b_json) : row.team_b_json,
      status: String(row.status) as MatchRecord['status'],
      currentCycle: Number(row.current_cycle),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  private mapBall(row: Record<string, unknown>): BallRecord {
    return {
      id: String(row.id),
      matchId: String(row.match_id),
      cycle: Number(row.cycle),
      seq: Number(row.seq),
      innings: Number(row.innings) as 1 | 2,
      over: Number(row.over_num),
      ballInOver: Number(row.ball_in_over),
      battingTeam: String(row.batting_team),
      bowlingTeam: String(row.bowling_team),
      batter: String(row.batter),
      nonStriker: String(row.non_striker),
      bowler: String(row.bowler),
      runsOffBat: Number(row.runs_off_bat),
      extraType: String(row.extra_type) as BallRecord['extraType'],
      extraRuns: Number(row.extra_runs),
      totalRuns: Number(row.total_runs),
      isLegal: Boolean(row.is_legal),
      isWicket: Boolean(row.is_wicket),
      wicketType: row.wicket_type ? String(row.wicket_type) : null,
      dismissedBatter: row.dismissed_batter ? String(row.dismissed_batter) : null,
      label: String(row.label),
      commentary: row.commentary ? String(row.commentary) : null,
      aiGenerated: Boolean(row.ai_generated),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  private mapPrediction(row: Record<string, unknown>): PredictionRecord {
    return {
      id: String(row.id),
      matchId: String(row.match_id),
      cycle: Number(row.cycle),
      userId: String(row.user_id),
      userName: row.user_name ? String(row.user_name) : undefined,
      innings: Number(row.innings) as 1 | 2,
      over: Number(row.over_num),
      bucket: String(row.bucket) as PredictionBucket,
      actualRuns: row.actual_runs === null ? null : Number(row.actual_runs),
      actualBucket: row.actual_bucket ? (String(row.actual_bucket) as PredictionBucket) : null,
      pointsAwarded: row.points_awarded === null ? null : Number(row.points_awarded),
      scored: Boolean(row.scored),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE id = $1', [id]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const res = await this.pool.query(
      'INSERT INTO users (id, email, name, role, password_hash) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [input.id, input.email.toLowerCase(), input.name, input.role, input.passwordHash],
    );
    return this.mapUser(res.rows[0]);
  }

  async listMatches(): Promise<MatchRecord[]> {
    const res = await this.pool.query('SELECT * FROM matches ORDER BY created_at ASC');
    return res.rows.map((r) => this.mapMatch(r));
  }

  async getMatch(id: string): Promise<MatchRecord | null> {
    const res = await this.pool.query('SELECT * FROM matches WHERE id = $1', [id]);
    return res.rows[0] ? this.mapMatch(res.rows[0]) : null;
  }

  async upsertMatch(match: MatchRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO matches (id, title, subtitle, venue, format, overs_per_innings, team_a_json, team_b_json, status, current_cycle, last_seq)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, 0)
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         subtitle = EXCLUDED.subtitle,
         venue = EXCLUDED.venue,
         format = EXCLUDED.format,
         overs_per_innings = EXCLUDED.overs_per_innings,
         team_a_json = EXCLUDED.team_a_json,
         team_b_json = EXCLUDED.team_b_json`,
      [
        match.id,
        match.title,
        match.subtitle,
        match.venue,
        match.format,
        match.oversPerInnings,
        JSON.stringify(match.teamA),
        JSON.stringify(match.teamB),
        match.status,
        match.currentCycle,
      ],
    );
  }

  async updateMatchState(id: string, status: MatchRecord['status'], currentCycle: number): Promise<void> {
    await this.pool.query(
      'UPDATE matches SET status = $1, current_cycle = $2 WHERE id = $3',
      [status, currentCycle, id],
    );
  }

  async getNextSeq(matchId: string): Promise<number> {
    const res = await this.pool.query(
      'UPDATE matches SET last_seq = last_seq + 1 WHERE id = $1 RETURNING last_seq',
      [matchId],
    );
    if (!res.rows[0]) throw new Error(`Match not found: ${matchId}`);
    return Number(res.rows[0].last_seq);
  }

  async insertBall(ball: BallRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO balls (
         id, match_id, cycle, seq, innings, over_num, ball_in_over,
         batting_team, bowling_team, batter, non_striker, bowler,
         runs_off_bat, extra_type, extra_runs, total_runs,
         is_legal, is_wicket, wicket_type, dismissed_batter,
         label, commentary, ai_generated, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
      [
        ball.id,
        ball.matchId,
        ball.cycle,
        ball.seq,
        ball.innings,
        ball.over,
        ball.ballInOver,
        ball.battingTeam,
        ball.bowlingTeam,
        ball.batter,
        ball.nonStriker,
        ball.bowler,
        ball.runsOffBat,
        ball.extraType,
        ball.extraRuns,
        ball.totalRuns,
        ball.isLegal,
        ball.isWicket,
        ball.wicketType,
        ball.dismissedBatter,
        ball.label,
        ball.commentary,
        ball.aiGenerated,
        ball.createdAt,
      ],
    );
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    aiGenerated: boolean,
  ): Promise<void> {
    await this.pool.query(
      'UPDATE balls SET commentary = $1, ai_generated = $2 WHERE match_id = $3 AND seq = $4',
      [commentary, aiGenerated, matchId, seq],
    );
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3',
      [matchId, sinceSeq, limit],
    );
    return res.rows.map((r) => this.mapBall(r));
  }

  async getCycleBalls(matchId: string, cycle: number): Promise<BallRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC',
      [matchId, cycle],
    );
    return res.rows.map((r) => this.mapBall(r));
  }

  async pruneOldCycles(matchId: string, keepFromCycle: number): Promise<void> {
    await this.pool.query('DELETE FROM balls WHERE match_id = $1 AND cycle < $2', [
      matchId,
      keepFromCycle,
    ]);
  }

  async createPrediction(input: CreatePredictionInput): Promise<PredictionRecord> {
    const res = await this.pool.query(
      `INSERT INTO predictions (id, match_id, cycle, user_id, innings, over_num, bucket)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [input.id, input.matchId, input.cycle, input.userId, input.innings, input.over, input.bucket],
    );
    return this.mapPrediction(res.rows[0]);
  }

  async getUserPredictions(
    matchId: string,
    cycle: number,
    userId: string,
  ): Promise<PredictionRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM predictions WHERE match_id = $1 AND cycle = $2 AND user_id = $3 ORDER BY innings ASC, over_num ASC',
      [matchId, cycle, userId],
    );
    return res.rows.map((r) => this.mapPrediction(r));
  }

  async getUnscoredPredictionsForOver(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
  ): Promise<PredictionRecord[]> {
    const res = await this.pool.query(
      `SELECT p.*, u.name as user_name
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1 AND p.cycle = $2 AND p.innings = $3 AND p.over_num = $4 AND p.scored = FALSE`,
      [matchId, cycle, innings, over],
    );
    return res.rows.map((r) => this.mapPrediction(r));
  }

  async scorePrediction(
    id: string,
    actualRuns: number,
    actualBucket: PredictionBucket,
    pointsAwarded: number,
  ): Promise<void> {
    await this.pool.query(
      'UPDATE predictions SET actual_runs = $1, actual_bucket = $2, points_awarded = $3, scored = TRUE WHERE id = $4',
      [actualRuns, actualBucket, pointsAwarded, id],
    );
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const res = await this.pool.query(
      `SELECT
         p.user_id,
         u.name,
         COALESCE(SUM(p.points_awarded), 0) AS points,
         SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END) AS exact_hits,
         SUM(CASE WHEN p.points_awarded = 3 THEN 1 ELSE 0 END) AS near_hits,
         COUNT(*) AS total_predictions,
         SUM(CASE WHEN p.scored = TRUE THEN 1 ELSE 0 END) AS scored_predictions
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY p.user_id, u.name
       ORDER BY points DESC, exact_hits DESC, u.name ASC
       LIMIT 50`,
      [matchId],
    );

    return res.rows.map((r, i) => {
      const exactHits = Number(r.exact_hits ?? 0);
      const scoredPredictions = Number(r.scored_predictions ?? 0);
      return {
        rank: i + 1,
        userId: String(r.user_id),
        name: String(r.name),
        points: Number(r.points ?? 0),
        exactHits,
        nearHits: Number(r.near_hits ?? 0),
        totalPredictions: Number(r.total_predictions ?? 0),
        scoredPredictions,
        accuracy:
          scoredPredictions > 0 ? Math.round((exactHits / scoredPredictions) * 100) : 0,
      };
    });
  }

  async insertChatMessage(input: CreateChatInput): Promise<ChatMessageRecord> {
    const res = await this.pool.query(
      `INSERT INTO chat_messages (id, match_id, user_id, user_name, role, text)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [input.id, input.matchId, input.userId, input.userName, input.role, input.text],
    );
    const r = res.rows[0];
    return {
      id: String(r.id),
      matchId: String(r.match_id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      role: String(r.role) as Role,
      text: String(r.text),
      createdAt: new Date(String(r.created_at)).toISOString(),
    };
  }

  async getRecentChat(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM (
         SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY created_at DESC LIMIT $2
       ) sub ORDER BY created_at ASC`,
      [matchId, limit],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      matchId: String(r.match_id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      role: String(r.role) as Role,
      text: String(r.text),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async insertInningsSummary(summary: InningsSummaryRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO innings_summaries (id, match_id, cycle, innings, batting_team, score_line, headline, highlights_json, ai_generated, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
       ON CONFLICT (match_id, cycle, innings) DO UPDATE SET
         headline = EXCLUDED.headline,
         highlights_json = EXCLUDED.highlights_json,
         ai_generated = EXCLUDED.ai_generated`,
      [
        summary.id,
        summary.matchId,
        summary.cycle,
        summary.innings,
        summary.battingTeam,
        summary.scoreLine,
        summary.headline,
        JSON.stringify(summary.highlights),
        summary.aiGenerated,
        summary.createdAt,
      ],
    );
  }

  async getInningsSummaries(matchId: string, cycle?: number): Promise<InningsSummaryRecord[]> {
    const res = cycle !== undefined
      ? await this.pool.query(
          'SELECT * FROM innings_summaries WHERE match_id = $1 AND cycle = $2 ORDER BY innings ASC',
          [matchId, cycle],
        )
      : await this.pool.query(
          'SELECT * FROM innings_summaries WHERE match_id = $1 ORDER BY cycle DESC, innings ASC LIMIT 10',
          [matchId],
        );
    return res.rows.map((r) => ({
      id: String(r.id),
      matchId: String(r.match_id),
      cycle: Number(r.cycle),
      innings: Number(r.innings) as 1 | 2,
      battingTeam: String(r.batting_team),
      scoreLine: String(r.score_line),
      headline: String(r.headline),
      highlights: (typeof r.highlights_json === 'string'
        ? JSON.parse(r.highlights_json)
        : r.highlights_json) as [string, string, string],
      aiGenerated: Boolean(r.ai_generated),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async upsertPushSubscription(sub: Omit<PushSubscriptionRecord, 'createdAt'>): Promise<void> {
    await this.pool.query(
      `INSERT INTO push_subscriptions (endpoint, user_id, match_id, p256dh, auth)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         match_id = EXCLUDED.match_id,
         p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth`,
      [sub.endpoint, sub.userId, sub.matchId, sub.p256dh, sub.auth],
    );
  }

  async deletePushSubscription(endpoint: string): Promise<void> {
    await this.pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
  }

  async listPushSubscriptions(matchId?: string): Promise<PushSubscriptionRecord[]> {
    const res = matchId
      ? await this.pool.query(
          'SELECT * FROM push_subscriptions WHERE match_id IS NULL OR match_id = $1',
          [matchId],
        )
      : await this.pool.query('SELECT * FROM push_subscriptions');
    return res.rows.map((r) => ({
      endpoint: String(r.endpoint),
      userId: r.user_id ? String(r.user_id) : null,
      matchId: r.match_id ? String(r.match_id) : null,
      p256dh: String(r.p256dh),
      auth: String(r.auth),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }
}
