import type { InningsSummary } from '../lib/types';

interface InningsSummaryBannerProps {
  summaries: InningsSummary[];
}

export function InningsSummaryBanner({ summaries }: InningsSummaryBannerProps) {
  if (summaries.length === 0) return null;

  return (
    <div className="space-y-3" aria-label="Innings summaries">
      {summaries.map((sum) => (
        <article
          key={sum.id}
          className="panel rounded-lg border-l-[3px] border-l-[#135D3B] p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#111315]">
              Innings {sum.innings} recap · {sum.battingTeam} {sum.scoreLine}
            </h3>
            <span className="text-xs text-[#6C737C]">
              {sum.aiGenerated ? 'Gemini summary' : 'Match summary'}
            </span>
          </div>

          <ul className="mt-2 space-y-1 text-sm text-[#4B5158] list-disc pl-4">
            {sum.highlights.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}
