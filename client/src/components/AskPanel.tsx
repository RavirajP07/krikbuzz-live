import { Mic, MicOff, Send, Volume2, VolumeX } from 'lucide-react';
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
  'What is the run rate?',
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
      setError(err instanceof ApiError ? err.message : 'Unable to reach match stats.');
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
        setError('Could not capture voice input. Try again or type.');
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
    <div className="flex h-[480px] lg:h-[540px] flex-col">
      <div className="flex items-center justify-between pb-2.5 rule-b">
        <h3 className="text-sm font-semibold text-[#111315]">Ask the match</h3>
        <button
          type="button"
          onClick={() => {
            setSpeakReplies((v) => !v);
            if ('speechSynthesis' in window) window.speechSynthesis.cancel();
          }}
          className="inline-flex items-center gap-1 text-xs text-[#4B5158] hover:text-[#111315]"
          title="Toggle read-aloud"
        >
          {speakReplies ? (
            <Volume2 className="h-3.5 w-3.5 text-[#135D3B]" />
          ) : (
            <VolumeX className="h-3.5 w-3.5" />
          )}
          {speakReplies ? 'Read aloud on' : 'Read aloud'}
        </button>
      </div>

      {/* Suggestion prompts */}
      <div className="flex flex-wrap gap-1.5 py-3 rule-b">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => submitQuestion(s)}
            className="rounded-md border border-[#111315]/12 bg-white px-2.5 py-1 text-xs text-[#4B5158] hover:border-[#135D3B] hover:text-[#111315] transition-colors"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Answers */}
      <div className="flex-1 overflow-y-auto py-3 space-y-4" aria-live="polite">
        {loading && <p className="text-xs text-[#6C737C]">Checking match data…</p>}

        {error && (
          <p role="alert" className="rounded-lg bg-[#FBEAE8] px-3 py-2 text-xs text-[#B42318]">
            {error}
          </p>
        )}

        {items.length === 0 && !loading ? (
          <p className="py-8 text-sm leading-relaxed text-[#6C737C]">
            Answers come strictly from the recorded ball-by-ball stats. Questions outside the match
            data are declined.
          </p>
        ) : (
          items.map((item) => (
            <article key={item.id} className="pb-3.5 rule-b space-y-1">
              <p className="text-xs font-semibold text-[#111315]">{item.question}</p>
              <p className="text-sm leading-relaxed text-[#4B5158]">{item.answer}</p>
              <p className="text-[11px] text-[#6C737C] tabular-nums">
                At {item.sourceSnapshot.score} ({item.sourceSnapshot.overs} ov · #
                {item.sourceSnapshot.seq}) · {item.aiGenerated ? 'Gemini' : 'Recorded stats'}
              </p>
            </article>
          ))
        )}
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="pt-2.5 rule-t flex items-center gap-2">
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
          title={speechSupported ? 'Voice input' : 'Voice input not supported in this browser'}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition ${
            listening
              ? 'border-[#B42318] bg-[#B42318] text-white'
              : 'border-[#111315]/15 bg-white text-[#4B5158] hover:border-[#111315] hover:text-[#111315]'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={400}
          placeholder={listening ? 'Listening…' : 'Ask about score, batters, bowlers…'}
          aria-label="Ask the match question"
          className="flex-1 rounded-lg border border-[#111315]/15 bg-white px-3 py-2 text-sm text-[#111315] placeholder-[#6C737C] focus:border-[#135D3B] focus:outline-none"
        />

        <button
          type="submit"
          disabled={loading}
          aria-label="Submit question"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#111315] text-white transition hover:bg-[#272B30] disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
