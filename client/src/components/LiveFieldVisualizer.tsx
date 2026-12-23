import { Eye, EyeOff, MapPin } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BallItem } from '../lib/types';

interface LiveFieldVisualizerProps {
  latestBall: BallItem | null;
  historyBalls: BallItem[];
  battingTeam: string;
  bowlingTeam: string;
  visible: boolean;
  onToggle: () => void;
}

interface ShotVector {
  zone: string;
  angleDeg: number; // 0 = straight down (bowler's end), clockwise
  dist: number; // fraction of boundary radius (0..1.08)
  color: string;
  label: string;
  isWicket: boolean;
  isWide: boolean;
}

const SHOT_ZONES_BY_RUNS: Record<string, Array<{ zone: string; angle: number }>> = {
  '6': [
    { zone: 'Long-On', angle: 28 },
    { zone: 'Long-Off', angle: 332 },
    { zone: 'Cow Corner', angle: 58 },
    { zone: 'Deep Mid-Wicket', angle: 76 },
    { zone: 'Deep Extra Cover', angle: 300 },
    { zone: 'Straight', angle: 4 },
  ],
  '4': [
    { zone: 'Cover Drive', angle: 292 },
    { zone: 'Square Cut', angle: 252 },
    { zone: 'Pull Shot', angle: 92 },
    { zone: 'On Drive', angle: 24 },
    { zone: 'Fine Leg', angle: 146 },
    { zone: 'Third Man', angle: 214 },
  ],
  '1': [
    { zone: 'Mid-On', angle: 34 },
    { zone: 'Mid-Off', angle: 326 },
    { zone: 'Mid-Wicket', angle: 78 },
    { zone: 'Cover', angle: 286 },
    { zone: 'Point', angle: 258 },
  ],
  '2': [
    { zone: 'Deep Square', angle: 98 },
    { zone: 'Deep Cover', angle: 296 },
    { zone: 'Long-On', angle: 30 },
    { zone: 'Fine Leg', angle: 138 },
  ],
  '3': [
    { zone: 'Deep Extra Cover', angle: 306 },
    { zone: 'Deep Mid-Wicket', angle: 72 },
  ],
  '0': [
    { zone: 'Forward Defence', angle: 342 },
    { zone: 'Back Foot Block', angle: 18 },
    { zone: 'Pushed to Cover', angle: 294 },
    { zone: 'Played to Mid-On', angle: 36 },
  ],
};

// Deterministic shot vector from seq so every client renders the exact same shot projection
function computeShotVector(ball: BallItem): ShotVector {
  if (ball.isWicket) {
    return {
      zone: ball.wicketType || 'Wicket',
      angleDeg: 0,
      dist: 0.08,
      color: '#F43F5E',
      label: 'W',
      isWicket: true,
      isWide: false,
    };
  }
  if (ball.extraType === 'wide') {
    const side = ball.seq % 2 === 0 ? 235 : 125;
    return {
      zone: 'Wide',
      angleDeg: side,
      dist: 0.28,
      color: '#C084FC',
      label: ball.label,
      isWicket: false,
      isWide: true,
    };
  }
  if (ball.extraType === 'noball') {
    return {
      zone: ball.runsOffBat > 0 ? 'Free Hit!' : 'No-Ball',
      angleDeg: (ball.seq * 67) % 360,
      dist: ball.runsOffBat === 6 ? 1.08 : ball.runsOffBat === 4 ? 0.96 : 0.45,
      color: '#C084FC',
      label: ball.label,
      isWicket: false,
      isWide: false,
    };
  }
  if (ball.runsOffBat === 6) {
    const choices = SHOT_ZONES_BY_RUNS['6'];
    const pick = choices[ball.seq % choices.length];
    return {
      zone: pick.zone,
      angleDeg: pick.angle,
      dist: 1.09,
      color: '#FBBF24',
      label: '6',
      isWicket: false,
      isWide: false,
    };
  }
  if (ball.runsOffBat === 4) {
    const choices = SHOT_ZONES_BY_RUNS['4'];
    const pick = choices[ball.seq % choices.length];
    return {
      zone: pick.zone,
      angleDeg: pick.angle,
      dist: 0.96,
      color: '#38BDF8',
      label: '4',
      isWicket: false,
      isWide: false,
    };
  }
  const key = String(Math.min(3, Math.max(0, ball.totalRuns)));
  const choices = SHOT_ZONES_BY_RUNS[key] || SHOT_ZONES_BY_RUNS['0'];
  const pick = choices[ball.seq % choices.length];
  return {
    zone: pick.zone,
    angleDeg: pick.angle,
    dist: ball.totalRuns === 0 ? 0.16 : ball.totalRuns === 1 ? 0.42 : ball.totalRuns === 2 ? 0.66 : 0.78,
    color: ball.totalRuns === 0 ? '#94A3B8' : '#34D399',
    label: ball.label,
    isWicket: false,
    isWide: false,
  };
}

