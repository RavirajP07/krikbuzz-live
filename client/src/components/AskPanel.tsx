import { Mic, MicOff, Send, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';

interface AskPanelProps {
  matchId: string;
  token: string | null;
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
  aiGenerated: boolean;
  sourceSnapshot: { score: string; overs: string; seq: number };
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who is the best bowler?',
  'How many extras?',
  'What is the current run rate?',
  'What happened last ball?',
  'What is the stadium weather?',
];

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function AskPanel({ matchId, token }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<QaItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  const speechSupported = typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null;

  const submitQuestion = async (q: string) => {
    const clean = q.trim();
    if (!clean || loading) return;

    setLoading(true);
    setError(null);
    setQuestion('');

    try {
      const res = await api.askMatch(matchId, clean, token);
      const entry: QaItem = {
        id: `${Date.now()}`,
        question: clean,
        answer: res.answer,
        aiGenerated: res.aiGenerated,
        sourceSnapshot: res.sourceSnapshot,
      };
      setItems((prev) => [entry, ...prev].slice(0, 12));

      if (speakReplies && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(res.answer);
        utter.lang = 'en-IN';
        utter.rate = 1.04;
        window.speechSynthesis.speak(utter);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach match analyst.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitQuestion(question);
  };

  const toggleVoice = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setQuestion(transcript);
          submitQuestion(transcript);
        }
      };
      rec.onerror = () => {
        setListening(false);
        setError('Could not capture voice input. Please try again or type.');
      };
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setListening(true);
      setError(null);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="flex h-[460px] lg:h-[520px] flex-col rounded-xl border border-slate-800/80 bg-[#0D1522] overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-emerald-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Ask the Match
          </h3>
        </div>
        <button
          type="button"
          onClick={() => {
            setSpeakReplies((v) => !v);
            if ('speechSynthesis' in window) window.speechSynthesis.cancel();
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-300 hover:border-slate-700"
          title="Toggle voice read-aloud"
        >
          {speakReplies ? (
            <Volume2 className="h-3 w-3 text-emerald-400" />
          ) : (
            <VolumeX className="h-3 w-3 text-slate-500" />
          )}
          {speakReplies ? 'Voice On' : 'Mute'}
        </button>
      </div>

      {/* Suggestion Chips */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-slate-800/60 px-3 py-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => submitQuestion(s)}
            className="shrink-0 rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300 hover:border-emerald-400/60 hover:text-emerald-300 transition-colors"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Answers List */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5" aria-live="polite">
        {loading && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
            Checking live match database...
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        )}

        {items.length === 0 && !loading ? (
          <div className="py-8 text-center">
            <Sparkles className="mx-auto h-7 w-7 text-emerald-400/60" />
            <p className="mt-2.5 text-xs font-medium text-slate-200">
              Grounded strictly in stored ball-by-ball stats
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Ask by typing or tap the mic for Voice Ask. Out-of-scope questions are refused honestly.
            </p>
          </div>
        ) : (
          items.map((item) => (
            <article
              key={item.id}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2"
            >
              <p className="text-xs font-semibold text-sky-300">“{item.question}”</p>
              <p className="text-xs leading-relaxed text-slate-200">{item.answer}</p>
              <div className="flex items-center justify-between text-[10px] text-slate-500 tabular-nums">
                <span>
                  Snapshot: {item.sourceSnapshot.score} ({item.sourceSnapshot.overs} ov · #
                  {item.sourceSnapshot.seq})
                </span>
                <span className="text-emerald-400/90 font-medium">
                  {item.aiGenerated ? 'Gemini · Verified' : 'Exact Stats'}
                </span>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Input + Voice Mic */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-slate-800/80 bg-slate-950/40 p-2.5"
      >
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
          title={speechSupported ? 'Voice Ask (Web Speech API)' : 'Voice input unsupported in this browser'}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            listening
              ? 'border-rose-400 bg-rose-500 text-white animate-pulse'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-emerald-400 hover:text-emerald-300'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={400}
          placeholder={listening ? 'Listening...' : 'Ask about score, batters, bowlers...'}
          aria-label="Ask the match question"
          className="flex-1 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
        />

        <button
          type="submit"
          disabled={loading}
          aria-label="Submit question"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
