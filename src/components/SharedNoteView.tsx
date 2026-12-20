import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, Link2, Loader2, Lock, ShieldAlert } from 'lucide-react';
import { ApiError, fetchShare } from '../lib/api';
import { decryptSharedNote, ShareDecryptionError } from '../lib/share';
import type { EncryptedShareRecord, SharedNotePayload, ThemeMode } from '../lib/types';
import { ThemeToggle } from './ThemeToggle';

interface SharedNoteViewProps {
  shareId: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBackHome: () => void;
}

type Phase = 'loading' | 'password' | 'ready' | 'error';

export function SharedNoteView({
  shareId,
  theme,
  onToggleTheme,
  onBackHome,
}: SharedNoteViewProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [record, setRecord] = useState<EncryptedShareRecord | null>(null);
  const [payload, setPayload] = useState<SharedNotePayload | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    setError(null);
    setRecord(null);
    setPayload(null);
    setHtml(null);

    void (async () => {
      try {
        const share = await fetchShare(shareId);
        if (cancelled) return;
        setRecord(share);
        if (share.salt) {
          setPhase('password');
          return;
        }
        const directKey = window.location.hash.replace(/^#/, '');
        try {
          const note = await decryptSharedNote(share, { directKey: directKey || undefined });
          if (cancelled) return;
          setPayload(note);
          setPhase('ready');
        } catch (err) {
          if (cancelled) return;
          setError(
            err instanceof ShareDecryptionError
              ? err.message
              : 'Could not decrypt this shared note.'
          );
          setPhase('error');
        }
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof ApiError && err.code === 'SHARE_NOT_FOUND'
            ? 'This shared note was not found. The link may be wrong, removed, or expired.'
            : err instanceof Error
              ? err.message
              : 'Unable to reach CipherPad server.'
        );
        setPhase('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shareId]);

  useEffect(() => {
    if (!payload) return;
    let cancelled = false;
    void import('../lib/markdown')
      .then(async ({ prepareMarkdownPreview }) => {
        const preview = prepareMarkdownPreview(payload.content, { theme });
        const rendered = preview.renderDiagrams ? await preview.renderDiagrams() : preview.html;
        if (!cancelled) setHtml(rendered);
      })
      .catch(() => {
        if (!cancelled) setHtml('');
      });
    return () => {
      cancelled = true;
    };
  }, [payload, theme]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!record || !password.trim() || unlocking) return;
    setUnlocking(true);
    setError(null);
    try {
      const note = await decryptSharedNote(record, { password });
      setPayload(note);
      setPhase('ready');
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col bg-[var(--bg)] text-[var(--fg)]">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--toolbar)] px-3 pt-safe sm:px-5">
        <button
          type="button"
          onClick={onBackHome}
          className="cursor-pointer inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[13px] font-semibold tracking-tight text-[var(--fg)] hover:bg-[var(--surface-hover)]"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
          <span>CipherPad</span>
        </button>
        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)] sm:inline-flex">
            <Lock className="h-3 w-3" aria-hidden="true" />
            Shared read-only note
          </span>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
      </header>

      {phase === 'loading' && (
        <div className="flex flex-1 items-center justify-center px-4 py-16">
          <div className="flex items-center gap-2 text-[13px] text-[var(--fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
            <span>Opening shared note…</span>
          </div>
        </div>
      )}

      {phase === 'error' && (
        <div className="flex flex-1 items-center justify-center px-4 py-16">
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-sm">
            <ShieldAlert className="mx-auto h-7 w-7 text-[var(--danger)]" aria-hidden="true" />
            <h1 className="mt-3 text-[15px] font-semibold">Cannot open this note</h1>
            <p role="alert" className="mt-2 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
              {error}
            </p>
            <button
              type="button"
              onClick={onBackHome}
              className="cursor-pointer mt-5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[12.5px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              Go to CipherPad
            </button>
          </div>
        </div>
      )}

      {phase === 'password' && (
        <div className="flex flex-1 items-center justify-center px-4 py-16">
          <form
            onSubmit={(e) => void handleUnlock(e)}
            className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm"
          >
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Lock className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <span>Password protected note</span>
            </div>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
              Enter the password you received to read this note.
            </p>
            <div className="relative mt-3">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                placeholder="Note password"
                aria-label="Note password"
                autoComplete="off"
                autoFocus
                className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 pr-9 text-[13px] text-[var(--fg)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="cursor-pointer absolute inset-y-0 right-1 my-auto flex h-7 w-7 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-2 text-[12px] font-medium text-[var(--danger)]">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={!password.trim() || unlocking}
              className="cursor-pointer mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-2 text-[12.5px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {unlocking && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>Open note</span>
            </button>
            <div className="mt-4 flex items-start gap-1.5 text-[11px] text-[var(--fg-muted)]">
              <Link2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Decryption happens in your browser. The password is never sent to the server.</span>
            </div>
          </form>
        </div>
      )}

      {phase === 'ready' && payload && (
        <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8 sm:px-8">
          <h1 className="mb-4 text-[24px] font-semibold tracking-tight text-[var(--fg)] sm:text-[28px]">
            {payload.title || 'Untitled'}
          </h1>
          {html === null ? (
            <div className="flex items-center gap-2 py-10 text-[13px] text-[var(--fg-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Rendering note…</span>
            </div>
          ) : payload.content.trim() ? (
            <div
              className="prose-cipher"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ) : (
            <p className="py-10 text-center text-[13px] text-[var(--fg-muted)]">This note is empty.</p>
          )}
          <footer className="mt-12 border-t border-[var(--border)] pt-4 text-[11.5px] text-[var(--fg-muted)]">
            Shared from CipherPad. Content is end-to-end encrypted and read-only.
          </footer>
        </main>
      )}
    </div>
  );
}