// SVG Coordinate helpers: field center (260, 130), elliptical stadium rx=215, ry=106
const CX = 260;
const CY = 130;
const RX = 205;
const RY = 104;
// Striker stands at bottom end of pitch, bowler runs in from top end
const BAT_X = CX;
const BAT_Y = CY + 24;
const BOWL_X = CX;
const BOWL_Y = CY - 26;

function polarToField(angleDeg: number, dist: number): { x: number; y: number } {
  // angle 0 = straight down-ground toward bowler (negative Y in SVG)
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: CX + Math.cos(rad) * RX * dist,
    y: CY + Math.sin(rad) * RY * dist,
  };
}

const FIELDERS = [
  { x: CX - 18, y: CY + 42, name: 'Slip' },
  { x: CX - 92, y: CY + 12, name: 'Point' },
  { x: CX - 98, y: CY - 34, name: 'Cover' },
  { x: CX - 42, y: CY - 62, name: 'Mid-Off' },
  { x: CX + 44, y: CY - 62, name: 'Mid-On' },
  { x: CX + 104, y: CY - 20, name: 'Mid-Wkt' },
  { x: CX + 76, y: CY + 46, name: 'Sq Leg' },
  { x: CX + 148, y: CY + 30, name: 'Fine Leg' },
  { x: CX - 150, y: CY + 18, name: '3rd Man' },
];

