import { useState } from 'react';
import type { InningsScorecard, MatchScorecard } from '../lib/types';

interface ScorecardViewProps {
  scorecard: MatchScorecard;
}

function OverManhattanChart({ innings }: { innings: InningsScorecard }) {
  if (innings.overSummaries.length === 0) return null;
  const maxRuns = Math.max(12, ...innings.overSummaries.map((o) => o.runs));
  const width = 420;
  const height = 136;
  const barSlot = width / Math.max(6, innings.overSummaries.length);

  return (
    <div className="rounded-xl border border-slate-800/80 bg-[#0B121E] p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Runs Per Over
        </h4>
        <span className="text-[10px] text-slate-500">Red dot = wicket</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-32 w-full"
        role="img"
        aria-label={`Runs per over chart for innings ${innings.innings}`}
      >
        {/* Guide lines */}
        {[0.25, 0.5, 0.75, 1].map((frac) => {
          const y = height - 24 - frac * (height - 44);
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
          const barW = Math.min(34, barSlot * 0.56);
          const x = i * barSlot + (barSlot - barW) / 2;
          const barH = Math.max(4, (ov.runs / maxRuns) * (height - 44));
          const y = height - 24 - barH;
          const fill = ov.runs >= 11 ? '#F59E0B' : ov.runs >= 6 ? '#38BDF8' : '#10B981';

          return (
            <g key={ov.over}>
              <rect x={x} y={y} width={barW} height={barH} rx={5} fill={fill} fillOpacity={0.85} />
              <text
                x={x + barW / 2}
                y={y - 5}
                textAnchor="middle"
                fill="#E2E8F0"
                fontSize="10"
                fontWeight="600"
              >
                {ov.runs}
              </text>
              {Array.from({ length: ov.wickets }).map((_, wi) => (
                <circle
                  key={wi}
                  cx={x + barW / 2 + (wi - (ov.wickets - 1) / 2) * 8}
                  cy={Math.max(8, y - 16)}
                  r={3.5}
                  fill="#EF4444"
                />
              ))}
              <text
                x={x + barW / 2}
                y={height - 7}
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

export function ScorecardView({ scorecard }: ScorecardViewProps) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(scorecard.currentInnings);
  const activeInn: InningsScorecard =
    selectedInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;

  return (
    <div className="space-y-4">
      {/* Innings Switcher */}
      {scorecard.innings2 && (
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900/70 p-1">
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

      {/* Over Manhattan Chart */}
      <OverManhattanChart innings={activeInn} />

      {/* Batting Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800/80 bg-[#0D1522]">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Batting · {activeInn.battingTeam}
          </h3>
          <span className="text-xs font-semibold text-emerald-300 tabular-nums">
            {activeInn.runs}/{activeInn.wickets} ({activeInn.overs} ov)
          </span>
        </div>

        {activeInn.batters.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No batting entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/60 text-[10px] uppercase tracking-wider text-slate-400">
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
                  <tr key={b.name} className="hover:bg-slate-800/30">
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
                    <td className="px-2 py-2.5 text-right text-slate-400 tabular-nums">{b.fours}</td>
                    <td className="px-2 py-2.5 text-right text-slate-400 tabular-nums">{b.sixes}</td>
                    <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">
                      {b.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Extras Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 bg-slate-900/40 px-4 py-2 text-[11px] text-slate-400 tabular-nums">
          <span>
            Extras: <strong className="text-slate-200">{activeInn.extras.total}</strong> (w{' '}
            {activeInn.extras.wides}, nb {activeInn.extras.noballs}, b {activeInn.extras.byes}, lb{' '}
            {activeInn.extras.legbyes})
          </span>
          <span>RR {activeInn.runRate.toFixed(2)}</span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800/80 bg-[#0D1522]">
        <div className="border-b border-slate-800/80 px-4 py-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Bowling · {activeInn.bowlingTeam}
          </h3>
        </div>
        {activeInn.bowlers.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No bowling entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/60 text-[10px] uppercase tracking-wider text-slate-400">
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
                  <tr key={bw.name} className="hover:bg-slate-800/30">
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
        <div className="rounded-xl border border-slate-800/80 bg-[#0D1522] p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-2">
            {activeInn.fallOfWickets.map((f) => (
              <span
                key={f.wicket}
                className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-200 tabular-nums"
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
    </div>
  );
}
