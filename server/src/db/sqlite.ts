import fs from 'node:fs';
import path from 'node:path';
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

interface SqliteStatement {
  run(...params: unknown[]): { changes: number };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Array<Record<string, unknown>>;
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

export class SqliteAdapter implements Database {
  readonly kind = 'sqlite' as const;
  private db!: SqliteDatabase;
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async init(): Promise<void> {
    if (this.filePath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    }
    // Dynamic import of Node's built-in node:sqlite (zero native addon builds)
    const modName = 'node:sqlite';
    const sqlite = (await import(modName)) as {
      DatabaseSync: new (file: string) => SqliteDatabase;
    };
    this.db = new sqlite.DatabaseSync(this.filePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA foreign_keys = ON;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('fan', 'admin')),
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        venue TEXT NOT NULL,
        format TEXT NOT NULL,
        overs_per_innings INTEGER NOT NULL,
        team_a_json TEXT NOT NULL,
        team_b_json TEXT NOT NULL,
        status TEXT NOT NULL,
        current_cycle INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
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
        is_legal INTEGER NOT NULL,
        is_wicket INTEGER NOT NULL,
        wicket_type TEXT,
        dismissed_batter TEXT,
        label TEXT NOT NULL,
        commentary TEXT,
        ai_generated INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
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
        scored INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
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
        created_at TEXT NOT NULL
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
        highlights_json TEXT NOT NULL,
        ai_generated INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(match_id, cycle, innings)
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        user_id TEXT,
        match_id TEXT,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  async close(): Promise<void> {
    this.db?.close();
  }

  private mapUser(row: Record<string, unknown>): UserRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as Role,
      passwordHash: String(row.password_hash),
      createdAt: String(row.created_at),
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
      teamA: JSON.parse(String(row.team_a_json)),
      teamB: JSON.parse(String(row.team_b_json)),
      status: String(row.status) as MatchRecord['status'],
      currentCycle: Number(row.current_cycle),
      createdAt: String(row.created_at),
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
      isLegal: Number(row.is_legal) === 1,
      isWicket: Number(row.is_wicket) === 1,
      wicketType: row.wicket_type ? String(row.wicket_type) : null,
      dismissedBatter: row.dismissed_batter ? String(row.dismissed_batter) : null,
      label: String(row.label),
      commentary: row.commentary ? String(row.commentary) : null,
      aiGenerated: Number(row.ai_generated) === 1,
      createdAt: String(row.created_at),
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
      actualRuns: row.actual_runs === null || row.actual_runs === undefined ? null : Number(row.actual_runs),
      actualBucket: row.actual_bucket ? (String(row.actual_bucket) as PredictionBucket) : null,
      pointsAwarded:
        row.points_awarded === null || row.points_awarded === undefined
          ? null
          : Number(row.points_awarded),
      scored: Number(row.scored) === 1,
      createdAt: String(row.created_at),
    };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
    return row ? this.mapUser(row) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    return row ? this.mapUser(row) : null;
  }

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(input.id, input.email.toLowerCase(), input.name, input.role, input.passwordHash, createdAt);
    return { ...input, email: input.email.toLowerCase(), createdAt };
  }

  async listMatches(): Promise<MatchRecord[]> {
    const rows = this.db.prepare('SELECT * FROM matches ORDER BY created_at ASC').all();
    return rows.map((r) => this.mapMatch(r));
  }

  async getMatch(id: string): Promise<MatchRecord | null> {
    const row = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(id);
    return row ? this.mapMatch(row) : null;
  }

  async upsertMatch(match: MatchRecord): Promise<void> {
    this.db
      .prepare(`
        INSERT INTO matches (id, title, subtitle, venue, format, overs_per_innings, team_a_json, team_b_json, status, current_cycle, last_seq, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          subtitle = excluded.subtitle,
          venue = excluded.venue,
          format = excluded.format,
          overs_per_innings = excluded.overs_per_innings,
          team_a_json = excluded.team_a_json,
          team_b_json = excluded.team_b_json
      `)
      .run(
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
        match.createdAt,
      );
  }

  async updateMatchState(
    id: string,
    status: MatchRecord['status'],
    currentCycle: number,
  ): Promise<void> {
    this.db
      .prepare('UPDATE matches SET status = ?, current_cycle = ? WHERE id = ?')
      .run(status, currentCycle, id);
  }

  async getNextSeq(matchId: string): Promise<number> {
    const row = this.db
      .prepare('UPDATE matches SET last_seq = last_seq + 1 WHERE id = ? RETURNING last_seq')
      .get(matchId);
    if (!row) {
      throw new Error(`Match not found: ${matchId}`);
    }
    return Number(row.last_seq);
  }

  async insertBall(ball: BallRecord): Promise<void> {
    this.db
      .prepare(`
        INSERT INTO balls (
          id, match_id, cycle, seq, innings, over_num, ball_in_over,
          batting_team, bowling_team, batter, non_striker, bowler,
          runs_off_bat, extra_type, extra_runs, total_runs,
          is_legal, is_wicket, wicket_type, dismissed_batter,
          label, commentary, ai_generated, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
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
        ball.isLegal ? 1 : 0,
        ball.isWicket ? 1 : 0,
        ball.wicketType,
        ball.dismissedBatter,
        ball.label,
        ball.commentary,
        ball.aiGenerated ? 1 : 0,
        ball.createdAt,
      );
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    aiGenerated: boolean,
  ): Promise<void> {
    this.db
      .prepare('UPDATE balls SET commentary = ?, ai_generated = ? WHERE match_id = ? AND seq = ?')
      .run(commentary, aiGenerated ? 1 : 0, matchId, seq);
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallRecord[]> {
    const rows = this.db
      .prepare(
        'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?',
      )
      .all(matchId, sinceSeq, limit);
    return rows.map((r) => this.mapBall(r));
  }

  async getCycleBalls(matchId: string, cycle: number): Promise<BallRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC')
      .all(matchId, cycle);
    return rows.map((r) => this.mapBall(r));
  }

  async pruneOldCycles(matchId: string, keepFromCycle: number): Promise<void> {
    this.db
      .prepare('DELETE FROM balls WHERE match_id = ? AND cycle < ?')
      .run(matchId, keepFromCycle);
  }

  async createPrediction(input: CreatePredictionInput): Promise<PredictionRecord> {
    const createdAt = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO predictions (id, match_id, cycle, user_id, innings, over_num, bucket, scored, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
      `)
      .run(
        input.id,
        input.matchId,
        input.cycle,
        input.userId,
        input.innings,
        input.over,
        input.bucket,
        createdAt,
      );
    return {
      ...input,
      actualRuns: null,
      actualBucket: null,
      pointsAwarded: null,
      scored: false,
      createdAt,
    };
  }

  async getUserPredictions(
    matchId: string,
    cycle: number,
    userId: string,
  ): Promise<PredictionRecord[]> {
    const rows = this.db
      .prepare(
        'SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND user_id = ? ORDER BY innings ASC, over_num ASC',
      )
      .all(matchId, cycle, userId);
    return rows.map((r) => this.mapPrediction(r));
  }

  async getUnscoredPredictionsForOver(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
  ): Promise<PredictionRecord[]> {
    const rows = this.db
      .prepare(`
        SELECT p.*, u.name as user_name
        FROM predictions p
        JOIN users u ON u.id = p.user_id
        WHERE p.match_id = ? AND p.cycle = ? AND p.innings = ? AND p.over_num = ? AND p.scored = 0
      `)
      .all(matchId, cycle, innings, over);
    return rows.map((r) => this.mapPrediction(r));
  }

  async scorePrediction(
    id: string,
    actualRuns: number,
    actualBucket: PredictionBucket,
    pointsAwarded: number,
  ): Promise<void> {
    this.db
      .prepare(
        'UPDATE predictions SET actual_runs = ?, actual_bucket = ?, points_awarded = ?, scored = 1 WHERE id = ?',
      )
      .run(actualRuns, actualBucket, pointsAwarded, id);
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const rows = this.db
      .prepare(`
        SELECT
          p.user_id,
          u.name,
          COALESCE(SUM(p.points_awarded), 0) AS points,
          SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END) AS exact_hits,
          SUM(CASE WHEN p.points_awarded = 3 THEN 1 ELSE 0 END) AS near_hits,
          COUNT(*) AS total_predictions,
          SUM(CASE WHEN p.scored = 1 THEN 1 ELSE 0 END) AS scored_predictions
        FROM predictions p
        JOIN users u ON u.id = p.user_id
        WHERE p.match_id = ?
        GROUP BY p.user_id, u.name
        ORDER BY points DESC, exact_hits DESC, u.name ASC
        LIMIT 50
      `)
      .all(matchId);

    return rows.map((r, i) => {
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
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO chat_messages (id, match_id, user_id, user_name, role, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(input.id, input.matchId, input.userId, input.userName, input.role, input.text, createdAt);
    return { ...input, createdAt };
  }

  async getRecentChat(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const rows = this.db
      .prepare(
        'SELECT * FROM (SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?) ORDER BY created_at ASC',
      )
      .all(matchId, limit);
    return rows.map((r) => ({
      id: String(r.id),
      matchId: String(r.match_id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      role: String(r.role) as Role,
      text: String(r.text),
      createdAt: String(r.created_at),
    }));
  }

  async insertInningsSummary(summary: InningsSummaryRecord): Promise<void> {
    this.db
      .prepare(`
        INSERT INTO innings_summaries (id, match_id, cycle, innings, batting_team, score_line, headline, highlights_json, ai_generated, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(match_id, cycle, innings) DO UPDATE SET
          headline = excluded.headline,
          highlights_json = excluded.highlights_json,
          ai_generated = excluded.ai_generated
      `)
      .run(
        summary.id,
        summary.matchId,
        summary.cycle,
        summary.innings,
        summary.battingTeam,
        summary.scoreLine,
        summary.headline,
        JSON.stringify(summary.highlights),
        summary.aiGenerated ? 1 : 0,
        summary.createdAt,
      );
  }

  async getInningsSummaries(matchId: string, cycle?: number): Promise<InningsSummaryRecord[]> {
    const rows = cycle !== undefined
      ? this.db
          .prepare(
            'SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC',
          )
          .all(matchId, cycle)
      : this.db
          .prepare(
            'SELECT * FROM innings_summaries WHERE match_id = ? ORDER BY cycle DESC, innings ASC LIMIT 10',
          )
          .all(matchId);
    return rows.map((r) => ({
      id: String(r.id),
      matchId: String(r.match_id),
      cycle: Number(r.cycle),
      innings: Number(r.innings) as 1 | 2,
      battingTeam: String(r.batting_team),
      scoreLine: String(r.score_line),
      headline: String(r.headline),
      highlights: JSON.parse(String(r.highlights_json)) as [string, string, string],
      aiGenerated: Number(r.ai_generated) === 1,
      createdAt: String(r.created_at),
    }));
  }

  async upsertPushSubscription(sub: Omit<PushSubscriptionRecord, 'createdAt'>): Promise<void> {
    const createdAt = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO push_subscriptions (endpoint, user_id, match_id, p256dh, auth, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET
          user_id = excluded.user_id,
          match_id = excluded.match_id,
          p256dh = excluded.p256dh,
          auth = excluded.auth
      `)
      .run(sub.endpoint, sub.userId, sub.matchId, sub.p256dh, sub.auth, createdAt);
  }

  async deletePushSubscription(endpoint: string): Promise<void> {
    this.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  }

  async listPushSubscriptions(matchId?: string): Promise<PushSubscriptionRecord[]> {
    const rows = matchId
      ? this.db
          .prepare('SELECT * FROM push_subscriptions WHERE match_id IS NULL OR match_id = ?')
          .all(matchId)
      : this.db.prepare('SELECT * FROM push_subscriptions').all();
    return rows.map((r) => ({
      endpoint: String(r.endpoint),
      userId: r.user_id ? String(r.user_id) : null,
      matchId: r.match_id ? String(r.match_id) : null,
      p256dh: String(r.p256dh),
      auth: String(r.auth),
      createdAt: String(r.created_at),
    }));
  }
}