export function LiveFieldVisualizer({
  latestBall,
  historyBalls,
  battingTeam,
  bowlingTeam,
  visible,
  onToggle,
}: LiveFieldVisualizerProps) {
  const [animPhase, setAnimPhase] = useState<'idle' | 'bowl' | 'hit' | 'done'>('idle');
  const lastSeqRef = useRef<number>(0);

  const shot = useMemo(
    () => (latestBall ? computeShotVector(latestBall) : null),
    [latestBall],
  );

  // Recent scoring shots for the Wagon Wheel overlay
  const wheelShots = useMemo(() => {
    if (!latestBall) return [];
    return historyBalls
      .filter((b) => b.innings === latestBall.innings && (b.totalRuns > 0 || b.isWicket))
      .slice(-24)
      .map((b) => ({ seq: b.seq, shot: computeShotVector(b) }));
  }, [historyBalls, latestBall]);

  // Trigger real-time delivery animation every time a new seq arrives
  useEffect(() => {
    if (!latestBall || latestBall.seq === lastSeqRef.current) return;
    lastSeqRef.current = latestBall.seq;
    setAnimPhase('bowl');
    const t1 = window.setTimeout(() => setAnimPhase('hit'), 380);
    const t2 = window.setTimeout(() => setAnimPhase('done'), 1250);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [latestBall]);

  const targetPt = shot ? polarToField(shot.angleDeg, shot.dist) : { x: BAT_X, y: BAT_Y };
  const ctrlX = (BAT_X + targetPt.x) / 2 + (shot && shot.label === '6' ? 0 : (targetPt.x - CX) * 0.08);
  const ctrlY = (BAT_Y + targetPt.y) / 2 - (shot && shot.label === '6' ? 42 : shot && shot.label === '4' ? 12 : 6);
  const shotPath = `M ${BAT_X} ${BAT_Y} Q ${ctrlX} ${ctrlY} ${targetPt.x} ${targetPt.y}`;

  return (
    <section
      aria-label="Live stadium shot projection"
      className="stadium-card overflow-hidden rounded-2xl"
    >
      {/* Compact Header Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/70 px-4 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span className="truncate text-[11px] font-bold uppercase tracking-[0.12em] text-slate-200">
            Live Pitch &amp; Wagon Wheel
          </span>
          {latestBall && shot && (
            <span
              className="hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
              style={{
                backgroundColor: `${shot.color}22`,
                color: shot.color,
                border: `1px solid ${shot.color}55`,
              }}
            >
              {shot.isWicket ? `OUT · ${shot.zone}` : `${shot.label} · ${shot.zone}`}
            </span>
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

      {visible && (
        <div className="relative bg-gradient-to-b from-[#06130E] via-[#071812] to-[#06110D] p-2 sm:p-3">
          <svg
            viewBox="0 0 520 260"
            className="mx-auto block w-full max-w-[660px] select-none"
            role="img"
            aria-label={
              latestBall && shot
                ? `${latestBall.batter} hits ${shot.label} toward ${shot.zone} off ${latestBall.bowler}`
                : 'Cricket field visualizer'
            }
          >
            <defs>
              <radialGradient id="turfGlow" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="#145338" />
                <stop offset="55%" stopColor="#0D3B27" />
                <stop offset="100%" stopColor="#072217" />
              </radialGradient>
              <linearGradient id="pitchGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#C8A97E" stopOpacity="0.88" />
                <stop offset="50%" stopColor="#DEC298" stopOpacity="0.94" />
                <stop offset="100%" stopColor="#C2A074" stopOpacity="0.88" />
              </linearGradient>
              <filter id="glowBall" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="2.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Outer Stadium Oval / Stands Ring */}
            <ellipse cx={CX} cy={CY} rx={226} ry={118} fill="#091521" stroke="rgba(148,163,184,0.16)" strokeWidth="1.5" />

            {/* Mowed Grass Field */}
            <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="url(#turfGlow)" stroke="rgba(255,255,255,0.45)" strokeWidth="2" />

            {/* Subtle mowed turf stripes */}
            {[-120, -60, 0, 60, 120].map((offset) => (
              <rect
                key={offset}
                x={CX + offset - 14}
                y={CY - RY}
                width={28}
                height={RY * 2}
                fill="rgba(255,255,255,0.025)"
                clipPath="inset(0 round 50%)"
              />
            ))}

            {/* 30-yard Fielding Circle */}
            <ellipse
              cx={CX}
              cy={CY}
              rx={RX * 0.56}
              ry={RY * 0.56}
              fill="none"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="1.2"
              strokeDasharray="6 5"
            />

            {/* 22-Yard Pitch Strip */}
            <rect
              x={CX - 11}
              y={CY - 34}
              width={22}
              height={68}
              rx={3}
              fill="url(#pitchGrad)"
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="0.8"
            />
            {/* Crease Lines */}
            <line x1={CX - 15} x2={CX + 15} y1={CY - 24} y2={CY - 24} stroke="rgba(255,255,255,0.78)" strokeWidth="1.1" />
            <line x1={CX - 15} x2={CX + 15} y1={CY + 24} y2={CY + 24} stroke="rgba(255,255,255,0.78)" strokeWidth="1.1" />

            {/* Historical Wagon Wheel Rays */}
            {wheelShots.map(({ seq, shot: s }) => {
              const p = polarToField(s.angleDeg, s.dist);
              const isLatest = latestBall?.seq === seq;
              return (
                <g key={seq} opacity={isLatest ? 0 : 0.28}>
                  <line
                    x1={BAT_X}
                    y1={BAT_Y}
                    x2={p.x}
                    y2={p.y}
                    stroke={s.color}
                    strokeWidth={s.label === '6' || s.label === '4' ? 1.4 : 0.8}
                  />
                  <circle cx={p.x} cy={p.y} r={2} fill={s.color} />
                </g>
              );
            })}

            {/* Fielders (subtle tactical dots for bowling team) */}
            {FIELDERS.map((f) => (
              <g key={f.name}>
                <circle
                  cx={f.x}
                  cy={f.y}
                  r={4.2}
                  fill="#0F172A"
                  stroke="#F59E0B"
                  strokeWidth="1.5"
                />
                <circle cx={f.x} cy={f.y} r={1.6} fill="#FBBF24" />
              </g>
            ))}

            {/* Wicket Stumps — Bowler End (top) */}
            {[-3, 0, 3].map((dx) => (
              <circle key={`ts-${dx}`} cx={CX + dx} cy={CY - 28} r={1.1} fill="#F8FAFC" />
            ))}

            {/* Wicket Stumps — Striker End (bottom) — shatter on WICKET! */}
            {[-3, 0, 3].map((dx, i) => (
              <g
                key={`bs-${dx}`}
                style={{
                  transformOrigin: `${CX}px ${CY + 28}px`,
                  transform:
                    shot?.isWicket && animPhase !== 'bowl'
                      ? `translate(${(i - 1) * 9}px, ${4 + i * 2}px) rotate(${(i - 1) * 48}deg)`
                      : 'none',
                  transition: 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              >
                <rect
                  x={CX + dx - 0.9}
                  y={CY + 26}
                  width={1.8}
                  height={5.5}
                  rx={0.5}
                  fill={shot?.isWicket && animPhase !== 'bowl' ? '#F43F5E' : '#F8FAFC'}
                />
              </g>
            ))}

            {/* Bowler Player Marker (animates run-up) */}
            <g
              style={{
                transform:
                  animPhase === 'bowl' ? 'translateY(8px)' : 'translateY(0px)',
                transition: 'transform 0.35s ease-out',
              }}
            >
              <circle cx={BOWL_X} cy={BOWL_Y - 12} r={6} fill="#F59E0B" stroke="#080D14" strokeWidth="1.5" />
              <text x={BOWL_X} y={BOWL_Y - 9.2} textAnchor="middle" fontSize="5.2" fontWeight="800" fill="#080D14">
                B
              </text>
            </g>

            {/* Non-Striker Marker */}
            <g
              style={{
                transform:
                  animPhase === 'hit' && latestBall && latestBall.totalRuns > 0 && latestBall.totalRuns < 4
                    ? 'translateY(28px)'
                    : 'translateY(0px)',
                transition: 'transform 0.7s ease-in-out',
              }}
            >
              <circle cx={CX - 9} cy={CY - 18} r={4.6} fill="#38BDF8" stroke="#080D14" strokeWidth="1.3" />
            </g>

            {/* Striker Player + Animated Bat */}
            <g
              style={{
                transform:
                  animPhase === 'hit' && latestBall && latestBall.totalRuns > 0 && latestBall.totalRuns < 4
                    ? 'translateY(-24px)'
                    : 'translateY(0px)',
                transition: 'transform 0.7s ease-in-out',
              }}
            >
              {/* Bat swing */}
              <line
                x1={BAT_X + 4}
                y1={BAT_Y + 3}
                x2={BAT_X + 12}
                y2={BAT_Y - 5}
                stroke="#FDE68A"
                strokeWidth="2.6"
                strokeLinecap="round"
                style={{
                  transformOrigin: `${BAT_X + 4}px ${BAT_Y + 3}px`,
                  transform: animPhase === 'hit' ? 'rotate(-105deg)' : 'rotate(0deg)',
                  transition: 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />
              <circle cx={BAT_X} cy={BAT_Y + 5} r={6} fill="#38BDF8" stroke="#080D14" strokeWidth="1.5" />
              <text x={BAT_X} y={BAT_Y + 7.8} textAnchor="middle" fontSize="5.2" fontWeight="800" fill="#080D14">
                S
              </text>
            </g>

            {/* Ball Delivery Zip (Bowler -> Crease) */}
            {latestBall && animPhase === 'bowl' && (
              <circle
                cx={BOWL_X}
                cy={BOWL_Y}
                r={3.2}
                fill="#FFFFFF"
                filter="url(#glowBall)"
              >
                <animate
                  attributeName="cy"
                  from={String(BOWL_Y)}
                  to={String(BAT_Y)}
                  dur="0.36s"
                  fill="freeze"
                />
              </circle>
            )}

            {/* Animated Shot Trajectory Arc + Impact Ring */}
            {latestBall && shot && (animPhase === 'hit' || animPhase === 'done') && (
              <g>
                {!shot.isWicket && (
                  <path
                    d={shotPath}
                    fill="none"
                    stroke={shot.color}
                    strokeWidth={shot.label === '6' ? 3.2 : shot.label === '4' ? 2.6 : 1.9}
                    strokeLinecap="round"
                    strokeDasharray={shot.label === '6' ? 'none' : '5 3'}
                    opacity={animPhase === 'hit' ? 0.95 : 0.72}
                  />
                )}

                {/* Expanding shockwave on boundary or wicket */}
                {(shot.label === '6' || shot.label === '4' || shot.isWicket) && (
                  <circle
                    cx={shot.isWicket ? CX : targetPt.x}
                    cy={shot.isWicket ? CY + 28 : targetPt.y}
                    r={shot.label === '6' ? 16 : 12}
                    fill={shot.color}
                    fillOpacity="0.22"
                    stroke={shot.color}
                    strokeWidth="1.5"
                  >
                    <animate attributeName="r" values="4;18;12" dur="0.7s" repeatCount="1" />
                    <animate attributeName="opacity" values="1;0.55;0.25" dur="0.7s" fill="freeze" />
                  </circle>
                )}

                {/* Final Ball Position Marker */}
                <circle
                  cx={shot.isWicket ? CX : targetPt.x}
                  cy={shot.isWicket ? CY + 28 : targetPt.y}
                  r={shot.label === '6' ? 5.2 : 4}
                  fill="#FFFFFF"
                  stroke={shot.color}
                  strokeWidth="2.2"
                  filter="url(#glowBall)"
                />
              </g>
            )}

            {/* Field Legend */}
            <text x={14} y={248} fontSize="8.5" fill="#94A3B8" fontWeight="600">
              {battingTeam} (S = Striker) · {bowlingTeam} (B = Bowler)
            </text>
            <text x={506} y={248} textAnchor="end" fontSize="8.5" fill="#64748B">
              Wagon wheel: last {wheelShots.length} scoring shots
            </text>
          </svg>

          {/* Compact Live Callout Overlay */}
          {latestBall && shot && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 px-1.5 text-[11px]">
              <p className="text-slate-300">
                <strong className="text-white">{latestBall.batter}</strong>
                {shot.isWicket ? (
                  <span className="text-rose-400 font-semibold">
                    {' '}
                    — OUT ({shot.zone}) off {latestBall.bowler}
                  </span>
                ) : (
                  <>
                    {' '}
                    <span className="text-slate-500">played</span>{' '}
                    <strong style={{ color: shot.color }}>
                      {shot.label === '6'
                        ? 'SIX'
                        : shot.label === '4'
                          ? 'FOUR'
                          : shot.label === '0'
                            ? 'dot ball'
                            : `${shot.label}`}
                    </strong>{' '}
                    <span className="text-slate-400">to {shot.zone}</span>
                  </>
                )}
              </p>
              <span className="text-[10px] text-slate-500 tabular-nums">
                Ball #{latestBall.seq} · Over {latestBall.over}
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
