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
  angleDeg: number;
  dist: number;
  color: string;
  label: string;
  lengthLabel: 'Yorker' | 'Full' | 'Good' | 'Short' | 'Wide';
  pitchY: number;
  pitchX: number;
  isWicket: boolean;
}

const ZONES: Record<string, Array<{ zone: string; angle: number; side: 'off' | 'leg' | 'straight' }>> = {
  '6': [
    { zone: 'Long-on', angle: 26, side: 'leg' },
    { zone: 'Long-off', angle: 334, side: 'off' },
    { zone: 'Cow corner', angle: 56, side: 'leg' },
    { zone: 'Deep mid-wicket', angle: 82, side: 'leg' },
    { zone: 'Extra cover', angle: 298, side: 'off' },
    { zone: 'Straight', angle: 2, side: 'straight' },
  ],
  '4': [
    { zone: 'Cover drive', angle: 290, side: 'off' },
    { zone: 'Square cut', angle: 254, side: 'off' },
    { zone: 'Pull shot', angle: 96, side: 'leg' },
    { zone: 'On drive', angle: 24, side: 'leg' },
    { zone: 'Fine leg', angle: 148, side: 'leg' },
    { zone: 'Third man', angle: 216, side: 'off' },
  ],
  '1': [
    { zone: 'Mid-on', angle: 32, side: 'leg' },
    { zone: 'Mid-off', angle: 328, side: 'off' },
    { zone: 'Mid-wicket', angle: 78, side: 'leg' },
    { zone: 'Cover', angle: 288, side: 'off' },
    { zone: 'Point', angle: 260, side: 'off' },
  ],
  '2': [
    { zone: 'Deep square leg', angle: 100, side: 'leg' },
    { zone: 'Deep cover', angle: 296, side: 'off' },
    { zone: 'Long-on', angle: 30, side: 'leg' },
    { zone: 'Fine leg', angle: 140, side: 'leg' },
  ],
  '3': [
    { zone: 'Deep cover', angle: 304, side: 'off' },
    { zone: 'Deep mid-wicket', angle: 70, side: 'leg' },
  ],
  '0': [
    { zone: 'Cover defence', angle: 308, side: 'off' },
    { zone: 'Back foot block', angle: 14, side: 'straight' },
    { zone: 'Mid-off block', angle: 336, side: 'off' },
    { zone: 'Mid-on push', angle: 28, side: 'leg' },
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
      zone: ball.wicketType || 'wicket',
      side: 'straight',
      angleDeg: 0,
      dist: 0.14,
      color: '#B42318',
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
      color: '#6B21A8',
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
      color: '#A16207',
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
      color: '#1D4ED8',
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
        ? '#6B21A8'
        : ball.totalRuns === 0
          ? '#6C737C'
          : '#135D3B',
    label: ball.label,
    lengthLabel,
    pitchY: 0.1 + r * 0.72,
    pitchX: (r2 - 0.5) * 0.7,
    isWicket: false,
  };
}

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
  const R = 112;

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
    y: (origin.y + target.y) / 2 - (latestMeta?.label === '6' ? 24 : 7),
  };
  const arcD = `M ${origin.x} ${origin.y} Q ${ctrl.x} ${ctrl.y} ${target.x} ${target.y}`;

  const offRuns = history.filter((h) => h.meta.side === 'off').reduce((s, h) => s + h.runs, 0);
  const legRuns = history.filter((h) => h.meta.side === 'leg').reduce((s, h) => s + h.runs, 0);
  const sideTotal = Math.max(1, offRuns + legRuns);
  const offPct = Math.round((offRuns / sideTotal) * 100);
  const legPct = 100 - offPct;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-5 pt-4">
      <div className="sm:col-span-6 flex justify-center">
        <svg
          viewBox="0 0 300 300"
          className="h-[240px] w-[240px] sm:h-[256px] sm:w-[256px] select-none"
          role="img"
          aria-label="Wagon wheel shot map"
        >
          {/* Classic rich mowed-turf stadium oval */}
          <defs>
            <radialGradient id="cricketTurf" cx="50%" cy="50%" r="54%">
              <stop offset="0%" stopColor="#1E7B48" />
              <stop offset="65%" stopColor="#16653A" />
              <stop offset="100%" stopColor="#104C2B" />
            </radialGradient>
            <clipPath id="ovalClip">
              <circle cx={CX} cy={CY} r={R} />
            </clipPath>
          </defs>
          <circle cx={CX} cy={CY} r={R} fill="url(#cricketTurf)" stroke="#FFFFFF" strokeWidth="2.5" />
          <g clipPath="url(#ovalClip)">
            {[-90, -45, 0, 45, 90].map((off) => (
              <rect key={off} x={CX + off - 11} y={CY - R} width={22} height={R * 2} fill="rgba(255,255,255,0.045)" />
            ))}
          </g>
          <circle cx={CX} cy={CY} r={R + 1.5} fill="none" stroke="#0F4C35" strokeOpacity="0.35" strokeWidth="1" />
          <circle cx={CX} cy={CY} r={R * 0.7} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
          <circle cx={CX} cy={CY} r={R * 0.44} fill="none" stroke="rgba(255,255,255,0.48)" strokeWidth="1.2" strokeDasharray="4 4" />
          <line x1={CX} y1={CY - R} x2={CX} y2={CY + R} stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
          <line x1={CX - R} y1={CY} x2={CX + R} y2={CY} stroke="rgba(255,255,255,0.1)" strokeWidth="1" />

          {/* 22-yard pitch */}
          <rect x={CX - 5.5} y={CY - 17} width={11} height={34} rx={1.5} fill="#E4CCA6" stroke="#A68B60" strokeOpacity="0.6" strokeWidth="0.7" />

          <text x={CX} y={CY - R - 10} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#43504A">
            Straight
          </text>
          <text x={CX - R - 8} y={CY + 3} textAnchor="end" fontSize="9.5" fontWeight="600" fill="#43504A">
            Off
          </text>
          <text x={CX + R + 8} y={CY + 3} textAnchor="start" fontSize="9.5" fontWeight="600" fill="#43504A">
            Leg
          </text>
          <text x={CX} y={CY + R + 16} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#43504A">
            Behind
          </text>

          {/* Past shots */}
          {history.map((h, i) => {
            if (latestBall && h.seq === latestBall.seq) return null;
            const p = pt(h.meta.angleDeg, h.meta.dist);
            const ageOpacity = 0.28 + (i / Math.max(1, history.length)) * 0.42;
            const brightColor =
              h.meta.label === '6'
                ? '#FBBF24'
                : h.meta.label === '4'
                  ? '#60A5FA'
                  : h.meta.isWicket
                    ? '#F87171'
                    : '#A7F3D0';
            return (
              <g key={h.seq} opacity={ageOpacity}>
                <line
                  x1={origin.x}
                  y1={origin.y}
                  x2={p.x}
                  y2={p.y}
                  stroke={brightColor}
                  strokeWidth={h.meta.label === '6' || h.meta.label === '4' ? 1.8 : 1.1}
                  strokeLinecap="round"
                />
                <circle cx={p.x} cy={p.y} r={h.meta.label === '6' ? 2.6 : 1.8} fill={brightColor} />
              </g>
            );
          })}

          {/* Active delivery */}
          {latestBall && latestMeta && (() => {
            const activeCol =
              latestMeta.label === '6'
                ? '#FBBF24'
                : latestMeta.label === '4'
                  ? '#60A5FA'
                  : latestMeta.isWicket
                    ? '#FB7185'
                    : '#6EE7B7';
            return (
              <g key={`latest-${latestBall.seq}`}>
                {!latestMeta.isWicket && (
                  <path
                    d={arcD}
                    pathLength={1}
                    fill="none"
                    stroke={activeCol}
                    strokeWidth={latestMeta.label === '6' ? 3.2 : latestMeta.label === '4' ? 2.8 : 2.2}
                    strokeLinecap="round"
                    className="animate-draw-shot"
                  />
                )}
                <circle
                  cx={latestMeta.isWicket ? origin.x : target.x}
                  cy={latestMeta.isWicket ? origin.y : target.y}
                  r={latestMeta.label === '6' ? 10 : 7}
                  fill="none"
                  stroke={activeCol}
                  strokeWidth="1.8"
                  className="animate-ripple"
                />
                <circle
                  cx={latestMeta.isWicket ? origin.x : target.x}
                  cy={latestMeta.isWicket ? origin.y : target.y}
                  r={latestMeta.label === '6' ? 5 : 4.2}
                  fill="#FFFFFF"
                  stroke={activeCol}
                  strokeWidth="2.4"
                  className="animate-marker-reveal"
                />
              </g>
            );
          })()}
        </svg>
      </div>

      {/* Plain editorial summary beside the wheel */}
      <div className="sm:col-span-6 space-y-5">
        {latestBall && latestMeta ? (
          <div className="pb-4 rule-b">
            <p className="text-xs font-semibold" style={{ color: latestMeta.color }}>
              {latestMeta.isWicket
                ? `Wicket (${latestMeta.zone})`
                : latestMeta.label === '6'
                  ? 'Six'
                  : latestMeta.label === '4'
                    ? 'Four'
                    : latestMeta.label === '0'
                      ? 'Dot ball'
                      : `${latestMeta.label} run${latestBall.totalRuns === 1 ? '' : 's'}`}
              <span className="font-normal text-[#6C737C]">
                {' '}· {latestMeta.lengthLabel} length · #{latestBall.seq}
              </span>
            </p>
            <p className="mt-1 text-base font-semibold text-[#111315]">
              {latestBall.batter}
            </p>
            <p className="text-sm text-[#4B5158]">
              {latestMeta.zone} off {latestBall.bowler}
            </p>
          </div>
        ) : (
          <p className="text-sm text-[#6C737C]">Waiting for first delivery.</p>
        )}

        <div>
          <div className="flex items-baseline justify-between text-xs tabular-nums">
            <span className="font-medium text-[#1D4ED8]">Off side {offPct}%</span>
            <span className="text-[#6C737C]">{battingTeam}</span>
            <span className="font-medium text-[#135D3B]">Leg side {legPct}%</span>
          </div>
          <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-[#ECEAE3]">
            <div className="h-full bg-[#1D4ED8] transition-all duration-500" style={{ width: `${offPct}%` }} />
            <div className="h-full bg-[#135D3B] transition-all duration-500" style={{ width: `${legPct}%` }} />
          </div>
          <p className="mt-2 text-xs text-[#6C737C] tabular-nums">
            Last {history.length} scoring shots plotted from delivery outcomes.
          </p>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#4B5158]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#A16207]" /> Six
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#1D4ED8]" /> Four
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#135D3B]" /> 1–3
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#B42318]" /> Wicket
          </span>
        </div>
      </div>
    </div>
  );
}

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

  const mapY = (py: number) => 28 + (1 - py) * 188;
  const mapX = (px: number) => 118 + px * 50;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-5 pt-4">
      <div className="sm:col-span-6 flex justify-center">
        <svg
          viewBox="0 0 236 245"
          className="h-[236px] w-[228px] select-none"
          role="img"
          aria-label="Pitch length map"
        >
          <rect x={12} y={12} width={212} height={222} rx={10} fill="#E6EFEA" stroke="#135D3B" strokeOpacity="0.25" />
          <rect x={64} y={24} width={108} height={198} rx={3} fill="#D5C1A1" />

          <rect x={64} y={24} width={108} height={58} fill="rgba(180,35,24,0.09)" />
          <rect x={64} y={82} width={108} height={62} fill="rgba(19,93,59,0.10)" />
          <rect x={64} y={144} width={108} height={46} fill="rgba(29,78,216,0.09)" />
          <rect x={64} y={190} width={108} height={32} fill="rgba(161,98,7,0.12)" />

          <line x1={64} x2={172} y1={82} y2={82} stroke="#111315" strokeOpacity="0.18" strokeDasharray="3 3" />
          <line x1={64} x2={172} y1={144} y2={144} stroke="#111315" strokeOpacity="0.18" strokeDasharray="3 3" />
          <line x1={64} x2={172} y1={190} y2={190} stroke="#111315" strokeOpacity="0.18" strokeDasharray="3 3" />

          <text x={56} y={56} textAnchor="end" fontSize="9" fill="#4B5158" fontWeight="600">Short</text>
          <text x={56} y={116} textAnchor="end" fontSize="9" fill="#4B5158" fontWeight="600">Good</text>
          <text x={56} y={170} textAnchor="end" fontSize="9" fill="#4B5158" fontWeight="600">Full</text>
          <text x={56} y={208} textAnchor="end" fontSize="9" fill="#4B5158" fontWeight="600">Yorker</text>

          {[-14, 0, 14].map((dx) => (
            <line key={dx} x1={118 + dx} x2={118 + dx} y1={24} y2={222} stroke="#111315" strokeOpacity="0.14" strokeWidth="1" />
          ))}

          <line x1={58} x2={178} y1={210} y2={210} stroke="#FFFFFF" strokeWidth="1.6" />
          {[-12, 0, 12].map((dx) => (
            <rect key={dx} x={118 + dx - 1.5} y={214} width={3} height={8} rx={0.8} fill="#111315" />
          ))}

          {recent.map((r, i) => {
            const isLatest = latestBall?.seq === r.seq;
            const cx = mapX(r.meta.pitchX);
            const cy = mapY(r.meta.pitchY);
            if (isLatest) {
              return (
                <g key={`p-latest-${r.seq}`}>
                  <circle cx={cx} cy={cy} r={8} fill="none" stroke={r.meta.color} strokeWidth="1.8" className="animate-ripple" />
                  <circle cx={cx} cy={cy} r={5} fill={r.meta.color} stroke="#FFFFFF" strokeWidth="2" className="animate-bounce-dot" />
                </g>
              );
            }
            const op = 0.28 + (i / Math.max(1, recent.length)) * 0.48;
            return <circle key={r.seq} cx={cx} cy={cy} r={3.5} fill={r.meta.color} fillOpacity={op} />;
          })}
        </svg>
      </div>

      <div className="sm:col-span-6 space-y-3">
        <p className="text-sm font-semibold text-[#111315]">
          Length mix (last {lengthTotal} legal lengths)
        </p>
        {(
          [
            { k: 'Short', color: '#B42318', n: lengthCounts.Short },
            { k: 'Good', color: '#135D3B', n: lengthCounts.Good },
            { k: 'Full', color: '#1D4ED8', n: lengthCounts.Full },
            { k: 'Yorker', color: '#A16207', n: lengthCounts.Yorker },
          ] as const
        ).map((row) => {
          const pct = lengthTotal > 0 ? Math.round((row.n / lengthTotal) * 100) : 0;
          return (
            <div key={row.k} className="space-y-1">
              <div className="flex justify-between text-xs tabular-nums">
                <span className="font-medium text-[#111315]">{row.k}</span>
                <span className="text-[#4B5158]">
                  {row.n} · {pct}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECEAE3]">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${pct}%`, backgroundColor: row.color }}
                />
              </div>
            </div>
          );
        })}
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
    <section aria-label="Shot map" className="rounded-xl bg-white border border-[#0F4C35]/12 shadow-sm p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4">
          <h3 className="text-sm font-semibold text-[#111315]">Shot map</h3>
          {visible && (
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setMode('wheel')}
                className={`pb-0.5 font-medium transition-colors ${
                  mode === 'wheel'
                    ? 'border-b-2 border-[#135D3B] text-[#111315]'
                    : 'text-[#6C737C] hover:text-[#111315]'
                }`}
              >
                Wagon wheel
              </button>
              <button
                type="button"
                onClick={() => setMode('pitch')}
                className={`pb-0.5 font-medium transition-colors ${
                  mode === 'pitch'
                    ? 'border-b-2 border-[#135D3B] text-[#111315]'
                    : 'text-[#6C737C] hover:text-[#111315]'
                }`}
              >
                Pitch map
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggle}
          className="text-xs font-medium text-[#4B5158] hover:text-[#111315] transition-colors"
        >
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
