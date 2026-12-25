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
    <div className="panel rounded-lg p-4">
      <div className="mb-2 flex items-baseline justify-between">
        <h4 className="text-sm font-semibold text-[#111315]">Runs per over</h4>
        <span className="text-xs text-[#6C737C]">Red dot marks wicket</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-36 w-full"
        role="img"
        aria-label={`Runs per over chart for innings ${innings.innings}`}
      >
        {[0.25, 0.5, 0.75, 1].map((frac) => {
          const y = height - 26 - frac * (height - 50);
          return (
            <line
              key={frac}
              x1={0}
              x2={width}
              y1={y}
              y2={y}
              stroke="rgba(17,19,21,0.08)"
              strokeDasharray="3 4"
            />
          );
        })}

        {innings.overSummaries.map((ov, i) => {
          const barW = Math.min(36, barSlot * 0.56);
          const x = i * barSlot + (barSlot - barW) / 2;
          const barH = Math.max(5, (ov.runs / maxRuns) * (height - 50));
          const y = height - 26 - barH;
          const fill = ov.runs >= 11 ? '#A16207' : ov.runs >= 6 ? '#1D4ED8' : '#135D3B';

          return (
            <g key={ov.over}>
              <rect x={x} y={y} width={barW} height={barH} rx={3} fill={fill} fillOpacity={0.88} />
              <text
                x={x + barW / 2}
                y={y - 6}
                textAnchor="middle"
                fill="#111315"
                fontSize="10.5"
                fontWeight="600"
              >
                {ov.runs}
              </text>
              {Array.from({ length: ov.wickets }).map((_, wi) => (
                <circle
                  key={wi}
                  cx={x + barW / 2 + (wi - (ov.wickets - 1) / 2) * 9}
                  cy={Math.max(8, y - 18)}
                  r={3.5}
                  fill="#B42318"
                />
              ))}
              <text x={x + barW / 2} y={height - 8} textAnchor="middle" fill="#6C737C" fontSize="10">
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
  const maxRuns = Math.max(20, ...p1.map((p) => p.runs), ...p2.map((p) => p.runs));

  const width = 420;
  const height = 148;
  const padX = 28;
  const padTop = 14;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const xOf = (over: number) => padX + (over / maxOver) * innerW;
  const yOf = (runs: number) => padTop + innerH - (runs / maxRuns) * innerH;
  const pathOf = (pts: typeof p1) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.over)} ${yOf(p.runs)}`).join(' ');

  return (
    <div className="panel rounded-lg p-4">
      <div className="mb-2 flex items-baseline justify-between">
        <h4 className="text-sm font-semibold text-[#111315]">Run worm</h4>
        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 text-[#135D3B] font-medium">
            <span className="h-0.5 w-3 bg-[#135D3B]" /> {inn1.battingTeam}
          </span>
          {inn2 && (
            <span className="inline-flex items-center gap-1.5 text-[#A16207] font-medium">
              <span className="h-0.5 w-3 bg-[#A16207]" /> {inn2.battingTeam}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-36 w-full"
        role="img"
        aria-label="Cumulative run comparison chart"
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
                stroke="rgba(17,19,21,0.08)"
                strokeDasharray="3 4"
              />
              <text x={padX - 6} y={y + 3} textAnchor="end" fill="#6C737C" fontSize="9.5">
                {val}
              </text>
            </g>
          );
        })}

        {Array.from({ length: maxOver + 1 }).map((_, ov) => (
          <text key={ov} x={xOf(ov)} y={height - 8} textAnchor="middle" fill="#6C737C" fontSize="9.5">
            {ov}
          </text>
        ))}

        <path d={pathOf(p1)} fill="none" stroke="#135D3B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        {p1.slice(1).map((p) => (
          <circle
            key={`p1-${p.over}`}
            cx={xOf(p.over)}
            cy={yOf(p.runs)}
            r={p.wickets > 0 ? 3.8 : 2.5}
            fill={p.wickets > 0 ? '#B42318' : '#135D3B'}
            stroke="#FFFFFF"
            strokeWidth="1.2"
          />
        ))}

        {p2.length > 1 && (
          <>
            <path d={pathOf(p2)} fill="none" stroke="#A16207" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            {p2.slice(1).map((p) => (
              <circle
                key={`p2-${p.over}`}
                cx={xOf(p.over)}
                cy={yOf(p.runs)}
                r={p.wickets > 0 ? 3.8 : 2.5}
                fill={p.wickets > 0 ? '#B42318' : '#A16207'}
                stroke="#FFFFFF"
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
    { label: 'Running', runs: runningRuns, color: '#135D3B' },
    { label: 'Fours', runs: foursRuns, color: '#1D4ED8' },
    { label: 'Sixes', runs: sixesRuns, color: '#A16207' },
    { label: 'Extras', runs: extraRuns, color: '#6B21A8' },
  ];

  return (
    <div className="panel rounded-lg p-4">
      <div className="mb-2 flex items-baseline justify-between">
        <h4 className="text-sm font-semibold text-[#111315]">
          Scoring breakdown ({innings.battingTeam})
        </h4>
        <span className="text-xs text-[#6C737C] tabular-nums">{innings.runs} total runs</span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#ECEAE3]">
        {segments.map((seg) =>
          seg.runs > 0 ? (
            <div
              key={seg.label}
              title={`${seg.label}: ${seg.runs}`}
              style={{
                width: `${(seg.runs / innings.runs) * 100}%`,
                backgroundColor: seg.color,
              }}
              className="h-full transition-all duration-500"
            />
          ) : null,
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-xs tabular-nums">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1.5 text-[#4B5158]">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} />
            <span>{seg.label}</span>
            <strong className="text-[#111315]">{seg.runs}</strong>
          </span>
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
        <div className="flex items-center gap-5 rule-b text-sm">
          {[scorecard.innings1, scorecard.innings2].map((inn) => (
            <button
              key={inn.innings}
              type="button"
              onClick={() => setSelectedInnings(inn.innings)}
              className={`pb-2 font-medium transition-colors tabular-nums ${
                activeInn.innings === inn.innings
                  ? 'border-b-2 border-[#135D3B] text-[#111315]'
                  : 'text-[#6C737C] hover:text-[#111315]'
              }`}
            >
              {inn.battingTeam} {inn.runs}/{inn.wickets} ({inn.overs})
            </button>
          ))}
        </div>
      )}

      {/* Batting Table */}
      <div className="panel overflow-hidden rounded-lg">
        <div className="flex items-baseline justify-between px-4 py-3 rule-b">
          <h3 className="text-sm font-semibold text-[#111315]">
            {activeInn.battingTeam} batting
          </h3>
          <span className="text-sm font-semibold text-[#111315] tabular-nums">
            {activeInn.runs}/{activeInn.wickets}{' '}
            <span className="font-normal text-[#6C737C]">({activeInn.overs} ov)</span>
          </span>
        </div>

        {activeInn.batters.length === 0 ? (
          <p className="p-4 text-sm text-[#6C737C]">No batting entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F5F4F0] text-xs font-medium text-[#6C737C]">
                <tr>
                  <th className="px-4 py-2">Batter</th>
                  <th className="px-2 py-2 text-right">R</th>
                  <th className="px-2 py-2 text-right">B</th>
                  <th className="px-2 py-2 text-right">4s</th>
                  <th className="px-2 py-2 text-right">6s</th>
                  <th className="px-4 py-2 text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111315]/8">
                {activeInn.batters.map((b) => (
                  <tr key={b.name}>
                    <td className="px-4 py-2.5">
                      <p className={`font-medium ${b.out ? 'text-[#4B5158]' : 'text-[#111315]'}`}>
                        {b.name}
                        {!b.out ? '*' : ''}
                      </p>
                      <p className="text-xs text-[#6C737C]">
                        {b.out ? b.dismissal : 'not out'}
                      </p>
                    </td>
                    <td className="px-2 py-2.5 text-right font-semibold text-[#111315] tabular-nums">
                      {b.runs}
                    </td>
                    <td className="px-2 py-2.5 text-right text-[#4B5158] tabular-nums">{b.balls}</td>
                    <td className="px-2 py-2.5 text-right text-[#4B5158] tabular-nums">{b.fours}</td>
                    <td className="px-2 py-2.5 text-right text-[#4B5158] tabular-nums">{b.sixes}</td>
                    <td className="px-4 py-2.5 text-right text-[#4B5158] tabular-nums">
                      {b.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rule-t bg-[#F5F4F0]/70 px-4 py-2 text-xs text-[#4B5158] tabular-nums">
          <span>
            Extras: <strong className="text-[#111315]">{activeInn.extras.total}</strong> (w{' '}
            {activeInn.extras.wides}, nb {activeInn.extras.noballs}, b {activeInn.extras.byes}, lb{' '}
            {activeInn.extras.legbyes})
          </span>
          <span>Run rate {activeInn.runRate.toFixed(2)}</span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="panel overflow-hidden rounded-lg">
        <div className="px-4 py-3 rule-b">
          <h3 className="text-sm font-semibold text-[#111315]">
            {activeInn.bowlingTeam} bowling
          </h3>
        </div>
        {activeInn.bowlers.length === 0 ? (
          <p className="p-4 text-sm text-[#6C737C]">No bowling entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F5F4F0] text-xs font-medium text-[#6C737C]">
                <tr>
                  <th className="px-4 py-2">Bowler</th>
                  <th className="px-2 py-2 text-right">O</th>
                  <th className="px-2 py-2 text-right">R</th>
                  <th className="px-2 py-2 text-right">W</th>
                  <th className="px-4 py-2 text-right">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111315]/8">
                {activeInn.bowlers.map((bw) => (
                  <tr key={bw.name}>
                    <td className="px-4 py-2.5 font-medium text-[#111315]">{bw.name}</td>
                    <td className="px-2 py-2.5 text-right text-[#4B5158] tabular-nums">{bw.overs}</td>
                    <td className="px-2 py-2.5 text-right text-[#4B5158] tabular-nums">{bw.runs}</td>
                    <td className="px-2 py-2.5 text-right font-semibold text-[#111315] tabular-nums">
                      {bw.wickets}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#4B5158] tabular-nums">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Fall of wickets */}
      {activeInn.fallOfWickets.length > 0 && (
        <div className="panel rounded-lg p-4">
          <h3 className="mb-2 text-sm font-semibold text-[#111315]">Fall of wickets</h3>
          <p className="text-xs leading-relaxed text-[#4B5158] tabular-nums">
            {activeInn.fallOfWickets
              .map((f) => `${f.runs}-${f.wicket} (${f.batter}, ${f.overs})`)
              .join(' · ')}
          </p>
        </div>
      )}

      {/* Charts & Analytics */}
      <WinProbabilityChart match={match} scorecard={scorecard} balls={balls} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <OverManhattanChart innings={activeInn} />
        <CumulativeWormChart scorecard={scorecard} />
      </div>

      <MatchAnalyticsStrip
        innings={activeInn}
        balls={balls}
        oversPerInnings={match.oversPerInnings}
      />

      <RunBreakdownBar innings={activeInn} />

      {/* Playing XI */}
      {(teamAHasPlayers || teamBHasPlayers) && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[match.teamA, match.teamB].map((team) => {
            const battedMap = new Map(
              [...scorecard.innings1.batters, ...(scorecard.innings2?.batters ?? [])].map((b) => [
                b.name,
                b,
              ]),
            );
            return (
              <div key={team.code} className="panel rounded-lg p-4">
                <h3 className="mb-2.5 text-sm font-semibold text-[#111315]">
                  {team.name} XI
                </h3>
                <ul className="divide-y divide-[#111315]/8 text-sm">
                  {(team.players ?? []).map((p, idx) => {
                    const stat = battedMap.get(p.name);
                    return (
                      <li key={p.id} className="flex items-baseline justify-between py-1.5">
                        <span className="truncate text-[#111315]">
                          <span className="mr-2 text-xs text-[#6C737C] tabular-nums">
                            {idx + 1}.
                          </span>
                          {p.name}
                          <span className="ml-1.5 text-xs text-[#6C737C]">
                            {p.role === 'keeper'
                              ? 'wk'
                              : p.role === 'allrounder'
                                ? 'ar'
                                : p.role === 'bowler'
                                  ? 'bowl'
                                  : 'bat'}
                          </span>
                        </span>
                        {stat ? (
                          <span className="text-xs font-medium tabular-nums text-[#4B5158]">
                            {stat.runs} ({stat.balls}){!stat.out ? '*' : ''}
                          </span>
                        ) : (
                          <span className="text-xs text-[#9AA0A6]">—</span>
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
