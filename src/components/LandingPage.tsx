import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Dices, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { checkPadExists } from '../lib/api';
import { generateRandomSlug, isValidSlug, normalizeClientSlug } from '../lib/crypto';
import {
  clearRecentWorkspaces,
  getRecentWorkspaces,
  isRecentWorkspacesEnabled,
  setRecentWorkspacesEnabled,
} from '../lib/recent';
import type { ThemeMode } from '../lib/types';
import { ThemeToggle } from './ThemeToggle';

interface LandingPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigatePad: (slug: string) => void;
}

export function LandingPage({ theme, onToggleTheme, onNavigatePad }: LandingPageProps) {
  const [rawSlug, setRawSlug] = useState('');
  const [status, setStatus] = useState<'idle' | 'checking' | 'available' | 'exists' | 'invalid'>(
    'idle'
  );
  const [rememberRecent, setRememberRecent] = useState<boolean>(() => isRecentWorkspacesEnabled());
  const [recentSlugs, setRecentSlugs] = useState<string[]>(() => getRecentWorkspaces());

  const normalized = normalizeClientSlug(rawSlug);

  useEffect(() => {
    if (!rawSlug.trim()) {
      setStatus('idle');
      return;
    }
    if (!isValidSlug(normalized)) {
      setStatus('invalid');
      return;
    }

    setStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        const res = await checkPadExists(normalized);
        setStatus(res.exists ? 'exists' : 'available');
      } catch {
        setStatus('idle');
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [rawSlug, normalized]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isValidSlug(normalized)) {
      onNavigatePad(normalized);
    }
  };

  const handleToggleRemember = (checked: boolean) => {
    setRecentWorkspacesEnabled(checked);
    setRememberRecent(checked);
    setRecentSlugs(checked ? getRecentWorkspaces() : []);
  };

  const handleClearRecent = () => {
    clearRecentWorkspaces();
    setRecentSlugs([]);
  };

  return (
    <div className="min-h-full flex flex-col bg-[var(--bg)] text-[var(--fg)]">
      {/* Compact Native Window Header */}
      <header className="h-12 border-b border-[var(--border)] bg-[var(--toolbar)] px-4 sm:px-6">
        <div className="mx-auto flex h-full max-w-5xl items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--on-accent)]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <span className="text-[14px] font-semibold tracking-tight">CipherPad</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-[12px] text-[var(--fg-muted)] sm:inline">
              Client-side encrypted notes
            </span>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      {/* Central Workspace Opener */}
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-[460px]">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs sm:p-6">
            <div className="flex items-center justify-between">
              <h1 className="text-[16px] font-semibold tracking-tight text-[var(--fg)]">
                Open a private workspace
              </h1>
              <span className="rounded-md bg-[var(--sidebar)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-muted)]">
                AES-256-GCM
              </span>
            </div>

            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">
              Enter any custom URL path to open an existing workspace or start a new one.
            </p>

            <form onSubmit={handleSubmit} className="mt-4">
              <label htmlFor="pad-slug-input" className="block text-[12px] font-medium text-[var(--fg-muted)]">
                Workspace path
              </label>

              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-stretch">
                <div className="flex min-w-0 flex-1 items-center rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 transition-colors duration-150 focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/25">
                  <span className="max-w-[48%] shrink-0 truncate select-none font-mono text-[12px] text-[var(--fg-muted)] sm:max-w-none">
                    {window.location.host}/
                  </span>
                  <input
                    id="pad-slug-input"
                    type="text"
                    value={rawSlug}
                    onChange={(e) => setRawSlug(e.target.value)}
                    placeholder="project-notes"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus
                    className="min-w-0 w-full bg-transparent py-2 pl-0.5 font-mono text-base text-[var(--fg)] placeholder:text-[var(--fg-muted)]/55 focus:outline-none sm:text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => setRawSlug(generateRandomSlug())}
                    title="Generate random path"
                    aria-label="Generate random path"
                    className="cursor-pointer ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <Dices className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={!isValidSlug(normalized)}
                  className="cursor-pointer inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[var(--accent)] px-3.5 text-[13px] font-medium text-[var(--on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--sidebar)] disabled:text-[var(--fg-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 sm:h-auto"
                >
                  <span>{status === 'exists' ? 'Unlock' : 'Open'}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-2 min-h-[18px] text-[12px]">
                {status === 'checking' && (
                  <span className="text-[var(--fg-muted)]">Checking availability...</span>
                )}
                {status === 'available' && (
                  <span className="inline-flex items-center gap-1.5 text-[var(--ok)]">
                    <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>/{normalized} is available — ready to create</span>
                  </span>
                )}
                {status === 'exists' && (
                  <span className="inline-flex items-center gap-1.5 text-[var(--accent)]">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>/{normalized} exists — password required</span>
                  </span>
                )}
                {status === 'invalid' && (
                  <span className="text-[var(--danger)]">
                    Use 1–64 characters: a-z, 0-9, hyphens, underscores, or dots.
                  </span>
                )}
              </div>
            </form>

            {/* Compact Privacy Architecture Note */}
            <div className="mt-4 flex items-start gap-2.5 rounded-md border border-[var(--border)] bg-[var(--sidebar)] p-3 text-[12px] leading-relaxed text-[var(--fg-muted)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ok)]" aria-hidden="true" />
              <p>
                Keys are derived locally with PBKDF2-SHA256 and notes are encrypted with AES-256-GCM
                before leaving your browser. Lost passwords cannot be recovered.
              </p>
            </div>

            {/* Opt-in Recent Workspaces */}
            <div className="mt-4 border-t border-[var(--border)] pt-3.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--fg-muted)] hover:text-[var(--fg)]">
                  <input
                    type="checkbox"
                    checked={rememberRecent}
                    onChange={(e) => handleToggleRemember(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                  />
                  <span>Remember recent paths on this device</span>
                </label>

                {rememberRecent && recentSlugs.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearRecent}
                    className="cursor-pointer inline-flex items-center gap-1 text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {rememberRecent && recentSlugs.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {recentSlugs.map((slug) => (
                    <button
                      key={slug}
                      type="button"
                      onClick={() => onNavigatePad(slug)}
                      className="cursor-pointer rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-mono text-[12px] text-[var(--fg)] transition-colors duration-150 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      /{slug}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
