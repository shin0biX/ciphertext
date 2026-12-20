import { useEffect, useState, type MouseEvent } from 'react';
import type { ThemeMode } from '../lib/types';
import { ChatDiagramViewer, type ChatDiagram } from './ChatDiagramViewer';

export default function AiChatMarkdown({ content, theme }: { content: string; theme: ThemeMode }) {
  const [rendered, setRendered] = useState<{ content: string; html: string }>();
  const [diagram, setDiagram] = useState<ChatDiagram | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function renderMessage() {
      const { prepareMarkdownPreview } = await import('../lib/markdown');
      if (cancelled) return;
      const preview = prepareMarkdownPreview(content, { chat: true, theme });
      if (!preview.renderDiagrams) {
        setRendered({ content, html: preview.html });
        return;
      }
      setRendered((current) => current?.content === content ? current : { content, html: preview.html });
      const html = await preview.renderDiagrams();
      if (!cancelled) setRendered({ content, html });
    }
    void renderMessage().catch(() => {
      // Keep the available source visible if the renderer fails.
    });
    return () => {
      cancelled = true;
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
    return <div className="whitespace-pre-wrap">{content}</div>;
  }
  return (
    <>
      <div
        className="prose-cipher ai-chat-markdown"
        onClick={handleDiagramClick}
        dangerouslySetInnerHTML={{ __html: rendered.html }}
      />
      {diagram && <ChatDiagramViewer diagram={diagram} onClose={() => setDiagram(null)} />}
    </>
  );
}
