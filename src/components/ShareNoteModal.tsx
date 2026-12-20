import { useEffect, useState } from 'react';
import { Check, Copy, Link2, Lock, Loader2, Trash2 } from 'lucide-react';
import { createShare, deleteShare } from '../lib/api';
import { buildShareUrl, encryptSharedNote, generateShareDeleteToken } from '../lib/share';
import type { NoteTab } from '../lib/types';
import { Modal } from './Modal';

interface ShareNoteModalProps {
  open: boolean;
  onClose: () => void;
  tab: NoteTab;
}

export const MIN_SHARE_PASSWORD_LENGTH = 8;

export function ShareNoteModal({ open, onClose, tab }: ShareNoteModalProps) {
  const [mode, setMode] = useState<'direct' | 'password'>('direct');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [activeShare, setActiveShare] = useState<{ id: string; deleteToken: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode('direct');
    setPassword('');
    setCreating(false);
    setRevoking(false);
    setError(null);
    setLink(null);
    setCopied(false);
    setActiveShare(null);
  }, [open, tab.id]);

  const handleCreate = async () => {
    if (creating || revoking) return;
    if (mode === 'password' && (password.length < MIN_SHARE_PASSWORD_LENGTH || !password.trim())) {
      setError(`Use at least ${MIN_SHARE_PASSWORD_LENGTH} characters for the password.`);
      return;
    }
    setCreating(true);
    setError(null);
    setLink(null);
    setActiveShare(null);
    try {
      const deleteToken = generateShareDeleteToken();
      const { upload, directKey } = await encryptSharedNote(
        { title: tab.title, content: tab.content },
        mode === 'password' ? password : undefined
      );
      await createShare({ ...upload, deleteToken });
      setActiveShare({ id: upload.id, deleteToken });
      setLink(buildShareUrl(upload.id, directKey));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the share link.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async () => {
    if (!activeShare || revoking || creating) return;
    setRevoking(true);
    setError(null);
    try {
      await deleteShare(activeShare.id, activeShare.deleteToken);
      setActiveShare(null);
      setLink(null);
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke the share link.');
    } finally {
      setRevoking(false);
    }
  };

  const handleCopy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy automatically. Select the link and copy it.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Share note"
      description={`Create a read-only link for "${tab.title || 'Untitled'}".`}
    >
      <div className="space-y-3.5 text-[12.5px]">
        <div
          role="group"
          aria-label="Share protection"
          className="grid grid-cols-2 rounded-md border border-[var(--border)] bg-[var(--sidebar)] p-0.5 text-[12px]"
        >
          <button
            type="button"
            aria-pressed={mode === 'direct'}
            onClick={() => {
              setMode('direct');
              setError(null);
            }}
            className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded py-1.5 transition-colors ${
              mode === 'direct'
                ? 'bg-[var(--surface)] font-medium text-[var(--fg)] shadow-xs'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Direct link</span>
          </button>
          <button
            type="button"
            aria-pressed={mode === 'password'}
            onClick={() => {
              setMode('password');
              setError(null);
            }}
            className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded py-1.5 transition-colors ${
              mode === 'password'
                ? 'bg-[var(--surface)] font-medium text-[var(--fg)] shadow-xs'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Password</span>
          </button>
        </div>

        {mode === 'password' && (
          <div>
            <label htmlFor="share-password" className="block text-[11.5px] text-[var(--fg-muted)]">
              Password to open this note
            </label>
            <input
              id="share-password"
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              placeholder={`At least ${MIN_SHARE_PASSWORD_LENGTH} characters`}
              autoComplete="new-password"
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--fg)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <p className="mt-1.5 text-[11.5px] text-[var(--fg-muted)]">
              The note stays encrypted on the server. Readers must enter this password. Use a long
              password because anyone with the link can try guesses offline.
            </p>
          </div>
        )}

        {mode === 'direct' && (
          <p className="text-[11.5px] text-[var(--fg-muted)]">
            Anyone with the full link can read this note. The secret key stays in the part of the
            link after # and never goes to the server.
          </p>
        )}

        <p className="text-[11.5px] text-[var(--fg-muted)]">
          Share links expire after 30 days. Copy the link now; it cannot be shown again after you
          close this dialog.
        </p>

        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={creating || revoking}
          className="cursor-pointer inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
        >
          {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          <span>{link ? 'Create another link' : 'Create share link'}</span>
        </button>

        {link && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5">
            <p className="mb-1.5 text-[11.5px] font-medium text-[var(--ok)]">Share link ready</p>
            <div className="flex gap-1.5">
              <input
                readOnly
                aria-label="Share link"
                value={link}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 font-mono text-[11px] text-[var(--fg)]"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="cursor-pointer inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[var(--ok)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleRevoke()}
              disabled={revoking}
              className="cursor-pointer mt-2 inline-flex items-center gap-1 rounded-md border border-[var(--danger)]/30 px-2 py-1 text-[11.5px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-60"
            >
              {revoking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Revoke link</span>
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className="text-[12px] font-medium text-[var(--danger)]">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
