import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import type { NoteTab } from '../lib/types';

export interface PaletteCommand {
  id: string;
  label: string;
  shortcut?: string;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tabs: NoteTab[];
  commands: PaletteCommand[];
  onSelectTab: (id: string) => void;
}

export function CommandPalette({
  open,
  onClose,
  tabs,
  commands,
  onSelectTab,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setSelectedIndex(0);
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      openerRef.current?.focus?.();
    };
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedTabs = tabs
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.content.toLowerCase().includes(q))
      .map((t) => ({
        id: `tab:${t.id}`,
        kind: 'note' as const,
        label: t.title || 'Untitled',
        hint: 'Note',
        shortcut: undefined,
        run: () => onSelectTab(t.id),
      }));

    const matchedCmds = commands
      .filter((c) => !q || c.label.toLowerCase().includes(q))
      .map((c) => ({
        id: `cmd:${c.id}`,
        kind: 'command' as const,
        label: c.label,
        hint: 'Command',
        shortcut: c.shortcut,
        run: c.action,
      }));

    return [...matchedCmds, ...matchedTabs];
  }, [query, tabs, commands, onSelectTab]);

  useEffect(() => {
    if (selectedIndex >= items.length) {
      setSelectedIndex(Math.max(0, items.length - 1));
    }
  }, [items.length, selectedIndex]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-[14vh] backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={(e) => {
          if (e.key !== 'Tab') return;
          const root = dialogRef.current;
          if (!root) return;
          const focusable = Array.from(
            root.querySelectorAll<HTMLElement>('input, button, [tabindex]:not([tabindex="-1"])')
          ).filter((el) => !el.hasAttribute('disabled'));
          if (focusable.length === 0) return;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          const active = document.activeElement;
          if (e.shiftKey) {
            if (active === first || !root.contains(active)) {
              e.preventDefault();
              last.focus();
            }
          } else if (active === last) {
            e.preventDefault();
            first.focus();
          }
        }}
        className="w-full max-w-lg overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-popover"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => (items.length ? (i + 1) % items.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
              } else if (e.key === 'Enter' && items[selectedIndex]) {
                e.preventDefault();
                items[selectedIndex].run();
                onClose();
              }
            }}
            placeholder="Jump to note or run command..."
            className="w-full bg-transparent text-[13.5px] text-[var(--fg)] placeholder:text-[var(--fg-muted)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--border)] bg-[var(--sidebar)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-[var(--fg-muted)]">No results found.</p>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className={`cursor-pointer flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-[13px] transition-colors duration-100 ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--fg)]'
                      : 'text-[var(--fg)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.kind === 'note' ? (
                      <FileText
                        className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{item.label}</span>
                  </span>

                  <span className="ml-3 shrink-0 font-mono text-[11px] text-[var(--fg-muted)]">
                    {item.shortcut ?? item.hint}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
