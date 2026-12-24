import { useState, type FormEvent } from 'react';
import { ArrowLeft, Loader2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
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
    <div className="uc-shell">
      <header className="lp-header">
        <div className="lp-header-inner">
          <button type="button" onClick={onBackHome} className="uc-back">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>CipherPad</span>
          </button>
          <div className="lp-header-right">
            <span className="lp-caption">Client-side encrypted notes</span>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      <main className="uc-shell-main">
        <div className="uc-shell-card">
          <div className="uc-shell-head">
            <div className="uc-workspace">
              <span className="uc-lockicon" aria-hidden="true">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="uc-slug" title={`/${slug}`}>/{slug}</h1>
                <p className="uc-saved">
                  Last saved{' '}
                  <time dateTime={new Date(updatedAt).toISOString()}>
                    {new Date(updatedAt).toLocaleString()}
                  </time>
                </p>
              </div>
            </div>
            <span className="uc-chip">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              AES-256-GCM
            </span>
          </div>

          <div className="uc-card">
            <h2 className="uc-title">Unlock this workspace</h2>
            <p className="uc-help">
              Enter the password for this workspace. It is used on this device to derive the key.
            </p>

            <form onSubmit={handleSubmit} className="uc-form space-y-4" noValidate>
              <div>
                <PasswordInput
                  id="unlock-password"
                  label="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter workspace password"
                  autoComplete="current-password"
                  autoFocus
                  aria-describedby={error ? 'unlock-error' : undefined}
                />
              </div>

              {error && (
                <div id="unlock-error" role="alert" className="uc-error">
                  <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button type="submit" disabled={unlocking} className="uc-submit uc-submit-block">
                {unlocking ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Deriving key &amp; decrypting…</span>
                  </>
                ) : (
                  <span>Unlock workspace</span>
                )}
              </button>
            </form>

            <div className="uc-trust">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <p>
                Decryption runs locally in your browser using PBKDF2-SHA256 and AES-256-GCM. Your
                password never leaves this device.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
