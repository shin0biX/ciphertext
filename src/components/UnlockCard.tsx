import { useState, type FormEvent } from 'react';
import { ArrowLeft, Loader2, Lock, ShieldAlert } from 'lucide-react';
import type { ThemeMode } from '../lib/types';
import { PasswordInput } from './PasswordInput';
import { ThemeToggle } from './ThemeToggle';

interface UnlockCardProps {
  slug: string;
  updatedAt: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onUnlock: (password: string) => Promise<void>;
  onBackHome: () => void;
}

export function UnlockCard({
  slug,
  updatedAt,
  theme,
  onToggleTheme,
  onUnlock,
  onBackHome,
}: UnlockCardProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Enter the workspace password.');
      return;
    }
    setError(null);
    setUnlocking(true);
    try {
      await onUnlock(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="min-h-full flex flex-col bg-[var(--bg)] text-[var(--fg)]">
      <header className="h-12 border-b border-[var(--border)] bg-[var(--toolbar)] px-4 sm:px-6">
        <div className="mx-auto flex h-full max-w-5xl items-center justify-between">
          <button
            type="button"
            onClick={onBackHome}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>CipherPad</span>
          </button>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-[380px] rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--sidebar)] text-[var(--fg-muted)]">
              <Lock className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-mono text-[14px] font-medium text-[var(--fg)]">
                /{slug}
              </h1>
              <p className="text-[12px] text-[var(--fg-muted)]">
                Last saved{' '}
                <time dateTime={new Date(updatedAt).toISOString()}>
                  {new Date(updatedAt).toLocaleString()}
                </time>
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <PasswordInput
              id="unlock-password"
              label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter workspace password"
              autoComplete="current-password"
              autoFocus
            />

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--danger)]"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={unlocking}
              className="cursor-pointer inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-[var(--on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
            >
              {unlocking ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Deriving key &amp; decrypting...</span>
                </>
              ) : (
                <span>Unlock Workspace</span>
              )}
            </button>
          </form>

          <p className="mt-4 text-[11.5px] leading-relaxed text-[var(--fg-muted)]">
            Decryption runs locally in your browser using PBKDF2-SHA256 and AES-256-GCM. Your
            password never leaves this device.
          </p>
        </div>
      </main>
    </div>
  );
}
