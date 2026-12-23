import { Sparkles, Award } from 'lucide-react';
import type { InningsSummary } from '../lib/types';

interface InningsSummaryBannerProps {
  summaries: InningsSummary[];
}

export function InningsSummaryBanner({ summaries }: InningsSummaryBannerProps) {
  if (summaries.length === 0) return null;

  return (
    <div className="space-y-3" aria-label="AI innings summaries">
      {summaries.map((sum) => (
        <article
          key={sum.id}
          className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-950/30 via-[#0E1624] to-[#0B121D] p-4 shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Innings {sum.innings} Summary · {sum.battingTeam} {sum.scoreLine}
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
              <Sparkles className="h-2.5 w-2.5" />
              {sum.aiGenerated ? 'AI Recap' : 'Grounded Recap'}
            </span>
          </div>

          <p className="mt-2 text-sm font-semibold text-white">{sum.headline}</p>
          <ul className="mt-2.5 space-y-1.5">
            {sum.highlights.map((h, i) => (
              <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-slate-300">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}
