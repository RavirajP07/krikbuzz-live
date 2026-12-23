import {
  Bell,
  BellRing,
  ClipboardList,
  LogOut,
  MessageSquare,
  Radio,
  Sparkles,
  Trophy,
  User,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminBar } from './components/AdminBar';
import { AskPanel } from './components/AskPanel';
import { AuthModal } from './components/AuthModal';
import { BallFeed } from './components/BallFeed';
import { ChatPanel } from './components/ChatPanel';
import { InningsSummaryBanner } from './components/InningsSummaryBanner';
import { LiveFieldVisualizer } from './components/LiveFieldVisualizer';
import { ActivePartnershipBar } from './components/MatchInsights';
import { PredictionsPanel } from './components/PredictionsPanel';
import { Scoreboard } from './components/Scoreboard';
import { ScorecardView } from './components/ScorecardView';
import {
  api,
  clearAuth,
  getStoredAuth,
  loadOfflineSnapshot,
  saveAuth,
  saveOfflineSnapshot,
} from './lib/api';
import { subscribeToWicketAlerts } from './lib/push';
import { playEventSound } from './lib/sound';
import type {
  BallItem,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchInfo,
  MatchScorecard,
  PredictionItem,
  PublicUser,
} from './lib/types';

type MainTab = 'live' | 'scorecard';
type SideTab = 'predict' | 'chat' | 'ask';
type MobileTab = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

const MATCH_ID = new URLSearchParams(window.location.search).get('match') || 'demo';

