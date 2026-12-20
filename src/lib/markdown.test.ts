import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyHighlight,
  formatNotePreview,
  formatObsidianNote,
  looksLikeObsidianOrMarkdown,
  toggleLinePrefix,
  wrapSelection,
} from './formatter';
import { modernizeMermaidSvg, prepareMarkdownPreview, renderSafeMarkdown } from './markdown';

describe('Obsidian Markdown renderer & formatter', () => {
  it('renders YAML frontmatter properties, callouts, highlights, wikilinks, tags, and tasks', () => {
    const md = [
      '---',
      'title: Project Alpha',
      'status: active',
      'tags:',
      '  - security',
      '  - notes',
      '---',
      '',
      '# Daily Brief',
      '',
      'Remember ==client-side encryption== and =={green}colored notes== and link [[Architecture|Arch Doc]] #vault/v1.',
      '',
      '> [!warning] Backup Key',
      '> Never lose your passphrase.',
      '',
      '- [ ] Export backup',
      '- [x] Seal vault',
    ].join('\n');

    const html = renderSafeMarkdown(md);
    expect(html).toContain('obsidian-properties');
    expect(html).toContain('Project Alpha');
    expect(html).toContain('security, notes');
    expect(html).toContain('<mark class="obsidian-mark">client-side encryption</mark>');
    expect(html).toContain('<mark class="obsidian-mark" data-color="green">colored notes</mark>');
    expect(html).toContain('data-wikilink="Architecture"');
    expect(html).toContain('[[Arch Doc]]');
    expect(html).toContain('data-tag="vault/v1"');
    expect(html).toContain('data-callout="warning"');
    expect(html).toContain('data-tone="warn"');
    expect(html).toContain('Backup Key');
    expect(html).toContain('type="checkbox"');
  });

  it('ignores unknown highlight colors and strips color syntax from previews', () => {
    expect(renderSafeMarkdown('=={red}not a supported color==')).not.toContain('obsidian-mark');
    expect(formatNotePreview('A =={blue}blue note== here')).toBe('A blue note here');
  });

  it('applies, recolors, and removes colored highlights', () => {
    const wrapped = applyHighlight('hello world', 6, 11, 'blue');
    expect(wrapped.text).toBe('hello =={blue}world==');
    const recolored = applyHighlight(wrapped.text, wrapped.selectionStart, wrapped.selectionEnd, 'pink');
    expect(recolored.text).toBe('hello =={pink}world==');
    const removed = applyHighlight(recolored.text, recolored.selectionStart, recolored.selectionEnd, 'pink');
    expect(removed.text).toBe('hello world');
    expect(applyHighlight('hello world', 6, 11, 'yellow').text).toBe('hello ==world==');
  });

  it('sanitizes dangerous HTML and does not transform highlights inside code blocks', () => {
    const md = '```\n==not highlighted==\n```\n\n<script>alert(1)</script>';
    const html = renderSafeMarkdown(md);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('obsidian-mark');
  });
});

