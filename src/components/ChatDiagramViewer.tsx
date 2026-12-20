import { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Modal } from './Modal';

export interface ChatDiagram {
  src: string;
  width: number;
  height: number;
}

export function ChatDiagramViewer({ diagram, onClose }: { diagram: ChatDiagram; onClose: () => void }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [sizing, setSizing] = useState({ fit: 1, fitWidth: 1 });
  const [zoom, setZoom] = useState<number | 'fit' | 'width'>('width');
  const scale = zoom === 'fit' ? sizing.fit : zoom === 'width' ? sizing.fitWidth : zoom;

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width <= 32 || contentRect.height <= 32) return;
      const fitWidth = Math.min(1, (contentRect.width - 32) / diagram.width);
      setSizing({ fitWidth, fit: Math.min(fitWidth, (contentRect.height - 32) / diagram.height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [diagram.height, diagram.width]);

  const controlClass = 'cursor-pointer rounded-md px-2 py-1.5 hover:bg-[var(--surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-45';

  return (
    <Modal open onClose={onClose} title="Diagram" maxWidthClass="max-w-5xl">
      <div role="group" aria-label="Diagram zoom" className="mb-2 flex flex-wrap items-center gap-1 text-[12px]">
        <button type="button" className={controlClass} aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>
          Fit
        </button>
        <button type="button" className={controlClass} aria-label="Actual size" onClick={() => setZoom(1)}>
          100%
        </button>
        <button
          type="button"
          className={controlClass}
          aria-label="Zoom out"
          disabled={scale <= sizing.fit}
          onClick={() => setZoom(Math.max(sizing.fit, scale / 1.4))}
        >
          <Minus size={14} aria-hidden="true" />
        </button>
        <output className="min-w-[3ch] text-center tabular-nums">{Math.round(scale * 100)}%</output>
        <button
          type="button"
          className={controlClass}
          aria-label="Zoom in"
          disabled={scale >= 3}
          onClick={() => setZoom(Math.min(3, scale * 1.4))}
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      </div>
      <div
        ref={viewport}
        tabIndex={0}
        aria-label="Diagram canvas"
        className="diagram-canvas h-[min(65dvh,44rem)] overflow-auto rounded-lg border border-[var(--border)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        <div className="grid min-h-full min-w-full w-max place-items-center p-4">
          <img
            src={diagram.src}
            alt="Expanded Mermaid diagram"
            className="block max-w-none"
            style={{ width: diagram.width * scale, height: diagram.height * scale }}
          />
        </div>
      </div>
    </Modal>
  );
}
