import {
  Bell,
  BellRing,
  ClipboardList,
  LogOut,
  MessageSquare,
  Moon,
  Radio,
  Sparkles,
  Sun,
  Trophy,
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
  const [darkMode, setDarkMode] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  );
  const soundEnabledRef = useRef(false);
  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('krikbuzz_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', darkMode ? '#0B3B29' : '#0F4C35');
  }, [darkMode]);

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

  useEffect(() => {
    if (!eventFlash) return;
    const t = window.setTimeout(() => setEventFlash(null), 2200);
    return () => window.clearTimeout(t);
  }, [eventFlash]);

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

      const initialCycleBalls = ballsRes.balls.filter(
        (b) => b.cycle === matchRes.match.currentCycle,
      );
      setBalls(initialCycleBalls);
      const maxSeq = ballsRes.balls.reduce((m, b) => Math.max(m, b.seq), 0);
      lastSeqRef.current = Math.max(lastSeqRef.current, maxSeq);

      saveOfflineSnapshot(MATCH_ID, {
        match: matchRes.match,
        scorecard: matchRes.scorecard,
        balls: initialCycleBalls.slice(-40),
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
        showToast('Offline — showing last saved scorecard');
      } else {
        setError('Unable to reach Krikbuzz Live. Check your connection and retry.');
      }
    } finally {
      setLoading(false);
    }
  }, [showToast]);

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

  useEffect(() => {
    if (!match || !scorecard) return;
    saveOfflineSnapshot(MATCH_ID, {
      match,
      scorecard,
      balls: balls.slice(-40),
      savedAt: new Date().toISOString(),
    });
  }, [match, scorecard, balls]);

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
            showToast(`Over ${over} scored (${actualRuns} runs)`);
            api.getLeaderboard(MATCH_ID).then((r) => setLeaderboard(r.leaderboard)).catch(() => {});
            refreshMyPredictions();
          } else if (type === 'innings_summary') {
            const sum = msg.summary as InningsSummary;
            setSummaries((prev) => {
              const filtered = prev.filter((s) => !(s.cycle === sum.cycle && s.innings === sum.innings));
              return [...filtered, sum];
            });
          } else if (type === 'match_reset') {
            const newCycle = Number(msg.cycle);
            setMatch((prev) => (prev ? { ...prev, currentCycle: newCycle, status: 'live' } : prev));
            setBalls([]);
            setSummaries([]);
            setPredictions([]);
            showToast(`Match cycle #${newCycle} started`);
          } else if (type === 'presence') {
            setViewers(Number(msg.viewers ?? 1));
          } else if (type === 'replay_done') {
            const count = Number(msg.replayedCount ?? 0);
            if (since > 0 && count > 0) {
              showToast(`Synced ${count} missed ball${count === 1 ? '' : 's'}`);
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

      ws.onerror = () => ws.close();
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
    showToast(`Signed in as ${nextUser.name}`);
  };

  const handleLogout = () => {
    clearAuth();
    setToken(null);
    setUser(null);
    setPredictions([]);
    showToast('Signed out');
  };

  const handleEnablePush = async () => {
    const res = await subscribeToWicketAlerts(MATCH_ID, token);
    if (res.ok) setPushEnabled(true);
    showToast(res.message);
  };

  const activeCycle = scorecard?.cycle ?? match?.currentCycle ?? 1;
  const cycleBalls = balls.filter((b) => b.cycle === activeCycle);

  return (
    <div className="min-h-screen bg-[#F2F4F3] text-[#11181C] pb-20 lg:pb-12">
      {/* Classic Cricket Pavilion Green Masthead */}
      <header className="sticky top-0 z-30 bg-[#0F4C35] text-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-white">
              Krikbuzz <span className="text-[#86EFAC]">Live</span>
            </h1>
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-0.5 text-[11px] font-medium text-white/95">
              {wsStatus === 'offline' ? (
                <WifiOff className="h-3 w-3 text-[#FCA5A5]" />
              ) : (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsStatus === 'live' ? 'bg-[#F87171] animate-pulse' : 'bg-[#FCD34D]'
                  }`}
                />
              )}
              {wsStatus === 'live' ? `${viewers} watching` : wsStatus}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Light mode' : 'Dark mode'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-white/85 hover:bg-white/12 hover:text-white transition"
            >
              {darkMode ? <Sun className="h-4 w-4 text-[#FCD34D]" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setSoundEnabled((v) => {
                  const next = !v;
                  showToast(next ? 'Sound cues on' : 'Sound cues muted');
                  return next;
                });
              }}
              aria-label="Toggle sound cues"
              title={soundEnabled ? 'Mute sound cues' : 'Sound cues for 4, 6, wicket'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition ${
                soundEnabled ? 'bg-white/20 text-[#86EFAC]' : 'text-white/80 hover:bg-white/12 hover:text-white'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={handleEnablePush}
              aria-label="Wicket push alerts"
              title={pushEnabled ? 'Wicket alerts on' : 'Enable wicket alerts'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition ${
                pushEnabled ? 'bg-white/20 text-[#86EFAC]' : 'text-white/80 hover:bg-white/12 hover:text-white'
              }`}
            >
              {pushEnabled ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            </button>

            {user ? (
              <div className="flex items-center gap-2 pl-2 ml-1 border-l border-white/20">
                <span className="hidden sm:inline text-xs font-medium text-white max-w-[110px] truncate">
                  {user.name}
                  {user.role === 'admin' && (
                    <span className="ml-1 text-[#FCD34D]">(Admin)</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  title="Sign out"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-white/80 hover:bg-white/12 hover:text-white"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="ml-1 rounded-md bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F4C35] hover:bg-[#E2F2EA] transition"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {wsStatus === 'offline' && (
        <div
          role="status"
          className="border-b border-[#B42318]/20 bg-[#FBEAE8] px-4 py-1.5 text-center text-xs text-[#B42318]"
        >
          Offline — showing last saved scorecard. Will reconnect automatically.
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-full bg-[#111315] px-4 py-2 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 pt-6">
        {error ? (
          <div className="mx-auto max-w-md py-16 text-center">
            <p className="text-sm font-medium text-[#B42318]">{error}</p>
            <button
              type="button"
              onClick={loadInitialState}
              className="rounded-md bg-[#0F4C35] px-4 py-2 text-xs font-medium text-white"
            >
              Retry
            </button>
          </div>
        ) : loading && !scorecard ? (
          <div className="space-y-4">
            <div className="skeleton-shimmer h-44 rounded-lg" />
            <div className="skeleton-shimmer h-56 rounded-lg" />
          </div>
        ) : match && scorecard ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Primary editorial column */}
            <div className="space-y-4 lg:col-span-8">
              <Scoreboard match={match} scorecard={scorecard} eventFlash={eventFlash} />

              {user?.role === 'admin' && token && (
                <AdminBar
                  matchId={MATCH_ID}
                  token={token}
                  paused={simPaused}
                  onPausedChange={setSimPaused}
                />
              )}

              <div className={mobileTab === 'live' ? 'block space-y-4' : 'hidden lg:block lg:space-y-4'}>
                <LiveFieldVisualizer
                  latestBall={cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] : null}
                  historyBalls={cycleBalls}
                  battingTeam={scorecard.battingTeam}
                  bowlingTeam={scorecard.bowlingTeam}
                  visible={showPitch}
                  onToggle={() => setShowPitch((v) => !v)}
                />

                <ActivePartnershipBar scorecard={scorecard} balls={cycleBalls} />
              </div>

              {summaries.length > 0 && <InningsSummaryBanner summaries={summaries} />}

              {/* Desktop main tabs (underline style, zero pills) */}
              <div className="hidden lg:flex items-center gap-6 rule-b pt-2 text-sm">
                <button
                  type="button"
                  onClick={() => setMainTab('live')}
                  className={`pb-2.5 font-medium transition-colors ${
                    mainTab === 'live'
                      ? 'border-b-2 border-[#135D3B] text-[#111315]'
                      : 'text-[#6C737C] hover:text-[#111315]'
                  }`}
                >
                  Ball by ball
                </button>
                <button
                  type="button"
                  onClick={() => setMainTab('scorecard')}
                  className={`pb-2.5 font-medium transition-colors ${
                    mainTab === 'scorecard'
                      ? 'border-b-2 border-[#135D3B] text-[#111315]'
                      : 'text-[#6C737C] hover:text-[#111315]'
                  }`}
                >
                  Scorecard
                </button>
              </div>

              <div className="hidden lg:block">
                {mainTab === 'live' ? (
                  <BallFeed balls={cycleBalls} loading={loading} />
                ) : (
                  <ScorecardView match={match} scorecard={scorecard} balls={cycleBalls} />
                )}
              </div>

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

            {/* Quiet right rail divided by one vertical rule */}
            <aside className="hidden lg:block lg:col-span-4 lg:border-l lg:border-[#111315]/10 lg:pl-7">
              <div className="sticky top-[4.75rem] space-y-5">
                <div className="flex items-center gap-5 rule-b text-sm">
                  {(
                    [
                      { id: 'predict', label: 'Predict' },
                      { id: 'chat', label: 'Chat' },
                      { id: 'ask', label: 'Ask' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSideTab(t.id)}
                      className={`pb-2.5 font-medium transition-colors ${
                        sideTab === t.id
                          ? 'border-b-2 border-[#135D3B] text-[#111315]'
                          : 'text-[#6C737C] hover:text-[#111315]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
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

      {/* Mobile bottom nav */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-[#111315]/12 bg-[#F5F4F0]/95 backdrop-blur-sm lg:hidden"
      >
        <div className="grid grid-cols-5">
          {[
            { id: 'live' as MobileTab, label: 'Live', icon: Radio },
            { id: 'scorecard' as MobileTab, label: 'Card', icon: ClipboardList },
            { id: 'predict' as MobileTab, label: 'Predict', icon: Trophy },
            { id: 'chat' as MobileTab, label: 'Chat', icon: MessageSquare },
            { id: 'ask' as MobileTab, label: 'Ask', icon: Sparkles },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setMobileTab(id)}
              className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium transition ${
                mobileTab === id ? 'text-[#135D3B]' : 'text-[#6C737C]'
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
