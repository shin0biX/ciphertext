import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

interface FindInNoteBarProps {
  open: boolean;
  content: string;
  onClose: () => void;
  onSelectMatch: (start: number, end: number, query: string, index: number) => void;
  onQueryChange?: (query: string) => void;
}

export function FindInNoteBar({
  open,
  content,
  onClose,
  onSelectMatch,
  onQueryChange,
}: FindInNoteBarProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [open]);

  const matches = useMemo(() => {
    if (!query) return [];
    const needle = query.toLowerCase();
    const haystack = content.toLowerCase();
    const out: Array<{ start: number; end: number }> = [];
    let pos = 0;
    while (pos <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, pos);
      if (idx === -1) break;
      out.push({ start: idx, end: idx + needle.length });
      pos = idx + Math.max(1, needle.length);
    }
    return out;
  }, [content, query]);

  const jumpTo = (nextIndex: number) => {
    if (matches.length === 0) return;
    const wrapped = (nextIndex + matches.length) % matches.length;
    setActiveIdx(wrapped);
    const match = matches[wrapped];
    onSelectMatch(match.start, match.end, query, wrapped);
  };

  if (!open) return null;

  return (
    <div
      role="search"
      aria-label="Find in note"
      className="flex items-center gap-1.5 border-b border-[var(--border)] bg-[var(--toolbar)] px-3 py-1.5 sm:px-5 print:hidden"
    >
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIdx(0);
          onQueryChange?.(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            jumpTo(e.shiftKey ? activeIdx - 1 : activeIdx + 1);
          }
        }}
        placeholder="Find in note..."
        className="w-44 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12.5px] text-[var(--fg)] placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)] focus:outline-none sm:w-56"
      />

      <span className="min-w-[54px] text-center font-mono text-[11px] text-[var(--fg-muted)]">
        {query
          ? matches.length > 0
            ? `${(activeIdx % matches.length) + 1} / ${matches.length}`
            : '0 / 0'
          : ''}
      </span>

      <button
        type="button"
        onClick={() => jumpTo(activeIdx - 1)}
        disabled={matches.length === 0}
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] disabled:opacity-40"
      >
        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => jumpTo(activeIdx + 1)}
        disabled={matches.length === 0}
        aria-label="Next match"
        title="Next match (Enter)"
        className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] disabled:opacity-40"
      >
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onClose}
        aria-label="Close find bar"
        className="cursor-pointer ml-auto inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
