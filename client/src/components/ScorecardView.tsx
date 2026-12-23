import { useState } from 'react';
import type { BallItem, InningsScorecard, MatchInfo, MatchScorecard } from '../lib/types';
import { MatchAnalyticsStrip, WinProbabilityChart } from './MatchInsights';

interface ScorecardViewProps {
  match: MatchInfo;
  scorecard: MatchScorecard;
  balls: BallItem[];
}

function OverManhattanChart({ innings }: { innings: InningsScorecard }) {
  if (innings.overSummaries.length === 0) return null;
  const maxRuns = Math.max(12, ...innings.overSummaries.map((o) => o.runs));
  const width = 420;
  const height = 148;
  const barSlot = width / Math.max(6, innings.overSummaries.length);

  return (
    <div className="stadium-card rounded-xl p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
          Runs Per Over
        </h4>
        <div className="flex items-center gap-2.5 text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-emerald-400" /> 0–5
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-sky-400" /> 6–10
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-amber-400" /> 11+
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> W
          </span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-36 w-full"
        role="img"
        aria-label={`Runs per over chart for innings ${innings.innings}`}
      >
        <defs>
          <linearGradient id="barLow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="100%" stopColor="#059669" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id="barMid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#0284C7" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id="barHigh" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FBBF24" />
            <stop offset="100%" stopColor="#D97706" stopOpacity="0.7" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75, 1].map((frac) => {
          const y = height - 26 - frac * (height - 50);
          return (
            <line
              key={frac}
              x1={0}
              x2={width}
              y1={y}
              y2={y}
              stroke="rgba(148,163,184,0.12)"
              strokeDasharray="3 4"
            />
          );
        })}

        {innings.overSummaries.map((ov, i) => {
          const barW = Math.min(36, barSlot * 0.56);
          const x = i * barSlot + (barSlot - barW) / 2;
          const barH = Math.max(5, (ov.runs / maxRuns) * (height - 50));
          const y = height - 26 - barH;
          const fill =
            ov.runs >= 11 ? 'url(#barHigh)' : ov.runs >= 6 ? 'url(#barMid)' : 'url(#barLow)';

          return (
            <g key={ov.over}>
              <rect x={x} y={y} width={barW} height={barH} rx={6} fill={fill} />
              <text
                x={x + barW / 2}
                y={y - 6}
                textAnchor="middle"
                fill="#F1F5F9"
                fontSize="10.5"
                fontWeight="700"
              >
                {ov.runs}
              </text>
              {Array.from({ length: ov.wickets }).map((_, wi) => (
                <circle
                  key={wi}
                  cx={x + barW / 2 + (wi - (ov.wickets - 1) / 2) * 9}
                  cy={Math.max(8, y - 18)}
                  r={3.8}
                  fill="#EF4444"
                  stroke="#0B111C"
                  strokeWidth="1.2"
                />
              ))}
              <text
                x={x + barW / 2}
                y={height - 8}
                textAnchor="middle"
                fill="#94A3B8"
                fontSize="10"
              >
                Ov {ov.over}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function CumulativeWormChart({ scorecard }: { scorecard: MatchScorecard }) {
  const inn1 = scorecard.innings1;
  const inn2 = scorecard.innings2;
  if (inn1.overSummaries.length === 0) return null;

  const toPoints = (inn: InningsScorecard) => {
    let total = 0;
    const pts = [{ over: 0, runs: 0, wickets: 0 }];
    for (const ov of inn.overSummaries) {
      total += ov.runs;
      pts.push({ over: ov.over, runs: total, wickets: ov.wickets });
    }
    return pts;
  };

  const p1 = toPoints(inn1);
  const p2 = inn2 ? toPoints(inn2) : [];
  const maxOver = Math.max(scorecard.oversPerInnings, ...p1.map((p) => p.over));
  const maxRuns = Math.max(
    20,
    ...p1.map((p) => p.runs),
    ...p2.map((p) => p.runs),
  );

  const width = 420;
  const height = 148;
  const padX = 26;
  const padTop = 14;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const xOf = (over: number) => padX + (over / maxOver) * innerW;
  const yOf = (runs: number) => padTop + innerH - (runs / maxRuns) * innerH;
  const pathOf = (pts: typeof p1) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.over)} ${yOf(p.runs)}`).join(' ');

  return (
    <div className="stadium-card rounded-xl p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
          Cumulative Run Worm
        </h4>
        <div className="flex items-center gap-3 text-[10px]">
          <span className="inline-flex items-center gap-1 text-sky-300">
            <span className="h-0.5 w-3 bg-sky-400" /> {inn1.battingTeam}
          </span>
          {inn2 && (
            <span className="inline-flex items-center gap-1 text-amber-300">
              <span className="h-0.5 w-3 bg-amber-400" /> {inn2.battingTeam}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-36 w-full"
        role="img"
        aria-label="Cumulative run comparison worm chart"
      >
        {[0, 0.5, 1].map((frac) => {
          const val = Math.round(maxRuns * frac);
          const y = yOf(val);
          return (
            <g key={frac}>
              <line
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="rgba(148,163,184,0.12)"
                strokeDasharray="3 4"
              />
              <text x={padX - 6} y={y + 3} textAnchor="end" fill="#64748B" fontSize="9">
                {val}
              </text>
            </g>
          );
        })}

        {Array.from({ length: maxOver + 1 }).map((_, ov) => (
          <text
            key={ov}
            x={xOf(ov)}
            y={height - 8}
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="9.5"
          >
            {ov}
          </text>
        ))}

        {/* Innings 1 line */}
        <path d={pathOf(p1)} fill="none" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {p1.slice(1).map((p) => (
          <circle
            key={`p1-${p.over}`}
            cx={xOf(p.over)}
            cy={yOf(p.runs)}
            r={p.wickets > 0 ? 4 : 2.6}
            fill={p.wickets > 0 ? '#EF4444' : '#38BDF8'}
            stroke="#0B111C"
            strokeWidth="1.2"
          />
        ))}

        {/* Innings 2 line */}
        {p2.length > 1 && (
          <>
            <path d={pathOf(p2)} fill="none" stroke="#FBBF24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            {p2.slice(1).map((p) => (
              <circle
                key={`p2-${p.over}`}
                cx={xOf(p.over)}
                cy={yOf(p.runs)}
                r={p.wickets > 0 ? 4 : 2.6}
                fill={p.wickets > 0 ? '#EF4444' : '#FBBF24'}
                stroke="#0B111C"
                strokeWidth="1.2"
              />
            ))}
          </>
        )}
      </svg>
    </div>
  );
}

function RunBreakdownBar({ innings }: { innings: InningsScorecard }) {
  if (innings.runs === 0) return null;
  const foursRuns = innings.batters.reduce((s, b) => s + b.fours * 4, 0);
  const sixesRuns = innings.batters.reduce((s, b) => s + b.sixes * 6, 0);
  const extraRuns = innings.extras.total;
  const runningRuns = Math.max(0, innings.runs - foursRuns - sixesRuns - extraRuns);

  const segments = [
    { label: '1s/2s/3s', runs: runningRuns, color: '#10B981' },
    { label: 'Fours', runs: foursRuns, color: '#38BDF8' },
    { label: 'Sixes', runs: sixesRuns, color: '#FBBF24' },
    { label: 'Extras', runs: extraRuns, color: '#A855F7' },
  ];

  return (
    <div className="stadium-card rounded-xl p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
          Scoring Breakdown ({innings.battingTeam})
        </h4>
        <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
          {innings.runs} total runs
        </span>
      </div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
        {segments.map((seg) =>
          seg.runs > 0 ? (
            <div
              key={seg.label}
              title={`${seg.label}: ${seg.runs} runs (${Math.round((seg.runs / innings.runs) * 100)}%)`}
              style={{
                width: `${(seg.runs / innings.runs) * 100}%`,
                backgroundColor: seg.color,
              }}
              className="h-full transition-all duration-500"
            />
          ) : null,
        )}
      </div>
      <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
        {segments.map((seg) => (
          <div key={seg.label} className="flex items-center justify-between rounded-lg bg-slate-900/60 px-2.5 py-1.5">
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} />
              {seg.label}
            </span>
            <span className="font-bold text-slate-100 tabular-nums">{seg.runs}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ScorecardView({ match, scorecard, balls }: ScorecardViewProps) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(scorecard.currentInnings);
  const activeInn: InningsScorecard =
    selectedInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;

  const teamAHasPlayers = Boolean(match.teamA.players?.length);
  const teamBHasPlayers = Boolean(match.teamB.players?.length);

  return (
    <div className="space-y-4">
      {scorecard.innings2 && (
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900/80 p-1">
          {[scorecard.innings1, scorecard.innings2].map((inn) => (
            <button
              key={inn.innings}
              type="button"
              onClick={() => setSelectedInnings(inn.innings)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeInn.innings === inn.innings
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {inn.battingTeam} {inn.runs}/{inn.wickets} ({inn.overs})
            </button>
          ))}
        </div>
      )}

      {/* Win Probability Timeline */}
      <WinProbabilityChart match={match} scorecard={scorecard} balls={balls} />

      {/* Analytics Charts Grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <OverManhattanChart innings={activeInn} />
        <CumulativeWormChart scorecard={scorecard} />
      </div>

      {/* Pressure, Boundary %, Projection Ladder & Match Phases */}
      <MatchAnalyticsStrip
        innings={activeInn}
        balls={balls}
        oversPerInnings={match.oversPerInnings}
      />

      <RunBreakdownBar innings={activeInn} />

      {/* Batting Table */}
      <div className="stadium-card overflow-hidden rounded-xl">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Batting · {activeInn.battingTeam}
          </h3>
          <span className="text-xs font-bold text-emerald-300 tabular-nums">
            {activeInn.runs}/{activeInn.wickets} ({activeInn.overs} ov)
          </span>
        </div>

        {activeInn.batters.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No batting entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/70 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2">Batter</th>
                  <th className="px-2 py-2 text-right">R</th>
                  <th className="px-2 py-2 text-right">B</th>
                  <th className="px-2 py-2 text-right">4s</th>
                  <th className="px-2 py-2 text-right">6s</th>
                  <th className="px-4 py-2 text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {activeInn.batters.map((b) => (
                  <tr key={b.name} className="hover:bg-slate-800/35 transition-colors">
                    <td className="px-4 py-2.5">
                      <p className={`font-medium ${b.out ? 'text-slate-300' : 'text-white'}`}>
                        {b.name} {!b.out && <span className="text-emerald-400">*</span>}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {b.out ? b.dismissal : 'not out'}
                      </p>
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold text-white tabular-nums">
                      {b.runs}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-400 tabular-nums">{b.balls}</td>
                    <td className="px-2 py-2.5 text-right text-sky-300/90 tabular-nums">
                      {b.fours}
                    </td>
                    <td className="px-2 py-2.5 text-right text-amber-300/90 tabular-nums">
                      {b.sixes}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">
                      {b.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 bg-slate-900/50 px-4 py-2 text-[11px] text-slate-400 tabular-nums">
          <span>
            Extras: <strong className="text-slate-200">{activeInn.extras.total}</strong> (w{' '}
            {activeInn.extras.wides}, nb {activeInn.extras.noballs}, b {activeInn.extras.byes}, lb{' '}
            {activeInn.extras.legbyes})
          </span>
          <span>RR {activeInn.runRate.toFixed(2)}</span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="stadium-card overflow-hidden rounded-xl">
        <div className="border-b border-slate-800/80 px-4 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Bowling · {activeInn.bowlingTeam}
          </h3>
        </div>
        {activeInn.bowlers.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No bowling entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/70 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2">Bowler</th>
                  <th className="px-2 py-2 text-right">O</th>
                  <th className="px-2 py-2 text-right">R</th>
                  <th className="px-2 py-2 text-right">W</th>
                  <th className="px-4 py-2 text-right">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {activeInn.bowlers.map((bw) => (
                  <tr key={bw.name} className="hover:bg-slate-800/35 transition-colors">
                    <td className="px-4 py-2.5 font-medium text-slate-200">{bw.name}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {bw.overs}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {bw.runs}
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold text-amber-300 tabular-nums">
                      {bw.wickets}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Fall of Wickets */}
      {activeInn.fallOfWickets.length > 0 && (
        <div className="stadium-card rounded-xl p-4">
          <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-200">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-2">
            {activeInn.fallOfWickets.map((f) => (
              <span
                key={f.wicket}
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-200 tabular-nums"
              >
                <strong>
                  {f.runs}/{f.wicket}
                </strong>{' '}
                {f.batter} ({f.overs})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Playing XI Squads */}
      {(teamAHasPlayers || teamBHasPlayers) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[match.teamA, match.teamB].map((team) => {
            const battedMap = new Map(
              [...scorecard.innings1.batters, ...(scorecard.innings2?.batters ?? [])].map((b) => [
                b.name,
                b,
              ]),
            );
            return (
              <div key={team.code} className="stadium-card rounded-xl p-4">
                <div className="mb-2.5 flex items-center gap-2">
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-[9px] font-black text-slate-950"
                    style={{ backgroundColor: team.color }}
                  >
                    {team.code.slice(0, 2)}
                  </span>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    {team.name} · Playing XI
                  </h3>
                </div>
                <ul className="space-y-1 text-xs">
                  {(team.players ?? []).map((p, idx) => {
                    const stat = battedMap.get(p.name);
                    return (
                      <li
                        key={p.id}
                        className="flex items-center justify-between rounded-lg bg-slate-900/45 px-2.5 py-1.5"
                      >
                        <span className="truncate text-slate-200">
                          <span className="mr-1.5 text-[10px] text-slate-500 tabular-nums">
                            {idx + 1}.
                          </span>
                          {p.name}
                          <span className="ml-1.5 text-[9px] uppercase text-slate-500">
                            {p.role === 'keeper' ? 'WK' : p.role === 'allrounder' ? 'AR' : p.role === 'bowler' ? 'BWL' : 'BAT'}
                          </span>
                        </span>
                        {stat ? (
                          <span
                            className={`text-[10px] font-semibold tabular-nums ${
                              stat.out ? 'text-slate-400' : 'text-emerald-300'
                            }`}
                          >
                            {stat.runs}({stat.balls}){!stat.out ? '*' : ''}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-600">—</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
