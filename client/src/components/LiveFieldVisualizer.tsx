import { Crosshair, Eye, EyeOff, Radar } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BallItem } from '../lib/types';

interface LiveFieldVisualizerProps {
  latestBall: BallItem | null;
  historyBalls: BallItem[];
  battingTeam: string;
  bowlingTeam: string;
  visible: boolean;
  onToggle: () => void;
}

type TrackerMode = 'wheel' | 'pitch';

interface ShotMeta {
  zone: string;
  side: 'off' | 'leg' | 'straight';
  angleDeg: number; // 0 = straight down-ground (top), clockwise
  dist: number; // 0..1.04 of oval radius
  color: string;
  label: string;
  lengthLabel: 'Yorker' | 'Full' | 'Good' | 'Short' | 'Wide';
  pitchY: number; // 0..1 along length from stumps (0 = batter crease)
  pitchX: number; // -1..1 across stumps (0 = middle stump)
  isWicket: boolean;
}

const ZONES: Record<string, Array<{ zone: string; angle: number; side: 'off' | 'leg' | 'straight' }>> = {
  '6': [
    { zone: 'Long-On', angle: 26, side: 'leg' },
    { zone: 'Long-Off', angle: 334, side: 'off' },
    { zone: 'Cow Corner', angle: 56, side: 'leg' },
    { zone: 'Deep Mid-Wkt', angle: 82, side: 'leg' },
    { zone: 'Extra Cover', angle: 298, side: 'off' },
    { zone: 'Straight', angle: 2, side: 'straight' },
  ],
  '4': [
    { zone: 'Cover Drive', angle: 290, side: 'off' },
    { zone: 'Square Cut', angle: 254, side: 'off' },
    { zone: 'Pull Shot', angle: 96, side: 'leg' },
    { zone: 'On Drive', angle: 24, side: 'leg' },
    { zone: 'Fine Leg', angle: 148, side: 'leg' },
    { zone: 'Third Man', angle: 216, side: 'off' },
  ],
  '1': [
    { zone: 'Mid-On', angle: 32, side: 'leg' },
    { zone: 'Mid-Off', angle: 328, side: 'off' },
    { zone: 'Mid-Wicket', angle: 78, side: 'leg' },
    { zone: 'Cover', angle: 288, side: 'off' },
    { zone: 'Point', angle: 260, side: 'off' },
  ],
  '2': [
    { zone: 'Deep Sq Leg', angle: 100, side: 'leg' },
    { zone: 'Deep Cover', angle: 296, side: 'off' },
    { zone: 'Long-On', angle: 30, side: 'leg' },
    { zone: 'Fine Leg', angle: 140, side: 'leg' },
  ],
  '3': [
    { zone: 'Deep Cover', angle: 304, side: 'off' },
    { zone: 'Deep Mid-Wkt', angle: 70, side: 'leg' },
  ],
  '0': [
    { zone: 'Cover Defence', angle: 308, side: 'off' },
    { zone: 'Back Foot Block', angle: 14, side: 'straight' },
    { zone: 'Mid-Off Block', angle: 336, side: 'off' },
    { zone: 'Mid-On Push', angle: 28, side: 'leg' },
  ],
};

