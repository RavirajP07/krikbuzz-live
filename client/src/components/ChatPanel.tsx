import { AlertTriangle, Send, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type { ChatMessage, PublicUser } from '../lib/types';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: PublicUser | null;
  token: string | null;
  onRequireAuth: () => void;
  onSent?: (msg: ChatMessage) => void;
}

const QUICK_REACTIONS = ['🔥 What a shot!', 'SIX! 🚀', 'WICKET!! 💥', '👏 Well bowled!', 'IND! 🇮🇳'];

export function ChatPanel({
  matchId,
  messages,
  user,
  token,
  onRequireAuth,
  onSent,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [alert, setAlert] = useState<{ kind: 'mod' | 'rate' | 'err'; text: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const sendMessageText = async (raw: string) => {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    const clean = raw.trim();
    if (!clean) return;

    setSending(true);
    setAlert(null);
    try {
      const { message } = await api.sendChat(matchId, clean, token);
      setText('');
      onSent?.(message);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setAlert({ kind: 'mod', text: `Blocked by AI moderation: ${err.message}` });
        } else if (err.status === 429) {
          setAlert({ kind: 'rate', text: err.message });
        } else {
          setAlert({ kind: 'err', text: err.message });
        }
      } else {
        setAlert({ kind: 'err', text: 'Failed to send message.' });
      }
    } finally {
      setSending(false);
    }
  };

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    sendMessageText(text);
  };

  return (
    <div className="stadium-card flex h-[470px] lg:h-[540px] flex-col rounded-xl overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
          Live Fan Chat
        </h3>
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" /> AI Moderated · 5/10s
        </span>
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
        {messages.length === 0 ? (
          <p className="py-12 text-center text-xs text-slate-500">
            No messages yet. Start the stadium banter!
          </p>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl px-3 py-2 text-xs ${
                m.userId === user?.id
                  ? 'ml-6 border border-emerald-500/25 bg-emerald-500/10'
                  : 'mr-6 border border-slate-800/80 bg-slate-900/60'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-200">{m.userName}</span>
                {m.role === 'admin' && (
                  <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-bold uppercase text-amber-300">
                    Admin
                  </span>
                )}
                <span className="ml-auto text-[10px] text-slate-600 tabular-nums">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="mt-1 break-words leading-relaxed text-slate-300">{m.text}</p>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Moderation / Rate-limit Alert */}
      {alert && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
            alert.kind === 'mod'
              ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
              : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{alert.text}</span>
        </div>
      )}

      {/* Quick Stadium Reactions */}
      <div className="flex flex-wrap gap-1.5 border-t border-slate-800/60 bg-slate-950/30 px-2.5 pt-2 pb-1">
        {QUICK_REACTIONS.map((r) => (
          <button
            key={r}
            type="button"
            disabled={sending}
            onClick={() => sendMessageText(r)}
            className="rounded-full border border-slate-700/70 bg-slate-900/70 px-2 py-0.5 text-[10.5px] text-slate-300 hover:border-emerald-400/50 hover:text-emerald-200 transition disabled:opacity-50"
          >
            {r}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="flex items-center gap-2 bg-slate-950/40 p-2.5"
      >
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          placeholder={user ? 'Cheer your team...' : 'Sign in to join fan chat'}
          aria-label="Fan chat message"
          className="flex-1 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