export default function App() {
  const initialAuth = getStoredAuth();
  const [token, setToken] = useState<string | null>(initialAuth.token);
  const [user, setUser] = useState<PublicUser | null>(initialAuth.user);
  const [authOpen, setAuthOpen] = useState(false);

  const [match, setMatch] = useState<MatchInfo | null>(null);
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [balls, setBalls] = useState<BallItem[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [predictions, setPredictions] = useState<PredictionItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [viewers, setViewers] = useState(1);
  const [simPaused, setSimPaused] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'live' | 'reconnecting' | 'offline'>(
    'connecting',
  );
  const [toast, setToast] = useState<string | null>(null);
  const [eventFlash, setEventFlash] = useState<{
    label: string;
    tone: 'wicket' | 'six' | 'four';
  } | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [showPitch, setShowPitch] = useState(true);
  const soundEnabledRef = useRef(false);
  soundEnabledRef.current = soundEnabled;

  const [mainTab, setMainTab] = useState<MainTab>('live');
  const [sideTab, setSideTab] = useState<SideTab>('predict');
  const [mobileTab, setMobileTab] = useState<MobileTab>('live');

  const lastSeqRef = useRef<number>(0);
  const retryRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Auto-clear FOUR/SIX/WICKET flash badge after animation completes
  useEffect(() => {
    if (!eventFlash) return;
    const t = window.setTimeout(() => setEventFlash(null), 2400);
    return () => window.clearTimeout(t);
  }, [eventFlash]);

  // Load initial REST state (with offline cache fallback for PWA Bonus)
  const loadInitialState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [matchRes, ballsRes, lbRes, chatRes] = await Promise.all([
        api.getMatch(MATCH_ID),
        api.getBallsSince(MATCH_ID, 0),
        api.getLeaderboard(MATCH_ID),
        api.getChat(MATCH_ID),
      ]);

      setMatch(matchRes.match);
      setScorecard(matchRes.scorecard);
      setViewers(matchRes.viewers);
      setSimPaused(matchRes.simulatorPaused);
      setSummaries(matchRes.summaries);
      setLeaderboard(lbRes.leaderboard);
      setChatMessages(chatRes.messages);

      const cycleBalls = ballsRes.balls.filter((b) => b.cycle === matchRes.match.currentCycle);
      setBalls(cycleBalls);
      const maxSeq = ballsRes.balls.reduce((m, b) => Math.max(m, b.seq), 0);
      lastSeqRef.current = Math.max(lastSeqRef.current, maxSeq);

      saveOfflineSnapshot(MATCH_ID, {
        match: matchRes.match,
        scorecard: matchRes.scorecard,
        balls: cycleBalls.slice(-40),
        savedAt: new Date().toISOString(),
      });
    } catch {
      const cached = loadOfflineSnapshot(MATCH_ID);
      if (cached) {
        setMatch(cached.match);
        setScorecard(cached.scorecard);
        setBalls(cached.balls);
        lastSeqRef.current = cached.scorecard.lastSeq;
        setWsStatus('offline');
        showToast('Offline · showing cached scorecard');
      } else {
        setError('Unable to reach Krikbuzz Live server. Please check your connection and retry.');
      }
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  // Load user's own predictions when signed in
  const refreshMyPredictions = useCallback(async () => {
    if (!token) {
      setPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(MATCH_ID, token);
      setPredictions(res.predictions);
    } catch {
      // Ignore
    }
  }, [token]);

  useEffect(() => {
    loadInitialState();
  }, [loadInitialState]);

  useEffect(() => {
    refreshMyPredictions();
  }, [refreshMyPredictions]);

  // Persist offline snapshot whenever scorecard updates
  useEffect(() => {
    if (!match || !scorecard) return;
    saveOfflineSnapshot(MATCH_ID, {
      match,
      scorecard,
      balls: balls.slice(-40),
      savedAt: new Date().toISOString(),
    });
  }, [match, scorecard, balls]);

  // Real-time WebSocket connection with automatic reconnect + seq replay
  useEffect(() => {
    let unmounted = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      if (unmounted) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const since = lastSeqRef.current;
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`;

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        retryRef.current = 0;
        setWsStatus('live');
      };

      ws.onmessage = (ev) => {
        if (unmounted) return;
        try {
          const msg = JSON.parse(ev.data) as Record<string, unknown>;
          const type = String(msg.type);

          if (type === 'ball') {
            const ball = msg as unknown as BallItem;
            if (ball.seq > lastSeqRef.current) lastSeqRef.current = ball.seq;
            setBalls((prev) => {
              if (prev.some((b) => b.seq === ball.seq)) return prev;
              return [...prev, ball].slice(-120);
            });
            if (!ball.replayed) {
              if (ball.isWicket) {
                setEventFlash({ label: 'WICKET!', tone: 'wicket' });
                if (soundEnabledRef.current) playEventSound('wicket');
              } else if (ball.label === '6') {
                setEventFlash({ label: 'MAXIMUM SIX!', tone: 'six' });
                if (soundEnabledRef.current) playEventSound('six');
              } else if (ball.label === '4') {
                setEventFlash({ label: 'FOUR!', tone: 'four' });
                if (soundEnabledRef.current) playEventSound('four');
              }
            }
          } else if (type === 'commentary') {
            const seq = Number(msg.seq);
            const commentary = String(msg.commentary ?? '');
            const aiGenerated = Boolean(msg.aiGenerated);
            setBalls((prev) =>
              prev.map((b) => (b.seq === seq ? { ...b, commentary, aiGenerated } : b)),
            );
          } else if (type === 'scorecard') {
            setScorecard(msg.scorecard as MatchScorecard);
          } else if (type === 'chat') {
            const chatMsg = msg.message as ChatMessage;
            setChatMessages((prev) =>
              prev.some((m) => m.id === chatMsg.id) ? prev : [...prev, chatMsg].slice(-80),
            );
          } else if (type === 'prediction_scored') {
            const over = Number(msg.over);
            const actualRuns = Number(msg.actualRuns);
            showToast(`Over ${over} scored (${actualRuns} runs) · Leaderboard updated!`);
            api.getLeaderboard(MATCH_ID).then((r) => setLeaderboard(r.leaderboard)).catch(() => {});
            refreshMyPredictions();
          } else if (type === 'innings_summary') {
            const sum = msg.summary as InningsSummary;
            setSummaries((prev) => {
              const filtered = prev.filter((s) => !(s.cycle === sum.cycle && s.innings === sum.innings));
              return [...filtered, sum];
            });
            showToast(`Innings ${sum.innings} AI Summary ready!`);
          } else if (type === 'match_reset') {
            const newCycle = Number(msg.cycle);
            setMatch((prev) => (prev ? { ...prev, currentCycle: newCycle, status: 'live' } : prev));
            setBalls([]);
            setSummaries([]);
            setPredictions([]);
            showToast(`New match cycle #${newCycle} underway!`);
          } else if (type === 'presence') {
            setViewers(Number(msg.viewers ?? 1));
          } else if (type === 'replay_done') {
            const count = Number(msg.replayedCount ?? 0);
            if (since > 0 && count > 0) {
              showToast(`Reconnected · synced +${count} missed ball${count === 1 ? '' : 's'}`);
            }
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setWsStatus(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(8000, 750 * Math.pow(1.6, retryRef.current));
        retryRef.current += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    const onOnline = () => {
      setWsStatus('reconnecting');
      wsRef.current?.close();
    };
    const onOffline = () => setWsStatus('offline');

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    connect();

    return () => {
      unmounted = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [refreshMyPredictions, showToast]);

  const handleAuthSuccess = (nextToken: string, nextUser: PublicUser) => {
    saveAuth(nextToken, nextUser);
    setToken(nextToken);
    setUser(nextUser);
    showToast(`Welcome, ${nextUser.name}!`);
  };

  const handleLogout = () => {
    clearAuth();
    setToken(null);
    setUser(null);
    setPredictions([]);
    showToast('Signed out');
  };

  // Always scope UI feeds & analytics strictly to the active match cycle (prevents old-cycle bleed)
  const activeCycle = scorecard?.cycle ?? match?.currentCycle ?? 1;
  const cycleBalls = balls.filter((b) => b.cycle === activeCycle);

  const handleEnablePush = async () => {
    const res = await subscribeToWicketAlerts(MATCH_ID, token);
    if (res.ok) setPushEnabled(true);
    showToast(res.message);
  };

  return (
    <div className="min-h-screen bg-[#080D14] text-slate-100 pb-20 lg:pb-8">
      {/* Top Broadcast Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#080D14]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-[family-name:var(--font-display)] truncate text-base sm:text-lg font-bold tracking-tight text-white">
                  Krikbuzz <span className="text-emerald-400">Live</span>
                </h1>
                <span
                  className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    wsStatus === 'live'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : wsStatus === 'offline'
                        ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {wsStatus === 'offline' ? (
                    <WifiOff className="h-2.5 w-2.5" />
                  ) : (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        wsStatus === 'live' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                      }`}
                    />
                  )}
                  {wsStatus}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Viewer Count */}
            <span
              className="hidden md:inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 tabular-nums"
              title="Live viewers connected"
            >
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              {viewers}
            </span>

            {/* Broadcast Sound FX Toggle */}
            <button
              type="button"
              onClick={() => {
                setSoundEnabled((v) => {
                  const next = !v;
                  showToast(next ? 'Broadcast sound effects ON' : 'Sound effects muted');
                  return next;
                });
              }}
              aria-label="Toggle broadcast sound effects"
              title={soundEnabled ? 'Mute sound effects' : 'Enable 4/6/Wicket sound effects'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                soundEnabled
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-white'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            {/* Wicket Push Alerts (Bonus) */}
            <button
              type="button"
              onClick={handleEnablePush}
              aria-label="Enable wicket push alerts"
              title={pushEnabled ? 'Wicket alerts active' : 'Enable wicket push notifications'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                pushEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
              }`}
            >
              {pushEnabled ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            </button>

            {/* Auth Button */}
            {user ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-xs font-medium text-slate-200">
                  <User className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="max-w-[100px] truncate">{user.name}</span>
                  {user.role === 'admin' && (
                    <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  title="Sign out"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Offline Banner */}
      {wsStatus === 'offline' && (
        <div
          role="status"
          className="border-b border-rose-500/30 bg-rose-950/50 px-4 py-1.5 text-center text-xs text-rose-200"
        >
          Offline mode · Showing last cached scorecard. Will reconnect automatically.
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-5 left-1/2 z-40 -translate-x-1/2 rounded-full border border-emerald-500/40 bg-[#0D1A24] px-4 py-2 text-xs font-medium text-emerald-200 shadow-2xl"
        >
          {toast}
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-3 sm:px-4 pt-4">
        {error ? (
          <div className="mx-auto max-w-md rounded-2xl border border-rose-500/30 bg-rose-950/20 p-6 text-center">
            <p className="text-sm font-semibold text-rose-200">{error}</p>
            <button
              type="button"
              onClick={loadInitialState}
              className="mt-4 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950"
            >
              Retry
            </button>
          </div>
        ) : loading && !scorecard ? (
          <div className="space-y-4">
            <div className="h-52 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50" />
            <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50" />
          </div>
        ) : match && scorecard ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left Broadcast Column */}
            <div className="space-y-4 lg:col-span-8">
              <Scoreboard match={match} scorecard={scorecard} eventFlash={eventFlash} />

              {/* Animated Live Pitch & Wagon Wheel Shot Projection */}
              <LiveFieldVisualizer
                latestBall={cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] : null}
                historyBalls={cycleBalls}
                battingTeam={scorecard.battingTeam}
                bowlingTeam={scorecard.bowlingTeam}
                visible={showPitch}
                onToggle={() => setShowPitch((v) => !v)}
              />

              {/* Active Partnership Progress Bar */}
              <ActivePartnershipBar scorecard={scorecard} balls={cycleBalls} />

              {/* Admin Controls (only visible to admin role) */}
              {user?.role === 'admin' && token && (
                <AdminBar
                  matchId={MATCH_ID}
                  token={token}
                  paused={simPaused}
                  onPausedChange={setSimPaused}
                />
              )}

              {/* G2: AI Innings Summary */}
              {summaries.length > 0 && <InningsSummaryBanner summaries={summaries} />}

              {/* Desktop Main Tabs */}
              <div className="hidden lg:flex items-center gap-2 border-b border-slate-800/80 pb-2">
                <button
                  type="button"
                  onClick={() => setMainTab('live')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    mainTab === 'live'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" /> Ball-by-Ball
                </button>
                <button
                  type="button"
                  onClick={() => setMainTab('scorecard')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    mainTab === 'scorecard'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" /> Full Scorecard
                </button>
              </div>

              {/* Desktop Content */}
              <div className="hidden lg:block">
                {mainTab === 'live' ? (
                  <BallFeed balls={cycleBalls} loading={loading} />
                ) : (
                  <ScorecardView match={match} scorecard={scorecard} balls={cycleBalls} />
                )}
              </div>

              {/* Mobile Active Tab Content */}
              <div className="lg:hidden">
                {mobileTab === 'live' && <BallFeed balls={cycleBalls} loading={loading} />}
                {mobileTab === 'scorecard' && (
                  <ScorecardView match={match} scorecard={scorecard} balls={cycleBalls} />
                )}
                {mobileTab === 'predict' && (
                  <PredictionsPanel
                    matchId={MATCH_ID}
                    scorecard={scorecard}
                    user={user}
                    token={token}
                    predictions={predictions}
                    leaderboard={leaderboard}
                    onRequireAuth={() => setAuthOpen(true)}
                    onSubmitted={(p) => setPredictions((prev) => [...prev, p])}
                  />
                )}
                {mobileTab === 'chat' && (
                  <ChatPanel
                    matchId={MATCH_ID}
                    messages={chatMessages}
                    user={user}
                    token={token}
                    onRequireAuth={() => setAuthOpen(true)}
                  />
                )}
                {mobileTab === 'ask' && <AskPanel matchId={MATCH_ID} token={token} />}
              </div>
            </div>

            {/* Right Interactive Rail (Desktop) */}
            <aside className="hidden lg:block lg:col-span-4 space-y-3">
              <div className="sticky top-[4.5rem] space-y-3">
                <div className="grid grid-cols-3 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
                  <button
                    type="button"
                    onClick={() => setSideTab('predict')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                      sideTab === 'predict'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Trophy className="h-3.5 w-3.5" /> Predict
                  </button>
                  <button
                    type="button"
                    onClick={() => setSideTab('chat')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                      sideTab === 'chat'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setSideTab('ask')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                      sideTab === 'ask'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Ask AI
                  </button>
                </div>

                {sideTab === 'predict' && (
                  <PredictionsPanel
                    matchId={MATCH_ID}
                    scorecard={scorecard}
                    user={user}
                    token={token}
                    predictions={predictions}
                    leaderboard={leaderboard}
                    onRequireAuth={() => setAuthOpen(true)}
                    onSubmitted={(p) => setPredictions((prev) => [...prev, p])}
                  />
                )}
                {sideTab === 'chat' && (
                  <ChatPanel
                    matchId={MATCH_ID}
                    messages={chatMessages}
                    user={user}
                    token={token}
                    onRequireAuth={() => setAuthOpen(true)}
                  />
                )}
                {sideTab === 'ask' && <AskPanel matchId={MATCH_ID} token={token} />}
              </div>
            </aside>
          </div>
        ) : null}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-800/90 bg-[#0A1019]/95 backdrop-blur-md lg:hidden"
      >
        <div className="grid grid-cols-5">
          {[
            { id: 'live' as MobileTab, label: 'Live', icon: Radio },
            { id: 'scorecard' as MobileTab, label: 'Card', icon: ClipboardList },
            { id: 'predict' as MobileTab, label: 'Predict', icon: Trophy },
            { id: 'chat' as MobileTab, label: 'Chat', icon: MessageSquare },
            { id: 'ask' as MobileTab, label: 'Ask AI', icon: Sparkles },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setMobileTab(id)}
              className={`flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold transition ${
                mobileTab === id ? 'text-emerald-400' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
