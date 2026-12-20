import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { NoteTab } from '../lib/types';

interface WorkspacePrintProps {
  tabs: NoteTab[];
  proseClassName: string;
  proseStyle: CSSProperties;
  onFinish: (error?: string) => void;
}

interface PrintableNote {
  id: string;
  title: string;
  html: string;
}

export function WorkspacePrint({ tabs, proseClassName, proseStyle, onFinish }: WorkspacePrintProps) {
  const [notes, setNotes] = useState<PrintableNote[] | null>(null);
  const documentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    async function prepareNotes() {
      const { prepareMarkdownPreview } = await import('../lib/markdown');
      const rendered = await Promise.all(tabs.map(async ({ id, title, content }) => {
        const preview = prepareMarkdownPreview(content, { print: true });
        const html = preview.renderDiagrams ? await preview.renderDiagrams() : preview.html;
        return { id, title, html };
      }));
      if (!cancelled) setNotes(rendered);
    }
    void prepareNotes().catch(() => {
      if (!cancelled) onFinish('Could not prepare the workspace PDF.');
    });
    return () => {
      cancelled = true;
    };
  }, [onFinish, tabs]);

  useEffect(() => {
    const printDocument = documentRef.current;
    if (!printDocument) return;
    let cancelled = false;
    const finish = () => onFinish();

    async function print(container: HTMLDivElement) {
      const diagrams = container.querySelectorAll<HTMLImageElement>('.mermaid-diagram > img');
      await Promise.allSettled(Array.from(diagrams, (image) => image.decode()));
      // Lay out the offscreen notes so their KaTeX fonts start loading before printing.
      container.getBoundingClientRect();
      await document.fonts?.ready;
      if (cancelled) return;
      window.addEventListener('afterprint', finish, { once: true });
      window.print();
    }
    void print(printDocument).catch(() => {
      if (!cancelled) onFinish('Could not open the workspace print dialog.');
    });
    return () => {
      cancelled = true;
      window.removeEventListener('afterprint', finish);
    };
  }, [notes, onFinish]);

  return (
    <>
      <div className="absolute inset-x-0 bottom-10 z-30 mx-auto flex w-max max-w-[calc(100%-2rem)] items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12.5px] shadow-popover print:hidden">
        <span role="status">Preparing workspace PDF…</span>
        <button
          type="button"
          onClick={() => onFinish()}
          className="cursor-pointer font-medium text-[var(--accent)] hover:underline"
        >
          Cancel
        </button>
      </div>
      {notes && (
        <div ref={documentRef} className="workspace-print">
          {notes.map(({ id, title, html }) => (
            <article key={id} className="workspace-print-note">
              <h1 className="workspace-print-title">{title || 'Untitled'}</h1>
              <div className={proseClassName} style={proseStyle} dangerouslySetInnerHTML={{ __html: html }} />
            </article>
          ))}
        </div>
      )}
    </>
  );
}
