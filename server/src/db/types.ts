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

export interface CreateUserInput {
  id: string;
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
}

export interface CreatePredictionInput {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
}

export interface CreateChatInput {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  role: Role;
  text: string;
}

export interface Database {
  readonly kind: 'postgres' | 'sqlite';
  init(): Promise<void>;
  close(): Promise<void>;

  // Users
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  createUser(input: CreateUserInput): Promise<UserRecord>;

  // Matches
  listMatches(): Promise<MatchRecord[]>;
  getMatch(id: string): Promise<MatchRecord | null>;
  upsertMatch(match: MatchRecord): Promise<void>;
  updateMatchState(id: string, status: MatchRecord['status'], currentCycle: number): Promise<void>;

  // Balls (monotonic seq per match across cycles)
  getNextSeq(matchId: string): Promise<number>;
  insertBall(ball: BallRecord): Promise<void>;
  updateBallCommentary(matchId: string, seq: number, commentary: string, aiGenerated: boolean): Promise<void>;
  getBallsSince(matchId: string, sinceSeq: number, limit?: number): Promise<BallRecord[]>;
  getCycleBalls(matchId: string, cycle: number): Promise<BallRecord[]>;
  pruneOldCycles(matchId: string, keepFromCycle: number): Promise<void>;

  // Predictions & Leaderboard
  createPrediction(input: CreatePredictionInput): Promise<PredictionRecord>;
  getUserPredictions(matchId: string, cycle: number, userId: string): Promise<PredictionRecord[]>;
  getUnscoredPredictionsForOver(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
  ): Promise<PredictionRecord[]>;
  scorePrediction(
    id: string,
    actualRuns: number,
    actualBucket: PredictionBucket,
    pointsAwarded: number,
  ): Promise<void>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;

  // Chat
  insertChatMessage(input: CreateChatInput): Promise<ChatMessageRecord>;
  getRecentChat(matchId: string, limit?: number): Promise<ChatMessageRecord[]>;

  // Innings Summaries (G2)
  insertInningsSummary(summary: InningsSummaryRecord): Promise<void>;
  getInningsSummaries(matchId: string, cycle?: number): Promise<InningsSummaryRecord[]>;

  // Web Push Subscriptions (Bonus)
  upsertPushSubscription(sub: Omit<PushSubscriptionRecord, 'createdAt'>): Promise<void>;
  deletePushSubscription(endpoint: string): Promise<void>;
  listPushSubscriptions(matchId?: string): Promise<PushSubscriptionRecord[]>;
}
