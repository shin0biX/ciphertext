import { useEffect, useState } from 'react';

export default function AiChatMarkdown({ content }: { content: string }) {
  const [rendered, setRendered] = useState<{ content: string; html: string }>();

  useEffect(() => {
    let cancelled = false;
    async function renderMessage() {
      const { prepareMarkdownPreview } = await import('../lib/markdown');
      if (cancelled) return;
      const preview = prepareMarkdownPreview(content, { chat: true });
      setRendered({ content, html: preview.html });
      if (!preview.renderDiagrams) return;
      const html = await preview.renderDiagrams();
      if (!cancelled) setRendered({ content, html });
    }
    void renderMessage().catch(() => {
      // Keep the available source visible if the renderer fails.
    });
    return () => {
      cancelled = true;
    };
  }, [content]);

  if (rendered?.content !== content) {
    return <div className="whitespace-pre-wrap">{content}</div>;
  }
  return (
    <div
      className="prose-cipher ai-chat-markdown"
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
}
