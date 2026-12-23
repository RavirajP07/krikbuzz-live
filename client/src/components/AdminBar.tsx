import { Pause, Play, RotateCcw, Shield, Zap } from 'lucide-react';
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
      className="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-2"
    >
      <span className="mr-1 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
        <Shield className="h-3.5 w-3.5" /> Admin
      </span>

      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball' })}
        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
      >
        <Zap className="h-3 w-3" /> Bowl
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball', outcome: { runsOffBat: 4 } })}
        className="rounded-lg bg-sky-500/20 px-2 py-1 text-[11px] font-semibold text-sky-300 border border-sky-500/30 hover:bg-sky-500/30 disabled:opacity-50"
      >
        4
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball', outcome: { runsOffBat: 6 } })}
        className="rounded-lg bg-amber-500/20 px-2 py-1 text-[11px] font-semibold text-amber-300 border border-amber-500/30 hover:bg-amber-500/30 disabled:opacity-50"
      >
        6
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball', outcome: { isWicket: true, wicketType: 'bowled' } })}
        className="rounded-lg bg-rose-500/20 px-2 py-1 text-[11px] font-semibold text-rose-300 border border-rose-500/30 hover:bg-rose-500/30 disabled:opacity-50"
      >
        W
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'ball', outcome: { extraType: 'wide', extraRuns: 1 } })}
        className="rounded-lg bg-purple-500/20 px-2 py-1 text-[11px] font-semibold text-purple-300 border border-purple-500/30 hover:bg-purple-500/30 disabled:opacity-50"
      >
        WD
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: paused ? 'resume' : 'pause' })}
        className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
      >
        {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
        {paused ? 'Resume' : 'Pause'}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => trigger({ action: 'reset' })}
        className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 disabled:opacity-50"
      >
        <RotateCcw className="h-3 w-3" /> Reset
      </button>
    </div>
  );
}
