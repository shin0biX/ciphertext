import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { LandingPage } from './components/LandingPage';
import { PadWorkspace, type SessionSecrets } from './components/PadWorkspace';
import { SharedNoteView } from './components/SharedNoteView';
import { UnlockCard } from './components/UnlockCard';
import { fetchPad } from './lib/api';
import { decryptPadPayload, DecryptionError, derivePadSecrets, isValidSlug, normalizeClientSlug } from './lib/crypto';
import { clearDraft, loadDraft } from './lib/draft';
import type { EncryptedPadRecord, PadPayload, ThemeMode } from './lib/types';

function createDefaultPayload(): PadPayload {
  const id =
    globalThis.crypto.randomUUID?.() ?? `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    version: 1,
    activeTabId: id,
    tabs: [
      {
        id,
        title: 'Note 1',
        content: '',
        updatedAt: Date.now(),
      },
    ],
  };
}

function getShareIdFromLocation(): string | null {
  const match = window.location.pathname.match(/^\/s\/([a-f0-9]{32})\/?$/);
  return match ? match[1] : null;
}

function getSlugFromLocation(): string | null {
  const raw = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (!raw) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return '__INVALID__';
  }
  // A pad URL is one path segment. Do not merge segments like "/s/bad" into a slug.
  if (decoded.includes('/')) return '__INVALID__';
  const normalized = normalizeClientSlug(decoded);
  return isValidSlug(normalized) ? normalized : '__INVALID__';
}

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem('cipherpad:theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage errors (for example in private browsing).
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [shareId, setShareId] = useState<string | null>(() => getShareIdFromLocation());
  const [routeSlug, setRouteSlug] = useState<string | null>(() =>
    getShareIdFromLocation() ? null : getSlugFromLocation()
  );

  const [loadingPad, setLoadingPad] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [encryptedRecord, setEncryptedRecord] = useState<EncryptedPadRecord | null>(null);
  const [unlockedPayload, setUnlockedPayload] = useState<PadPayload | null>(null);
  const [sessionSecrets, setSessionSecrets] = useState<SessionSecrets | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const loadRequestRef = useRef(0);

  // Sync theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('cipherpad:theme', theme);
    } catch {
      // Ignore storage errors.
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  // Handle browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const nextShareId = getShareIdFromLocation();
      setShareId(nextShareId);
      setRouteSlug(nextShareId ? null : getSlugFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadPad = useCallback(async (slug: string) => {
    const requestId = ++loadRequestRef.current;
    setLoadingPad(true);
    setLoadError(null);
    setEncryptedRecord(null);
    setUnlockedPayload(null);
    setSessionSecrets(null);
    setDraftRestored(false);
    try {
      const res = await fetchPad(slug);
      if (loadRequestRef.current !== requestId) return;
      if (res.exists) {
        setEncryptedRecord(res);
      } else {
        setUnlockedPayload(createDefaultPayload());
      }
    } catch (err) {
      if (loadRequestRef.current !== requestId) return;
      setLoadError(err instanceof Error ? err.message : 'Unable to reach CipherPad server.');
    } finally {
      if (loadRequestRef.current === requestId) setLoadingPad(false);
    }
  }, []);

  useEffect(() => {
    if (shareId) return;
    if (!routeSlug || routeSlug === '__INVALID__') {
      loadRequestRef.current += 1;
      setLoadingPad(false);
      setEncryptedRecord(null);
      setUnlockedPayload(null);
      setSessionSecrets(null);
      setLoadError(null);
      return;
    }
    void loadPad(routeSlug);
  }, [routeSlug, loadPad, shareId]);

  const navigateTo = useCallback((slug: string | null) => {
    const nextPath = slug ? `/${encodeURIComponent(slug)}` : '/';
    if (window.location.pathname !== nextPath || window.location.hash) {
      window.history.pushState(null, '', nextPath);
    }
    setShareId(null);
    setRouteSlug(slug);
  }, []);

  const handleUnlock = async (password: string) => {
    if (!encryptedRecord || !routeSlug) return;
    const secrets = await derivePadSecrets(password, encryptedRecord.salt);
    const payload = await decryptPadPayload(
      encryptedRecord.ciphertext,
      encryptedRecord.iv,
      secrets.encKey,
      routeSlug
    );

    // Restore an encrypted unsaved draft from this device, if one exists.
    let restored: PadPayload | null = null;
    const draft = await loadDraft(routeSlug);
    if (draft && draft.salt === encryptedRecord.salt) {
      try {
        const draftPayload = await decryptPadPayload(
          draft.ciphertext,
          draft.iv,
          secrets.encKey,
          routeSlug
        );
        if (JSON.stringify(draftPayload) !== JSON.stringify(payload)) {
          restored = draftPayload;
        } else {
          void clearDraft(routeSlug);
        }
      } catch {
        void clearDraft(routeSlug);
      }
    }

    setSessionSecrets({ salt: encryptedRecord.salt, ...secrets });
    setDraftRestored(Boolean(restored));
    setUnlockedPayload(restored ?? payload);
  };

  const handleLock = useCallback(() => {
    setUnlockedPayload(null);
    setSessionSecrets(null);
    if (routeSlug) {
      void loadPad(routeSlug);
    }
  }, [loadPad, routeSlug]);

  const handleReloadFromServer = useCallback(async (): Promise<'reloaded' | 'locked' | 'not_found'> => {
    if (!routeSlug) return 'not_found';
    const requestId = loadRequestRef.current;
    const res = await fetchPad(routeSlug);
    if (loadRequestRef.current !== requestId) return 'locked';
    if (!res.exists) {
      if (encryptedRecord) {
        setEncryptedRecord(null);
        setSessionSecrets(null);
        setUnlockedPayload(createDefaultPayload());
        setDraftRestored(false);
        void clearDraft(routeSlug);
      }
      return 'not_found';
    }

    if (!sessionSecrets) {
      setUnlockedPayload(null);
      setEncryptedRecord(res);
      return 'locked';
    }

    try {
      const payload = await decryptPadPayload(
        res.ciphertext,
        res.iv,
        sessionSecrets.encKey,
        routeSlug
      );
      if (loadRequestRef.current !== requestId) return 'locked';
      setEncryptedRecord(res);
      setUnlockedPayload(payload);
      setDraftRestored(false);
      void clearDraft(routeSlug);
      return 'reloaded';
    } catch (err) {
      if (err instanceof DecryptionError) {
        // Passphrase may have been changed from another device; require re-unlock
        setSessionSecrets(null);
        setUnlockedPayload(null);
        setEncryptedRecord(res);
        return 'locked';
      }
      throw err;
    }
  }, [encryptedRecord, routeSlug, sessionSecrets]);

  if (shareId) {
    return (
      <SharedNoteView
        shareId={shareId}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBackHome={() => navigateTo(null)}
      />
    );
  }

  if (!routeSlug) {
    return (
      <LandingPage
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigatePad={(slug) => navigateTo(slug)}
      />
    );
  }

  if (routeSlug === '__INVALID__') {
    return (
      <div className="flex min-h-full flex-col items-center justify-center bg-[var(--bg)] px-4 text-center text-[var(--fg)]">
        <div className="max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 shadow-sm">
          <ShieldAlert className="mx-auto h-8 w-8 text-[var(--danger)]" aria-hidden="true" />
          <h1 className="mt-4 text-lg font-semibold">Invalid Pad URL</h1>
          <p className="mt-2 text-sm text-[var(--fg-muted)]">
            Use 1–64 characters: lowercase letters, numbers, hyphens, underscores, or dots.
          </p>
          <button
            type="button"
            onClick={() => navigateTo(null)}
            className="cursor-pointer mt-6 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
          >
            Go Home
          </button>
        </div>
      </div>
    );
  }

  if (loadingPad) {
    return (
      <div className="flex min-h-full items-center justify-center bg-[var(--bg)] text-[var(--fg-muted)]">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
          <span>Opening pad...</span>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-full items-center justify-center bg-[var(--bg)] px-4 text-[var(--fg)]">
        <div className="max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-8 w-8 text-[var(--danger)]" aria-hidden="true" />
          <h1 className="mt-4 text-lg font-semibold">Connection Error</h1>
          <p className="mt-2 text-sm text-[var(--fg-muted)]">{loadError}</p>
          <div className="mt-6 flex justify-center gap-2.5">
            <button
              type="button"
              onClick={() => navigateTo(null)}
              className="cursor-pointer rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium hover:bg-[var(--surface-muted)]"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => void loadPad(routeSlug)}
              className="cursor-pointer rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (encryptedRecord && !unlockedPayload) {
    return (
      <UnlockCard
        slug={routeSlug}
        updatedAt={encryptedRecord.updatedAt}
        theme={theme}
        onToggleTheme={toggleTheme}
        onUnlock={handleUnlock}
        onBackHome={() => navigateTo(null)}
      />
    );
  }

  if (unlockedPayload) {
    return (
      <PadWorkspace
        slug={routeSlug}
        isNew={!encryptedRecord}
        initialPayload={unlockedPayload}
        initialVersion={encryptedRecord?.version ?? null}
        initialUpdatedAt={encryptedRecord?.updatedAt ?? null}
        initialDirty={draftRestored}
        sessionSecrets={sessionSecrets}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBackHome={() => navigateTo(null)}
        onLock={handleLock}
        onReloadFromServer={handleReloadFromServer}
        onSavedNewPad={(secrets, version, updatedAt) => {
          setSessionSecrets(secrets);
          setEncryptedRecord({
            slug: routeSlug,
            exists: true,
            salt: secrets.salt,
            iv: '',
            ciphertext: '',
            version,
            createdAt: updatedAt,
            updatedAt,
          });
        }}
        onUpdatedPad={(version, updatedAt, newSecrets) => {
          if (newSecrets) {
            setSessionSecrets(newSecrets);
          }
          setEncryptedRecord((prev) =>
            prev ? { ...prev, version, updatedAt, salt: newSecrets?.salt ?? prev.salt } : prev
          );
        }}
        onDeletedPad={() => {
          void clearDraft(routeSlug);
          navigateTo(null);
        }}
      />
    );
  }

  return null;
}

export default App;
