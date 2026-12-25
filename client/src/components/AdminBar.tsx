import { useState } from 'react';
import { api } from '../lib/api';

interface AdminBarProps {
  matchId: string;
  token: string;
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
}

export function AdminBar({ matchId, token, paused, onPausedChange }: AdminBarProps) {
  const [busy, setBusy] = useState(false);

  const trigger = async (
    payload: { action?: 'ball' | 'pause' | 'resume' | 'reset'; outcome?: Record<string, unknown> },
  ) => {
    setBusy(true);
    try {
      const res = await api.simulate(matchId, payload, token);
      if (typeof res.simulatorPaused === 'boolean') {
        onPausedChange(res.simulatorPaused);
      }
    } catch {
      // Errors handled silently in compact admin toolbar
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      aria-label="Admin simulator controls"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-[#111315]/15 bg-[#ECEAE3] px-3 py-2 text-xs"
    >
      <span className="mr-1 font-semibold text-[#111315]">Admin</span>

      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball' })}
        className="rounded-md bg-[#135D3B] px-2.5 py-1 font-medium text-white hover:bg-[#0E462C] disabled:opacity-50"
      >
        Next ball
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball', outcome: { runsOffBat: 4 } })}
        className="rounded-md border border-[#111315]/15 bg-white px-2.5 py-1 font-medium text-[#1D4ED8] hover:bg-[#F5F4F0] disabled:opacity-50"
      >
        4
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball', outcome: { runsOffBat: 6 } })}
        className="rounded-md border border-[#111315]/15 bg-white px-2.5 py-1 font-medium text-[#A16207] hover:bg-[#F5F4F0] disabled:opacity-50"
      >
        6
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball', outcome: { isWicket: true, wicketType: 'bowled' } })}
        className="rounded-md border border-[#111315]/15 bg-white px-2.5 py-1 font-medium text-[#B42318] hover:bg-[#F5F4F0] disabled:opacity-50"
      >
        Wicket
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball', outcome: { extraType: 'wide', extraRuns: 1 } })}
        className="rounded-md border border-[#111315]/15 bg-white px-2.5 py-1 font-medium text-[#6B21A8] hover:bg-[#F5F4F0] disabled:opacity-50"
      >
        Wide
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: paused ? 'resume' : 'pause' })}
        className="rounded-md border border-[#111315]/15 bg-white px-2.5 py-1 font-medium text-[#111315] hover:bg-[#F5F4F0] disabled:opacity-50"
      >
        {paused ? 'Resume' : 'Pause'}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'reset' })}
        className="rounded-md border border-[#111315]/15 bg-white px-2.5 py-1 font-medium text-[#4B5158] hover:text-[#111315] disabled:opacity-50"
      >
        Reset
      </button>
    </div>
  );
}
