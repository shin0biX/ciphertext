import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { ThemeMode } from '../lib/types';
import { ChatDiagramViewer, type ChatDiagram } from './ChatDiagramViewer';

export default function AiChatMarkdown({ content, theme }: { content: string; theme: ThemeMode }) {
  const [rendered, setRendered] = useState<{ content: string; html: string }>();
  const [diagram, setDiagram] = useState<ChatDiagram | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let observer: IntersectionObserver | null = null;

    async function renderMessage() {
      const { prepareMarkdownPreview } = await import('../lib/markdown');
      if (cancelled) return;
      const preview = prepareMarkdownPreview(content, { chat: true, theme });
      if (!preview.renderDiagrams) {
        setRendered({ content, html: preview.html });
        return;
      }
      // Show Markdown immediately (diagrams appear as source blocks) and render
      // Mermaid only when the message is near the viewport.
      setRendered((current) => (current?.content === content ? current : { content, html: preview.html }));

      let started = false;
      const renderDiagrams = async () => {
        if (started || cancelled) return;
        started = true;
        const html = await preview.renderDiagrams!();
        if (!cancelled) setRendered({ content, html });
      };

      const element = rootRef.current;
      if (!element || typeof IntersectionObserver === 'undefined') {
        void renderDiagrams();
        return;
      }
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer?.disconnect();
            observer = null;
            void renderDiagrams();
          }
        },
        { rootMargin: '200px 0px' }
      );
      observer.observe(element);
    }

    void renderMessage().catch(() => {
      // Keep the available source visible if the renderer fails.
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [content, theme]);

  const handleDiagramClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button[data-toggle-diagram], button[data-expand-diagram]');
    const card = button?.closest('figure.chat-diagram-card');
    if (!button || !card) return;
    if (button.hasAttribute('data-toggle-diagram')) {
      const expanded = card.classList.toggle('chat-diagram-expanded');
      button.setAttribute('aria-expanded', String(expanded));
      button.textContent = expanded ? 'Collapse' : 'Show full';
      return;
    }
    const image = card.querySelector('img');
    if (!image?.src.startsWith('data:image/svg+xml,')) return;
    const width = Number(image.getAttribute('width'));
    const height = Number(image.getAttribute('height'));
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return;
    setDiagram({ src: image.src, width, height });
  };

  if (rendered?.content !== content) {
    return (
      <div ref={rootRef} className="whitespace-pre-wrap">
        {content}
      </div>
    );
  }
  return (
    <>
      <div
        ref={rootRef}
        className="prose-cipher ai-chat-markdown"
        onClick={handleDiagramClick}
        dangerouslySetInnerHTML={{ __html: rendered.html }}
      />
      {diagram && <ChatDiagramViewer diagram={diagram} onClose={() => setDiagram(null)} />}
    </>
  );
}
