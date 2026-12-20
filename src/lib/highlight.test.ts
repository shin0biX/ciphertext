import { describe, expect, it } from 'vitest';
import {
  clearAiEditHighlights,
  hashDiagramSource,
  highlightAiEditInPreview,
  highlightMatches,
} from './highlight';
import { prepareMarkdownPreview, renderSafeMarkdown } from './markdown';

describe('Preview match highlighting', () => {
  it('highlights every match and marks the active one', () => {
    const container = document.createElement('div');
    container.innerHTML = '<p>hello world hello</p><p>nothing here</p>';
    highlightMatches(container, 'hello', 1);

    const marks = container.querySelectorAll('mark.find-highlight');
    expect(marks).toHaveLength(2);
    expect(marks[1].className).toContain('find-highlight-active');
    expect(marks[0].className).not.toContain('find-highlight-active');
    expect(container.textContent).toBe('hello world hellonothing here');
  });

  it('removes old highlights on the next call and when the query is empty', () => {
    const container = document.createElement('div');
    container.innerHTML = '<p>one two one</p>';
    highlightMatches(container, 'one', 0);
    expect(container.querySelectorAll('mark.find-highlight')).toHaveLength(2);

    highlightMatches(container, 'two', 0);
    const marks = container.querySelectorAll('mark.find-highlight');
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe('two');

    highlightMatches(container, '', 0);
    expect(container.querySelectorAll('mark.find-highlight')).toHaveLength(0);
    expect(container.textContent).toBe('one two one');
  });
});

describe('Read-mode AI edit highlighting', () => {
  it('highlights replaced words, handles duplicate text accurately, and marks pure deletions', () => {
    const before = 'Meet Friday. Meet Monday.\n\nKeep this. Delete this.';
    const after = 'Meet Friday. Meet Friday.\n\nKeep this.';

    const container = document.createElement('div');
    container.innerHTML = renderSafeMarkdown(after);
    const firstChange = highlightAiEditInPreview(container, renderSafeMarkdown(before));

    const marks = Array.from(container.querySelectorAll('mark.ai-edit-read-highlight'));
    expect(marks.map((m) => m.textContent)).toEqual(['Friday']);
    expect(firstChange).toBe(marks[0]);
    expect(container.querySelectorAll('.ai-edit-read-deletion')).toHaveLength(1);
    expect(container.textContent).toContain('Meet Friday. Meet Friday.');

    clearAiEditHighlights(container);
    expect(container.querySelectorAll('mark.ai-edit-read-highlight')).toHaveLength(0);
    expect(container.querySelectorAll('.ai-edit-read-deletion')).toHaveLength(0);
  });

  it('highlights formatting changes, new sections, and changed KaTeX blocks without breaking math DOM', () => {
    const before = 'Ship Monday.\n\nInline $x^2$.';
    const after = 'Ship **Monday**.\n\nInline $x^3$.\n\n## Next\n- [x] Verify';

    const container = document.createElement('div');
    container.innerHTML = renderSafeMarkdown(after);
    highlightAiEditInPreview(container, renderSafeMarkdown(before));

    const marks = Array.from(container.querySelectorAll('mark.ai-edit-read-highlight'));
    expect(marks.map((m) => m.textContent)).toEqual(['Monday', 'Next', ' Verify']);
    expect(container.querySelectorAll('.katex.ai-edit-read-block-highlight')).toHaveLength(1);
    expect(container.querySelectorAll('input.ai-edit-read-checkbox-highlight')).toHaveLength(1);
  });

  it('leaves unchanged Mermaid diagrams unhighlighted and highlights edited diagrams', async () => {
    const before = '```mermaid\nflowchart LR\n  A --> B\n```\n\nOld text.';
    const afterSameDiagram = '```mermaid\nflowchart LR\n  A --> B\n```\n\nNew text.';
    const afterEditedDiagram = '```mermaid\nflowchart LR\n  A --> C\n```\n\nNew text.';

    const previewSame = prepareMarkdownPreview(afterSameDiagram, { theme: 'dark' });
    const container = document.createElement('div');
    container.innerHTML = await previewSame.renderDiagrams!();
    expect(container.querySelector('figure.mermaid-diagram')?.getAttribute('data-diagram-hash')).toBe(
      hashDiagramSource('flowchart LR\n  A --> B'),
    );
    highlightAiEditInPreview(container, prepareMarkdownPreview(before, { theme: 'dark' }).html);
    expect(container.querySelectorAll('.mermaid-diagram.ai-edit-read-block-highlight')).toHaveLength(0);
    expect(Array.from(container.querySelectorAll('mark.ai-edit-read-highlight')).map((m) => m.textContent)).toEqual([
      'New',
    ]);

    const previewEdited = prepareMarkdownPreview(afterEditedDiagram, { theme: 'dark' });
    container.innerHTML = await previewEdited.renderDiagrams!();
    highlightAiEditInPreview(container, prepareMarkdownPreview(before, { theme: 'dark' }).html);
    expect(container.querySelectorAll('.mermaid-diagram.ai-edit-read-block-highlight')).toHaveLength(1);
  });
});
