import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Dices, Lock, ShieldCheck, X } from 'lucide-react';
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

const PROOF_POINTS = [
  {
    index: '01',
    title: 'Key derivation',
    text: 'PBKDF2-HMAC-SHA256, 310,000 rounds, in the browser',
  },
  {
    index: '02',
    title: 'Encryption',
    text: 'AES-256-GCM with fresh 12-byte IV, AAD bound to the workspace path',
  },
  {
    index: '03',
    title: 'Write access',
    text: 'Separate verifier stored server-side only as a SHA-256 hash',
  },
  {
    index: '04',
    title: 'Drafts',
    text: 'Encrypted offline in IndexedDB, never uploaded as plaintext',
  },
] as const;

const TRUST_FACTS = [
  'PBKDF2-SHA256 × 310,000',
  'AES-256-GCM · WORKSPACE-BOUND AAD',
  'NO PLAINTEXT AT REST',
] as const;

function EncryptionBoundary() {
  return (
    <figure className="lp-schematic">
      <svg
        viewBox="0 0 460 190"
        role="img"
        aria-labelledby="cipherpad-boundary-title cipherpad-boundary-desc"
      >
        <title id="cipherpad-boundary-title">Encryption boundary schematic</title>
        <desc id="cipherpad-boundary-desc">
          In the browser, the key and plaintext stay on the device. Only ciphertext and the write
          verifier cross the HTTPS boundary. The server stores SQLite rows with ciphertext and a
          hashed verifier, never plaintext.
        </desc>

        {/* Browser box */}
        <rect x="6" y="24" width="146" height="146" rx="8" className="sch-line" />
        <text x="18" y="44" className="sch-label">Browser</text>
        <circle cx="26" cy="72" r="4.5" className="sch-accent" />
        <line x1="30" y1="72" x2="40" y2="72" className="sch-accent" />
        <line x1="36" y1="72" x2="36" y2="78" className="sch-accent" />
        <text x="48" y="76" className="sch-strong">key</text>
        <line x1="18" y1="98" x2="138" y2="98" className="sch-soft" />
        <line x1="18" y1="110" x2="112" y2="110" className="sch-soft" />
        <line x1="18" y1="122" x2="126" y2="122" className="sch-soft" />
        <text x="18" y="148" className="sch-strong">plaintext</text>
        <text x="18" y="162" className="sch-accent-text">stays in memory</text>

        {/* Boundary */}
        <line x1="232" y1="14" x2="232" y2="182" className="sch-boundary" />
        <text x="232" y="8" textAnchor="middle" className="sch-label sch-accent-text">
          Encryption boundary
        </text>

        {/* Crossing */}
        <line x1="156" y1="100" x2="306" y2="100" className="sch-line" />
        <path d="M298 95 L307 100 L298 105" className="sch-line" />
        <text x="232" y="86" textAnchor="middle" className="sch-strong sch-accent-text">HTTPS</text>
        <text x="232" y="118" textAnchor="middle">ciphertext</text>
        <text x="232" y="132" textAnchor="middle">+ verifier</text>

        {/* Server box */}
        <rect x="314" y="24" width="140" height="146" rx="8" className="sch-line" />
        <text x="326" y="44" className="sch-label">Server</text>
        <text x="326" y="76" className="sch-strong">SQLite</text>
        <line x1="326" y1="88" x2="442" y2="88" className="sch-soft" />
        <text x="326" y="106">ciphertext</text>
        <text x="326" y="122">only</text>
        <text x="326" y="148">verifier hash</text>
        <text x="326" y="162">SHA-256</text>
      </svg>
    </figure>
  );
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
    <div className="lp">
      <header className="lp-header">
        <div className="lp-header-inner">
          <div className="lp-brand">
            <span className="lp-mark" aria-hidden="true">
              <Lock aria-hidden="true" />
            </span>
            <span>CipherPad</span>
          </div>
          <div className="lp-header-right">
            <span className="lp-caption">Client-side encrypted notes</span>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      <main className="lp-main">
        <div className="lp-grid">
          {/* Left: editorial story */}
          <section className="lp-left" aria-labelledby="lp-title">
            <p className="lp-eyebrow">Zero-knowledge workspace</p>
            <h1 className="lp-h1" id="lp-title">
              Private notes, kept that way.
              <span className="lp-h1-accent">The server only ever sees ciphertext.</span>
            </h1>
            <p className="lp-value">
              A quiet, encrypted workspace in your browser. Open any custom path to start a new
              notebook, or return to one you already keep here.
            </p>

            <ol className="lp-proof">
              {PROOF_POINTS.map((point) => (
                <li key={point.index}>
                  <span className="lp-proof-idx" aria-hidden="true">{point.index}</span>
                  <span>
                    <span className="lp-proof-title">{point.title}</span>
                    <span className="lp-proof-text">{point.text}</span>
                  </span>
                </li>
              ))}
            </ol>

            <EncryptionBoundary />
          </section>

          {/* Right: workspace unlock */}
          <section className="lp-right" aria-labelledby="lp-open-title">
            <div className="uc-card">
              <div className="uc-head">
                <h2 className="uc-title" id="lp-open-title">Open a private workspace</h2>
                <span className="uc-chip">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  AES-256-GCM
                </span>
              </div>

              <p className="uc-help">
                Enter any custom URL path to open an existing workspace or start a new one.
              </p>

              <form onSubmit={handleSubmit} className="uc-form" noValidate>
                <label htmlFor="pad-slug-input" className="uc-label">
                  Workspace path
                </label>

                <div className="uc-field">
                  <div className="uc-inputwrap">
                    <span className="uc-prefix" aria-hidden="true">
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
                      aria-describedby="pad-slug-status"
                      className="uc-input"
                    />
                    <button
                      type="button"
                      onClick={() => setRawSlug(generateRandomSlug())}
                      title="Generate random path"
                      aria-label="Generate random path"
                      className="uc-dice"
                    >
                      <Dices className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={!isValidSlug(normalized)}
                    className="uc-submit"
                  >
                    <span>{status === 'exists' ? 'Unlock' : 'Open'}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div
                  id="pad-slug-status"
                  className="uc-status"
                  role="status"
                  aria-live="polite"
                >
                  {status === 'checking' && <span>Checking availability…</span>}
                  {status === 'available' && (
                    <span className="uc-status-ok">
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>/{normalized} is available — ready to create</span>
                    </span>
                  )}
                  {status === 'exists' && (
                    <span className="uc-status-exists">
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>/{normalized} exists — password required</span>
                    </span>
                  )}
                  {status === 'invalid' && (
                    <span className="uc-status-bad">
                      Use 1–64 characters: a-z, 0-9, hyphens, underscores, or dots.
                    </span>
                  )}
                </div>
              </form>

              <div className="uc-trust">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <p>
                  Keys are derived locally with PBKDF2-SHA256 and notes are encrypted with
                  AES-256-GCM before leaving your browser. Lost passwords cannot be recovered.
                </p>
              </div>

              <div className="uc-recent">
                <div className="uc-checkrow">
                  <label className="uc-check">
                    <input
                      type="checkbox"
                      checked={rememberRecent}
                      onChange={(e) => handleToggleRemember(e.target.checked)}
                    />
                    <span>Remember recent paths on this device</span>
                  </label>

                  {rememberRecent && recentSlugs.length > 0 && (
                    <button type="button" onClick={handleClearRecent} className="uc-clear">
                      <X className="h-3 w-3" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {rememberRecent && recentSlugs.length > 0 && (
                  <div className="uc-chips">
                    {recentSlugs.map((slug) => (
                      <button
                        key={slug}
                        type="button"
                        onClick={() => onNavigatePad(slug)}
                        className="uc-chip-btn"
                      >
                        /{slug}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="lp-trust">
        <ul aria-label="Encryption facts">
          {TRUST_FACTS.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      </footer>
    </div>
  );
}