describe('Mermaid Markdown preview', () => {
  beforeEach(() => {
    // jsdom has no canvas, so Mermaid measures labels with its built-in font tables.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('renders Mermaid flowcharts with labeled edges, cycles, and database nodes', async () => {
    const preview = prepareMarkdownPreview([
      '```mermaid',
      'flowchart TD',
      '    A[Browser] -->|Resolve domain| D[DNS resolver]',
      '    D -->|IP address| A',
      '    A -->|HTTPS request| B[Public endpoint]',
      '    B --> C[Security group]',
      '    C --> E[Nginx on EC2]',
      '    E -->|Frontend request| F[Frontend server]',
      '    E -->|API request| G[Backend server]',
      '    G --> H[(Database)]',
      '```',
    ].join('\n'));

    expect(preview.html).toContain('language-mermaid');
    const container = document.createElement('div');
    container.innerHTML = await preview.renderDiagrams!();
    const image = container.querySelector('.mermaid-diagram > img');
    const svg = decodeURIComponent(image?.getAttribute('src')?.split(',')[1] ?? '');
    expect(svg).toContain('aria-roledescription="flowchart"');
    expect(svg).toContain('Resolve domain');
    expect(svg).toContain('IP address');
    expect(svg).toContain('Database');
  });

  it('keeps an invalid diagram as escaped source without affecting other blocks', async () => {
    const ordinaryCode = '```text\nflowchart LR\n  A --> B\n```';
    expect(prepareMarkdownPreview(ordinaryCode).renderDiagrams).toBeUndefined();

    const preview = prepareMarkdownPreview([
      '# Diagrams',
      ordinaryCode,
      '```mermaid\nflowchart TD\n  A -->\n<script>alert(1)</script>\n```',
      '```Mermaid\nflowchart LR\n  A --> B\n```',
    ].join('\n\n'));
    const html = await preview.renderDiagrams!();
    expect(html).toContain('<h1>Diagrams</h1>');
    expect(html).toContain('language-text');
    expect(html).toContain('Could not render this Mermaid diagram.');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('class="mermaid-diagram"');
  });

  it('renders bare flowcharts in chat without swallowing prose or fenced code', async () => {
    const content = [
      'Here is the full request lifecycle:',
      'flowchart TD',
      '    A["Browser"] --> B["DNS resolver"]',
      '    B --> C{"Access allowed?"}',
      '    C -->|yes| D[("Database")]',
      'And the short version:',
      'flowchart LR',
      '    A["DNS<br/>where?"] --> B["Proxy<br/>which service?"]',
      'DNS finds the destination.',
      '',
      '```text',
      'flowchart LR',
      '    A --> B',
      '```',
    ].join('\n');
    expect(prepareMarkdownPreview(content).renderDiagrams).toBeUndefined();
    const preview = prepareMarkdownPreview(content, { chat: true });
    const container = document.createElement('div');
    container.innerHTML = await preview.renderDiagrams!();
    expect(container.querySelectorAll('.chat-diagram-card img')).toHaveLength(2);
    expect(container.querySelectorAll('.chat-diagram-card button[data-expand-diagram]')).toHaveLength(2);
    expect(container.querySelectorAll('.mermaid-error')).toHaveLength(0);
    expect(container.textContent).toContain('And the short version:');
    expect(container.textContent).toContain('DNS finds the destination.');
    expect(container.querySelector('code.language-text')?.textContent).toContain('flowchart LR');
  });

  it('applies the dark palette to sequence diagrams in notes and chat, with a neutral print version', async () => {
    const content = [
      '```mermaid',
      '%%{init: {"theme":"neutral","themeVariables":{"actorBkg":"#ffffff"}}}%%',
      'sequenceDiagram',
      '    participant Client',
      '    participant Server',
      '    Client->>Server: SYN',
      '    Server-->>Client: SYN-ACK',
      '    Client->>Server: ACK',
      '```',
    ].join('\n');
    const container = document.createElement('div');
    for (const chat of [false, true]) {
      const preview = prepareMarkdownPreview(content, { chat, theme: 'dark' });
      container.innerHTML = await preview.renderDiagrams!();
      const svg = decodeURIComponent(container.querySelector('img')?.getAttribute('src') ?? '');
      expect(svg).toContain('SYN-ACK');
      expect(svg).toContain('#242832');
      expect(svg).toContain('#edf0f6');
      expect(svg).not.toContain('linearGradient');
      expect(svg).toMatch(/<rect class="actor"[^>]*rx="10"/);
    }
    const print = prepareMarkdownPreview(content, { print: true });
    container.innerHTML = await print.renderDiagrams!();
    expect(container.querySelector('.mermaid-diagram-print img')).not.toBeNull();
    expect(decodeURIComponent(container.querySelector('img')?.getAttribute('src') ?? '')).not.toContain('#242832');
  });

  it('renders flowcharts with matte borders, rounded cards, and no neon gradient', async () => {
    const content = [
      '```mermaid',
      'flowchart TD',
      '    A["Browser"] --> B{"Allowed?"}',
      '    B -->|yes| C[("Database")]',
      '```',
    ].join('\n');
    const preview = prepareMarkdownPreview(content, { chat: true, theme: 'dark' });
    const container = document.createElement('div');
    container.innerHTML = await preview.renderDiagrams!();
    const svg = decodeURIComponent(container.querySelector('img')?.getAttribute('src') ?? '');
    expect(svg).toContain('#242832');
    expect(svg).toContain('#515a6c');
    expect(svg).toMatch(/<g class="node [^"]*"[^>]*><rect rx="10" ry="10"/);
    expect(svg).toContain('rx="8"');
    expect(svg).not.toContain('linearGradient');
    expect(svg).not.toContain('#0042eb');
    expect(svg).not.toContain('#eb0042');
  });

  it('polishes Mermaid SVG shapes with rounded frames and soft label pills', () => {
    const sample = [
      '<g class="cluster" data-id="S"><rect x="0" y="0" width="10" height="10" fill="var(--_cb)" stroke="var(--_cs)"/></g>',
      '<g class="node default" data-id="A"><rect x="0" y="0" width="10" height="10" fill="var(--_mb)" stroke="var(--_nb)"/></g>',
      '<g class="node default" data-id="B"><rect x="0" y="0" width="10" height="10" rx="5" fill="var(--_mb)" stroke="var(--_nb)"/></g>',
      '<g class="edgeLabel" data-id="e"><rect x="0" y="0" width="10" height="10" rx="6" fill="var(--_feb)" stroke="var(--_l)" stroke-width="1"/></g>',
      '<rect class="actor" fill="var(--_ab)" x="0" y="0" width="10" height="10" rx="3" ry="3"/>',
    ].join('');
    const out = modernizeMermaidSvg(sample);
    expect(out).toContain('<g class="cluster" data-id="S"><rect rx="14" ry="14" stroke-dasharray="5 5"');
    expect(out).toContain('<g class="node default" data-id="A"><rect rx="10" ry="10"');
    // Shapes that already have a corner radius keep it.
    expect(out).toContain('<g class="node default" data-id="B"><rect x="0" y="0" width="10" height="10" rx="5"');
    expect(out).toContain('rx="8" ry="8" fill="var(--_feb)" stroke="var(--_cs)"');
    expect(out).toContain('<rect class="actor" fill="var(--_ab)" x="0" y="0" width="10" height="10" rx="10" ry="10"/>');
  });
});

