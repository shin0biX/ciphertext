import { HIGHLIGHT_COLORS, type HighlightColor } from '../lib/highlightColors';
import {
  Bold,
  CheckSquare,
  Code,
  Heading2,
  Highlighter,
  Italic,
  Link2,
  MessageSquareQuote,
  Sparkles,
  Strikethrough,
  Wand2,
} from 'lucide-react';

interface SelectionToolbarProps {
  visible: boolean;
  onWrap: (before: string, after?: string, placeholder?: string) => void;
  onHighlight: (color: HighlightColor) => void;
  onLinePrefix: (prefix: string) => void;
  onInsertBlock: (template: string, cursorOffset?: number) => void;
  onFormatNote: () => void;
  onAskAi?: () => void;
}

export function SelectionToolbar({
  visible,
  onWrap,
  onHighlight,
  onLinePrefix,
  onInsertBlock,
  onFormatNote,
  onAskAi,
}: SelectionToolbarProps) {
  if (!visible) return null;

  return (
    <div
      role="toolbar"
      aria-label="Formatting options"
      onMouseDown={(e) => e.preventDefault()}
      className="flex max-w-[calc(100vw-1.5rem)] items-center gap-0.5 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-popover print:hidden"
    >
      <button
        type="button"
        onClick={() => onWrap('**', '**', 'bold')}
        title="Bold (Cmd/Ctrl+B)"
        aria-label="Bold"
        className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <Bold className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onWrap('*', '*', 'italic')}
        title="Italic (Cmd/Ctrl+I)"
        aria-label="Italic"
        className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <Italic className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span
        title="Highlight text"
        className="inline-flex h-7 shrink-0 items-center pl-1 pr-0.5 text-[var(--fg-muted)]"
      >
        <Highlighter className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
      <div role="group" aria-label="Highlight color" className="flex shrink-0 items-center gap-0.5">
        {HIGHLIGHT_COLORS.map((color) => (
          <button
            key={color.id}
            type="button"
            onClick={() => onHighlight(color.id)}
            title={
              color.id === 'yellow'
                ? 'Highlight yellow (Cmd/Ctrl+Shift+H)'
                : `Highlight ${color.label}`
            }
            aria-label={`Highlight ${color.label}`}
            className="cursor-pointer inline-flex h-7 w-6 shrink-0 items-center justify-center rounded-md transition-colors duration-150 hover:bg-[var(--surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            <span
              className="h-3.5 w-3.5 rounded-full border border-black/15 shadow-xs"
              style={{ backgroundColor: color.swatch }}
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onWrap('~~', '~~', 'strikethrough')}
        title="Strikethrough"
        aria-label="Strikethrough"
        className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <Strikethrough className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onWrap('`', '`', 'code')}
        title="Inline code"
        aria-label="Inline code"
        className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <Code className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border)]" aria-hidden="true" />

      <button
        type="button"
        onClick={() => onLinePrefix('## ')}
        title="Heading 2"
        aria-label="Heading 2"
        className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <Heading2 className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onLinePrefix('- [ ] ')}
        title="Task checklist"
        aria-label="Task checklist"
        className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onInsertBlock('> [!note] Note\n> ', 17)}
        title="Insert Obsidian Callout"
        aria-label="Insert Obsidian callout"
        className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <MessageSquareQuote className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onWrap('[[', ']]', 'Note Name')}
        title="Insert WikiLink [[Note Name]]"
        aria-label="Insert WikiLink"
        className="cursor-pointer inline-flex h-7 shrink-0 items-center rounded-md px-1.5 font-mono text-[11px] text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        [[ ]]
      </button>
      <button
        type="button"
        onClick={() => onWrap('[', '](https://)', 'link text')}
        title="Insert link (Cmd/Ctrl+K)"
        aria-label="Insert link"
        className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onInsertBlock('$$\n\n$$', 3)}
        title="Insert KaTeX math block"
        aria-label="Insert math block"
        className="cursor-pointer inline-flex h-7 shrink-0 items-center rounded-md px-1.5 font-mono text-[11px] text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
      >
        $$
      </button>

      <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border)]" aria-hidden="true" />

      <button
        type="button"
        onClick={onFormatNote}
        title="Format Obsidian / Markdown note"
        aria-label="Format note"
        className="cursor-pointer inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[var(--accent)] transition-colors duration-150 hover:bg-[var(--accent-soft)]"
      >
        <Sparkles className="h-3 w-3" aria-hidden="true" />
        <span>Format</span>
      </button>

      {onAskAi && (
        <button
          type="button"
          onClick={onAskAi}
          title="Ask AI about selection"
          aria-label="Ask AI"
          className="cursor-pointer inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[var(--fg)] transition-colors duration-150 hover:bg-[var(--surface-hover)]"
        >
          <Wand2 className="h-3 w-3 text-[var(--accent)]" aria-hidden="true" />
          <span>Ask AI</span>
        </button>
      )}
    </div>
  );
}
