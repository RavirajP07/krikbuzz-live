import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type { PublicUser } from '../lib/types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (token: string, user: PublicUser) => void;
}

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.signup({ name, email, password });
      onSuccess(res.token, res.user);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (e: string, p: string) => {
    setMode('login');
    setEmail(e);
    setPassword(p);
    setError(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/45 p-4 backdrop-blur-[2px]"
    >
      <div className="relative w-full max-w-sm rounded-xl border border-[#111315]/12 bg-white p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute top-3 right-3 rounded-md p-1.5 text-[#6C737C] hover:bg-[#F5F4F0] hover:text-[#111315]"
        >
          <X className="h-4 w-4" />
        </button>

        <h2
          id="auth-modal-title"
          className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#111315]"
        >
          {mode === 'login' ? 'Sign in' : 'Create account'}
        </h2>
        <p className="mt-1 text-xs text-[#6C737C]">
          Predict overs, appear on the leaderboard, and join fan chat.
        </p>

        <div className="mt-4 flex gap-5 rule-b text-sm">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`pb-2 font-medium ${
              mode === 'login'
                ? 'border-b-2 border-[#135D3B] text-[#111315]'
                : 'text-[#6C737C]'
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`pb-2 font-medium ${
              mode === 'signup'
                ? 'border-b-2 border-[#135D3B] text-[#111315]'
                : 'text-[#6C737C]'
            }`}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#4B5158]">Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Display name"
                className="w-full rounded-lg border border-[#111315]/15 bg-white px-3 py-2 text-sm text-[#111315] focus:border-[#135D3B] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#4B5158]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-[#111315]/15 bg-white px-3 py-2 text-sm text-[#111315] focus:border-[#135D3B] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#4B5158]">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-lg border border-[#111315]/15 bg-white px-3 py-2 text-sm text-[#111315] focus:border-[#135D3B] focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-[#FBEAE8] px-3 py-2 text-xs text-[#B42318]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#111315] py-2.5 text-sm font-medium text-white transition hover:bg-[#272B30] disabled:opacity-50"
          >
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div className="mt-4 pt-3 rule-t flex items-center justify-between text-xs text-[#6C737C]">
          <span>Demo accounts:</span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => fillDemo('fan@krikbuzz.live', 'FanPass123!')}
              className="font-medium text-[#135D3B] hover:underline"
            >
              Fan
            </button>
            <button
              type="button"
              onClick={() => fillDemo('admin@krikbuzz.live', 'AdminPass123!')}
              className="font-medium text-[#111315] hover:underline"
            >
              Admin
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