function hashSeed(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function getShotMeta(ball: BallItem): ShotMeta {
  const r = hashSeed(ball.seq);
  const r2 = hashSeed(ball.seq + 101);

  if (ball.isWicket) {
    return {
      zone: ball.wicketType || 'Wicket',
      side: 'straight',
      angleDeg: 0,
      dist: 0.14,
      color: '#F43F5E',
      label: 'W',
      lengthLabel: r > 0.55 ? 'Good' : 'Full',
      pitchY: 0.22 + r * 0.22,
      pitchX: (r2 - 0.5) * 0.32,
      isWicket: true,
    };
  }
  if (ball.extraType === 'wide') {
    const offSide = ball.seq % 2 === 0;
    return {
      zone: 'Wide',
      side: offSide ? 'off' : 'leg',
      angleDeg: offSide ? 226 : 134,
      dist: 0.24,
      color: '#C084FC',
      label: ball.label,
      lengthLabel: 'Wide',
      pitchY: 0.34 + r * 0.25,
      pitchX: offSide ? -0.82 : 0.82,
      isWicket: false,
    };
  }
  if (ball.runsOffBat === 6) {
    const pick = ZONES['6'][ball.seq % ZONES['6'].length];
    return {
      zone: pick.zone,
      side: pick.side,
      angleDeg: pick.angle,
      dist: 1.03,
      color: '#FBBF24',
      label: '6',
      lengthLabel: r > 0.5 ? 'Full' : 'Short',
      pitchY: r > 0.5 ? 0.16 + r2 * 0.14 : 0.58 + r2 * 0.2,
      pitchX: (r2 - 0.5) * 0.55,
      isWicket: false,
    };
  }
  if (ball.runsOffBat === 4) {
    const pick = ZONES['4'][ball.seq % ZONES['4'].length];
    return {
      zone: pick.zone,
      side: pick.side,
      angleDeg: pick.angle,
      dist: 0.94,
      color: '#38BDF8',
      label: '4',
      lengthLabel: r > 0.45 ? 'Full' : 'Short',
      pitchY: r > 0.45 ? 0.18 + r2 * 0.18 : 0.55 + r2 * 0.18,
      pitchX: (r2 - 0.5) * 0.65,
      isWicket: false,
    };
  }

  const key = String(Math.min(3, Math.max(0, ball.totalRuns)));
  const pool = ZONES[key] || ZONES['0'];
  const pick = pool[ball.seq % pool.length];
  const lengthLabel: ShotMeta['lengthLabel'] =
    r < 0.18 ? 'Yorker' : r < 0.45 ? 'Full' : r < 0.8 ? 'Good' : 'Short';

  return {
    zone: pick.zone,
    side: pick.side,
    angleDeg: pick.angle,
    dist:
      ball.totalRuns === 0 ? 0.22 : ball.totalRuns === 1 ? 0.48 : ball.totalRuns === 2 ? 0.72 : 0.82,
    color:
      ball.extraType !== 'none'
        ? '#C084FC'
        : ball.totalRuns === 0
          ? '#64748B'
          : '#34D399',
    label: ball.label,
    lengthLabel,
    pitchY: 0.1 + r * 0.72,
    pitchX: (r2 - 0.5) * 0.7,
    isWicket: false,
  };
}

// ---------- Overhead Hawk-Eye Wagon Wheel ----------
function WagonWheelSvg({
  latestBall,
  inningsBalls,
  battingTeam,
}: {
  latestBall: BallItem | null;
  inningsBalls: BallItem[];
  battingTeam: string;
}) {
  const CX = 150;
  const CY = 150;
  const R = 114;

  const pt = (angleDeg: number, dist: number) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return { x: CX + Math.cos(rad) * R * dist, y: CY + Math.sin(rad) * R * dist };
  };

  const history = useMemo(
    () =>
      inningsBalls
        .filter((b) => b.totalRuns > 0 || b.isWicket)
        .slice(-28)
        .map((b) => ({ seq: b.seq, meta: getShotMeta(b), runs: b.totalRuns })),
    [inningsBalls],
  );

  const latestMeta = latestBall ? getShotMeta(latestBall) : null;
  const origin = { x: CX, y: CY + 12 };
  const target = latestMeta ? pt(latestMeta.angleDeg, latestMeta.dist) : origin;
  const ctrl = {
    x: (origin.x + target.x) / 2,
    y: (origin.y + target.y) / 2 - (latestMeta?.label === '6' ? 28 : 8),
  };
  const arcD = `M ${origin.x} ${origin.y} Q ${ctrl.x} ${ctrl.y} ${target.x} ${target.y}`;

  // Off-side vs Leg-side run totals
  const offRuns = history.filter((h) => h.meta.side === 'off').reduce((s, h) => s + h.runs, 0);
  const legRuns = history.filter((h) => h.meta.side === 'leg').reduce((s, h) => s + h.runs, 0);
  const sideTotal = Math.max(1, offRuns + legRuns);
  const offPct = Math.round((offRuns / sideTotal) * 100);
  const legPct = 100 - offPct;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3 p-3">
      {/* Crisp Broadcast Radar Oval */}
      <div className="sm:col-span-7 flex justify-center">
        <svg
          viewBox="0 0 300 300"
          className="h-[245px] w-[245px] sm:h-[260px] sm:w-[260px] select-none"
          role="img"
          aria-label="Hawk-Eye wagon wheel shot map"
        >
          <defs>
            <radialGradient id="hwTurf" cx="50%" cy="50%" r="54%">
              <stop offset="0%" stopColor="#0F3A2A" />
              <stop offset="68%" stopColor="#09241B" />
              <stop offset="100%" stopColor="#05130E" />
            </radialGradient>
            <filter id="hwGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Outer subtle compass ring */}
          <circle cx={CX} cy={CY} r={R + 14} fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
          {/* Main boundary oval */}
          <circle cx={CX} cy={CY} r={R} fill="url(#hwTurf)" stroke="rgba(255,255,255,0.38)" strokeWidth="1.5" />
          {/* Distance rings (50m & 30-yard circle) */}
          <circle cx={CX} cy={CY} r={R * 0.72} fill="none" stroke="rgba(148,163,184,0.11)" strokeWidth="1" />
          <circle cx={CX} cy={CY} r={R * 0.45} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="1" strokeDasharray="4 4" />
          {/* Axis crosshairs */}
          <line x1={CX} y1={CY - R} x2={CX} y2={CY + R} stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
          <line x1={CX - R} y1={CY} x2={CX + R} y2={CY} stroke="rgba(148,163,184,0.08)" strokeWidth="1" />

          {/* Minimal 22-yard pitch strip */}
          <rect x={CX - 5} y={CY - 16} width={10} height={32} rx={2} fill="#C8A97E" fillOpacity="0.82" />

          {/* Compass Zone Labels */}
          <text x={CX} y={CY - R - 20} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#64748B" letterSpacing="1">
            STRAIGHT
          </text>
          <text x={CX - R - 18} y={CY + 3} textAnchor="end" fontSize="8" fontWeight="700" fill="#64748B">
            OFF
          </text>
          <text x={CX + R + 18} y={CY + 3} textAnchor="start" fontSize="8" fontWeight="700" fill="#64748B">
            LEG
          </text>
          <text x={CX} y={CY + R + 25} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#64748B" letterSpacing="1">
            FINE / BEHIND
          </text>

          {/* Historical Wagon Wheel Lines (soft opacity layered by recency) */}
          {history.map((h, i) => {
            if (latestBall && h.seq === latestBall.seq) return null;
            const p = pt(h.meta.angleDeg, h.meta.dist);
            const ageOpacity = 0.14 + (i / Math.max(1, history.length)) * 0.28;
            return (
              <g key={h.seq} opacity={ageOpacity}>
                <line
                  x1={origin.x}
                  y1={origin.y}
                  x2={p.x}
                  y2={p.y}
                  stroke={h.meta.color}
                  strokeWidth={h.meta.label === '6' || h.meta.label === '4' ? 1.5 : 0.9}
                  strokeLinecap="round"
                />
                <circle cx={p.x} cy={p.y} r={h.meta.label === '6' ? 2.4 : 1.7} fill={h.meta.color} />
              </g>
            );
          })}

          {/* Animated Latest Shot Path (keyed by seq for buttery-smooth replay!) */}
          {latestBall && latestMeta && (
            <g key={`latest-${latestBall.seq}`}>
              {!latestMeta.isWicket && (
                <path
                  d={arcD}
                  pathLength={1}
                  fill="none"
                  stroke={latestMeta.color}
                  strokeWidth={latestMeta.label === '6' ? 3.2 : latestMeta.label === '4' ? 2.6 : 2}
                  strokeLinecap="round"
                  filter="url(#hwGlow)"
                  className="animate-draw-shot"
                />
              )}

              {/* Landing Shockwave Ripple */}
              <circle
                cx={latestMeta.isWicket ? origin.x : target.x}
                cy={latestMeta.isWicket ? origin.y : target.y}
                r={latestMeta.label === '6' ? 11 : 8}
                fill="none"
                stroke={latestMeta.color}
                strokeWidth="1.8"
                className="animate-ripple"
              />

              {/* Crisp Impact Marker */}
              <circle
                cx={latestMeta.isWicket ? origin.x : target.x}
                cy={latestMeta.isWicket ? origin.y : target.y}
                r={latestMeta.label === '6' ? 5.2 : 4.2}
                fill="#FFFFFF"
                stroke={latestMeta.color}
                strokeWidth="2.2"
                filter="url(#hwGlow)"
                className="animate-marker-reveal"
              />
            </g>
          )}
        </svg>
      </div>

      {/* Right Side Telemetry Panel */}
      <div className="sm:col-span-5 space-y-3">
        {latestBall && latestMeta ? (
          <div className="rounded-xl border border-slate-800/90 bg-slate-900/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider"
                style={{
                  backgroundColor: `${latestMeta.color}22`,
                  color: latestMeta.color,
                  border: `1px solid ${latestMeta.color}55`,
                }}
              >
                {latestMeta.isWicket
                  ? `OUT · ${latestMeta.zone}`
                  : latestMeta.label === '6'
                    ? 'SIX'
                    : latestMeta.label === '4'
                      ? 'FOUR'
                      : latestMeta.label === '0'
                        ? 'DOT'
                        : `${latestMeta.label} RUN${latestBall.totalRuns === 1 ? '' : 'S'}`}
              </span>
              <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                #{latestBall.seq} · {latestMeta.lengthLabel}
              </span>
            </div>
            <p className="mt-2 text-xs font-semibold text-white">{latestBall.batter}</p>
            <p className="text-[11px] text-slate-400">
              {latestMeta.zone} · off {latestBall.bowler}
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3 text-xs text-slate-500">
            Waiting for first delivery...
          </div>
        )}

        {/* Off-side vs Leg-side Distribution */}
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-3">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
            <span className="text-sky-300">Off {offPct}%</span>
            <span className="text-slate-500">{battingTeam} Split</span>
            <span className="text-emerald-300">Leg {legPct}%</span>
          </div>
          <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-sky-400 transition-all duration-500"
              style={{ width: `${offPct}%` }}
            />
            <div
              className="h-full bg-emerald-400 transition-all duration-500"
              style={{ width: `${legPct}%` }}
            />
          </div>
          <p className="mt-1.5 text-[10px] text-slate-500 tabular-nums">
            {history.length} recent scoring shots plotted · simulated trajectory
          </p>
        </div>

        {/* Mini Outcome Legend */}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> 6s
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-sky-400" /> 4s
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> 1–3
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Wicket
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-purple-400" /> Extra
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------- Broadcast Hawk-Eye 22-Yard Pitch Map ----------
function PitchMapSvg({
  latestBall,
  inningsBalls,
}: {
  latestBall: BallItem | null;
  inningsBalls: BallItem[];
}) {
  const recent = useMemo(
    () => inningsBalls.slice(-18).map((b) => ({ seq: b.seq, meta: getShotMeta(b) })),
    [inningsBalls],
  );

  const lengthCounts = useMemo(() => {
    const map = { Yorker: 0, Full: 0, Good: 0, Short: 0 };
    for (const r of recent) {
      if (r.meta.lengthLabel in map) {
        map[r.meta.lengthLabel as keyof typeof map] += 1;
      }
    }
    return map;
  }, [recent]);

  const lengthTotal =
    lengthCounts.Short + lengthCounts.Good + lengthCounts.Full + lengthCounts.Yorker;

  const mapY = (py: number) => 28 + (1 - py) * 188; // 0 = near batter (bottom), 1 = bowler end (top)
  const mapX = (px: number) => 110 + px * 52;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3 p-3">
      <div className="sm:col-span-6 flex justify-center">
        <svg
          viewBox="0 0 220 245"
          className="h-[240px] w-[215px] select-none"
          role="img"
          aria-label="Hawk-Eye pitch length bounce heatmap"
        >
          {/* Pitch outer turf */}
          <rect x={16} y={12} width={188} height={222} rx={14} fill="#0A271D" stroke="rgba(148,163,184,0.18)" />
          {/* 22-yard strip */}
          <rect x={54} y={24} width={112} height={198} rx={4} fill="#B89B72" fillOpacity="0.82" />

          {/* Length zone bands */}
          <rect x={54} y={24} width={112} height={58} fill="rgba(244,63,94,0.12)" />
          <rect x={54} y={82} width={112} height={62} fill="rgba(16,185,129,0.14)" />
          <rect x={54} y={144} width={112} height={46} fill="rgba(56,189,248,0.14)" />
          <rect x={54} y={190} width={112} height={32} fill="rgba(251,191,36,0.16)" />

          {/* Zone dividers & labels */}
          <line x1={54} x2={166} y1={82} y2={82} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" />
          <line x1={54} x2={166} y1={144} y2={144} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" />
          <line x1={54} x2={166} y1={190} y2={190} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" />

          <text x={22} y={56} fontSize="7.5" fill="#FDA4AF" fontWeight="700">SHORT</text>
          <text x={22} y={116} fontSize="7.5" fill="#6EE7B7" fontWeight="700">GOOD</text>
          <text x={22} y={170} fontSize="7.5" fill="#7DD3FC" fontWeight="700">FULL</text>
          <text x={22} y={204} fontSize="7" fill="#FDE68A" fontWeight="700">YORK</text>

          {/* Stump lines (off / middle / leg) */}
          {[-14, 0, 14].map((dx) => (
            <line
              key={dx}
              x1={110 + dx}
              x2={110 + dx}
              y1={24}
              y2={222}
              stroke="rgba(15,23,42,0.22)"
              strokeWidth="1"
            />
          ))}

          {/* Crease & stumps */}
          <line x1={44} x2={176} y1={210} y2={210} stroke="#F8FAFC" strokeWidth="1.5" />
          {[-12, 0, 12].map((dx) => (
            <rect key={dx} x={110 + dx - 1.5} y={214} width={3} height={8} rx={0.8} fill="#FFFFFF" />
          ))}

          {/* Recent Pitch Bounce Dots */}
          {recent.map((r, i) => {
            const isLatest = latestBall?.seq === r.seq;
            const cx = mapX(r.meta.pitchX);
            const cy = mapY(r.meta.pitchY);
            if (isLatest) {
              return (
                <g key={`p-latest-${r.seq}`}>
                  <circle cx={cx} cy={cy} r={8} fill="none" stroke={r.meta.color} strokeWidth="2" className="animate-ripple" />
                  <circle cx={cx} cy={cy} r={5.2} fill={r.meta.color} stroke="#FFFFFF" strokeWidth="2" className="animate-bounce-dot" />
                </g>
              );
            }
            const op = 0.28 + (i / Math.max(1, recent.length)) * 0.45;
            return <circle key={r.seq} cx={cx} cy={cy} r={3.6} fill={r.meta.color} fillOpacity={op} />;
          })}
        </svg>
      </div>

      {/* Length Breakdown Bars */}
      <div className="sm:col-span-6 space-y-2.5">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
          Bowling Length Mix (Last {recent.length} Balls)
        </p>
        {(
          [
            { k: 'Short', color: '#F43F5E', n: lengthCounts.Short },
            { k: 'Good', color: '#10B981', n: lengthCounts.Good },
            { k: 'Full', color: '#38BDF8', n: lengthCounts.Full },
            { k: 'Yorker', color: '#FBBF24', n: lengthCounts.Yorker },
          ] as const
        ).map((row) => {
          const pct = lengthTotal > 0 ? Math.round((row.n / lengthTotal) * 100) : 0;
          return (
            <div key={row.k} className="space-y-1">
              <div className="flex justify-between text-[11px] tabular-nums">
                <span className="font-medium text-slate-300">{row.k}</span>
                <span className="text-slate-400">
                  {row.n} ({pct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${pct}%`, backgroundColor: row.color }}
                />
              </div>
            </div>
          );
        })}
        <p className="pt-1 text-[10px] text-slate-500">
          Simulated pitch-map projection synced live with every delivery.
        </p>
      </div>
    </div>
  );
}

export function LiveFieldVisualizer({
  latestBall,
  historyBalls,
  battingTeam,
  visible,
  onToggle,
}: LiveFieldVisualizerProps) {
  const [mode, setMode] = useState<TrackerMode>('wheel');

  const inningsBalls = useMemo(
    () =>
      latestBall ? historyBalls.filter((b) => b.innings === latestBall.innings) : historyBalls,
    [historyBalls, latestBall],
  );

  return (
    <section
      aria-label="Live Hawk-Eye shot tracker"
      className="stadium-card overflow-hidden rounded-2xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <Radar className="h-3.5 w-3.5 text-emerald-400" />
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-200">
            Shot Tracker
          </span>

          {visible && (
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950/60 p-0.5">
              <button
                type="button"
                onClick={() => setMode('wheel')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                  mode === 'wheel'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Radar className="h-2.5 w-2.5" /> Wagon Wheel
              </button>
              <button
                type="button"
                onClick={() => setMode('pitch')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                  mode === 'pitch'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Crosshair className="h-2.5 w-2.5" /> Pitch Map
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggle}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:border-slate-600 hover:text-white transition"
        >
          {visible ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>

      {visible &&
        (mode === 'wheel' ? (
          <WagonWheelSvg
            latestBall={latestBall}
            inningsBalls={inningsBalls}
            battingTeam={battingTeam}
          />
        ) : (
          <PitchMapSvg latestBall={latestBall} inningsBalls={inningsBalls} />
        ))}
    </section>
  );
}