describe('Obsidian note formatting and rendering', () => {
  it('normalizes pasted Obsidian notes and preserves fenced code blocks', () => {
    const messy = [
      '##Heading Without Space',
      '• Bullet one',
      '- []Task todo',
      '>[!tip]Pro Tip',
      '>Keep keys offline.',
      '```ts',
      'const keep = "##not a heading";',
      '```',
    ].join('\n');

    expect(looksLikeObsidianOrMarkdown(messy)).toBe(true);
    const formatted = formatObsidianNote(messy);
    expect(formatted).toContain('## Heading Without Space');
    expect(formatted).toContain('- Bullet one');
    expect(formatted).toContain('- [ ] Task todo');
    expect(formatted).toContain('> [!tip] Pro Tip');
    expect(formatted).toContain('const keep = "##not a heading";');
  });

  it('wraps selections and toggles line prefixes cleanly', () => {
    const wrapped = wrapSelection('hello world', 6, 11, '==', '==');
    expect(wrapped.text).toBe('hello ==world==');

    const unwrapped = wrapSelection(wrapped.text, wrapped.selectionStart, wrapped.selectionEnd, '==', '==');
    expect(unwrapped.text).toBe('hello world');

    const prefixed = toggleLinePrefix('one\ntwo', 0, 7, '- [ ] ');
    expect(prefixed.text).toBe('- [ ] one\n- [ ] two');
  });

  it('renders block and inline KaTeX math while leaving currency prose and code untouched', () => {
    const mathNote = [
      '$$',
      '\\frac{1000\\ \\text{ms}}{120}=8.33\\ \\text{ms per frame}',
      '$$',
      '',
      'Inline $E = mc^2$ and currency $5 and $10.',
      '',
      '```',
      '$$not_math$$',
      '```',
    ].join('\n');

    expect(looksLikeObsidianOrMarkdown(mathNote)).toBe(true);
    const formatted = formatObsidianNote(mathNote);
    expect(formatted).toContain('\\frac{1000\\ \\text{ms}}{120}=8.33\\ \\text{ms per frame}');

    const html = renderSafeMarkdown(formatted);
    expect(html).toContain('obsidian-math-block');
    expect(html).toContain('katex-display');
    expect(html).toContain('ms per frame');
    expect(html).toContain('$5 and $10.');
    expect(html).toContain('$$not_math$$');
  });

  it('renders standard LaTeX delimiters in the Markdown preview', () => {
    const note = [
      String.raw`Inline \(\frac{1}{2}\) math.`,
      String.raw`\[`,
      String.raw`\begin{aligned}`,
      String.raw`x &= y + 1 \\` + '  ',
      String.raw`y &= 2`,
      String.raw`\end{aligned}`,
      String.raw`\]`,
      '',
      'After the equation.',
    ].join('\n');

    expect(looksLikeObsidianOrMarkdown(note)).toBe(true);
    const formatted = formatObsidianNote(note);
    expect(formatted).toBe(note);

    const container = document.createElement('div');
    container.innerHTML = prepareMarkdownPreview(formatted).html;
    expect(container.querySelectorAll('.katex')).toHaveLength(2);
    expect(container.querySelectorAll('.obsidian-math-block .katex-display')).toHaveLength(1);
    expect(container.querySelector('.katex-error')).toBeNull();
    expect(container.textContent).toContain('After the equation.');
  });

  it('renders math fences and leaves LaTeX examples in ordinary code untouched', () => {
    const note = [
      '```math',
      String.raw`\sqrt{x^2 + y^2}`,
      '```',
      '',
      '```latex',
      String.raw`\(\frac{1}{2}\)`,
      '```',
    ].join('\n');

    const container = document.createElement('div');
    container.innerHTML = prepareMarkdownPreview(note).html;
    expect(container.querySelectorAll('.katex-display')).toHaveLength(1);
    expect(container.querySelector('code.language-latex')?.textContent).toContain(String.raw`\(\frac{1}{2}\)`);
  });

  it('keeps same-line math inside its paragraph', () => {
    const container = document.createElement('div');
    container.innerHTML = renderSafeMarkdown('Inline $$x^2$$\n\n$$y^2$$');
    expect(container.querySelectorAll('p .katex')).toHaveLength(1);
    expect(container.querySelectorAll('.katex-display')).toHaveLength(1);
  });

  it('renders Notion callouts and toggles with Markdown inside', () => {
    const content = [
      '<aside>',
      '💡 **Remember** the formula $x^2$.',
      '</aside>',
      '',
      '<details>',
      '<summary>Checklist</summary>',
      '',
      '- [x] First step',
      '',
      '</details>',
    ].join('\n');
    const container = document.createElement('div');
    container.innerHTML = prepareMarkdownPreview(content).html;
    expect(container.querySelector('aside.obsidian-callout strong')?.textContent).toBe('Remember');
    expect(container.querySelector('aside .katex')).not.toBeNull();
    expect(container.querySelector('details summary')?.textContent).toBe('Checklist');
    expect(container.querySelector('details input:checked:disabled')).not.toBeNull();
  });

  it('renders LaTeX math fences in chat and preserves unsupported LaTeX source', () => {
    const content = [
      '```latex',
      String.raw`\[\frac{1}{2}\]`,
      '```',
      '',
      '```tex',
      String.raw`\documentclass{article}`,
      '```',
    ].join('\n');
    const container = document.createElement('div');
    container.innerHTML = prepareMarkdownPreview(content, { chat: true }).html;
    expect(container.querySelectorAll('.katex-display')).toHaveLength(1);
    expect(container.querySelector('code.language-latex')?.textContent).toContain(String.raw`\documentclass{article}`);
  });

  it('strips tables, frontmatter, and Obsidian syntax from sidebar previews', () => {
    const tableAndObsidian = [
      '---',
      'title: Lecture 1',
      '---',
      '# Lecture 1',
      '| Layer | Name | Purpose |',
      '| --- | --- | --- |',
      '| 5 (Top) | **Application** | ==User interface== [[Ref|Docs]] |',
    ].join('\n');

    const preview = formatNotePreview(tableAndObsidian);
    expect(preview).not.toContain('---');
    expect(preview).not.toContain('**');
    expect(preview).not.toContain('==');
    expect(preview).not.toContain('[[');
    expect(preview).toContain('Layer · Name · Purpose');
    expect(preview).toContain('5 (Top) · Application · User interface Docs');
  });

  it('strips dangerous links and raw HTML, and hardens task inputs and external links', () => {
    const md = [
      '[click](javascript:alert(1))',
      '[data](data:text/html,<script>alert(1)</script>)',
      '[away](//evil.example/phish)',
      '<img src=x onerror=alert(1)>',
      '<iframe src="https://evil.example"></iframe>',
      '<input type="file">',
    ].join('\n\n');
    const html = renderSafeMarkdown(md);
    expect(html).not.toMatch(/href="\s*(javascript|data|vbscript):/i);
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('type="file"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('disabled=""');
    expect(html).toMatch(/<a href="\/\/evil\.example\/phish"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  });

  it('handles preview edge cases: mid-note rules, unclosed math blocks, nested lists, and empty notes', () => {
    expect(formatNotePreview('First\n---\nSecond')).toBe('First Second');
    expect(formatNotePreview('$$\nx^2 + y^2\n$$')).toBe('x^2 + y^2');
    expect(formatNotePreview('$$\nunclosed line')).toBe('unclosed line');
    expect(formatNotePreview('- one\n  - two\n    1. three')).toBe('one two three');
    expect(formatNotePreview('')).toBe('No additional text');
    expect(formatNotePreview('\n   \n')).toBe('No additional text');
  });
});
