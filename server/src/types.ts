export type Role = 'fan' | 'admin';
export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface Player {
  id: string;
  name: string;
  shortName: string;
  role: 'batter' | 'allrounder' | 'bowler' | 'keeper';
}

export interface Team {
  code: string;
  name: string;
  color: string;
  players: Player[];
}

export interface MatchRecord {
  id: string;
  title: string;
  subtitle: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  teamA: Team;
  teamB: Team;
  status: 'live' | 'innings_break' | 'completed';
  currentCycle: number;
  createdAt: string;
}

export interface BallRecord {
  id: string;
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  /** 1-indexed over number (1..oversPerInnings) */
  over: number;
  /** 1-indexed legal ball number in over (1..6), or 0 for wide/noball */
  ballInOver: number;
  battingTeam: string;
  bowlingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedBatter: string | null;
  label: string;
  commentary: string | null;
  aiGenerated: boolean;
  createdAt: string;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissal: string | null;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  wides: number;
  noballs: number;
  economy: number;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  balls: string[];
  completed: boolean;
}

export interface FallOfWicket {
  wicket: number;
  runs: number;
  overs: string;
  batter: string;
  dismissal: string;
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    wides: number;
    noballs: number;
    byes: number;
    legbyes: number;
    total: number;
  };
  batters: BatterStat[];
  bowlers: BowlerStat[];
  overSummaries: OverSummary[];
  fallOfWickets: FallOfWicket[];
  completed: boolean;
  completionReason: 'overs' | 'all_out' | 'target_chased' | null;
}

export interface MatchScorecard {
  matchId: string;
  cycle: number;
  status: 'live' | 'innings_break' | 'completed';
  currentInnings: 1 | 2;
  currentOver: number;
  currentBallInOver: number;
  lastSeq: number;
  oversPerInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  resultText: string | null;
  striker: BatterStat | null;
  nonStriker: BatterStat | null;
  currentBowler: BowlerStat | null;
  recentBalls: Array<{
    seq: number;
    label: string;
    totalRuns: number;
    isWicket: boolean;
    isLegal: boolean;
    over: number;
  }>;
  innings1: InningsScorecard;
  innings2: InningsScorecard | null;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  userName?: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  pointsAwarded: number | null;
  scored: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  nearHits: number;
  totalPredictions: number;
  scoredPredictions: number;
  accuracy: number;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  role: Role;
  text: string;
  createdAt: string;
}

export interface InningsSummaryRecord {
  id: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  battingTeam: string;
  scoreLine: string;
  headline: string;
  highlights: [string, string, string];
  aiGenerated: boolean;
  createdAt: string;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  userId: string | null;
  matchId: string | null;
  p256dh: string;
  auth: string;
  createdAt: string;
}
