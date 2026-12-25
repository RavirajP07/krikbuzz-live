import { Send } from 'lucide-react';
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

const QUICK_REPLIES = ['Great shot', 'What a delivery', 'Six!', 'Wicket!', 'Well bowled'];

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
          setAlert({ kind: 'mod', text: `Blocked by moderation: ${err.message}` });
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
    <div className="flex h-[480px] lg:h-[540px] flex-col">
      <div className="flex items-baseline justify-between pb-2.5 rule-b">
        <h3 className="text-sm font-semibold text-[#111315]">Fan chat</h3>
        <span className="text-xs text-[#6C737C]">Moderated · 5 / 10s</span>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto py-2 divide-y divide-[#111315]/7" aria-live="polite">
        {messages.length === 0 ? (
          <p className="py-12 text-center text-sm text-[#6C737C]">
            No messages yet.
          </p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="py-2.5 text-sm">
              <div className="flex items-baseline gap-2">
                <span className="font-semibold text-[#111315]">{m.userName}</span>
                {m.role === 'admin' && (
                  <span className="text-[11px] font-medium text-[#135D3B]">Admin</span>
                )}
                <span className="ml-auto text-[11px] text-[#6C737C] tabular-nums">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="mt-0.5 break-words text-[#4B5158]">{m.text}</p>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {alert && (
        <div
          role="alert"
          className={`mb-2 rounded-lg px-3 py-2 text-xs ${
            alert.kind === 'mod'
              ? 'bg-[#FBEAE8] text-[#B42318]'
              : 'bg-[#F7F0DB] text-[#A16207]'
          }`}
        >
          {alert.text}
        </div>
      )}

      {/* Quick replies */}
      <div className="flex flex-wrap gap-x-3 gap-y-1 pt-2 rule-t text-xs">
        {QUICK_REPLIES.map((r) => (
          <button
            key={r}
            type="button"
            disabled={sending}
            onClick={() => sendMessageText(r)}
            className="text-[#4B5158] hover:text-[#135D3B] transition disabled:opacity-50"
          >
            {r}
          </button>
        ))}
      </div>

      <form onSubmit={handleSend} className="mt-2 flex items-center gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          placeholder={user ? 'Write a message…' : 'Sign in to chat'}
          aria-label="Fan chat message"
          className="flex-1 rounded-lg border border-[#111315]/15 bg-white px-3 py-2 text-sm text-[#111315] placeholder-[#6C737C] focus:border-[#135D3B] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#111315] text-white transition hover:bg-[#272B30] disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
