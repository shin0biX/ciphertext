import { describe, expect, it } from 'vitest';
import {
  formatNotePreview,
  formatObsidianNote,
  looksLikeObsidianOrMarkdown,
  toggleLinePrefix,
  wrapSelection,
} from './formatter';
import { renderSafeMarkdown } from './markdown';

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
      'Remember ==client-side encryption== and link [[Architecture|Arch Doc]] #vault/v1.',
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
    expect(html).toContain('data-wikilink="Architecture"');
    expect(html).toContain('[[Arch Doc]]');
    expect(html).toContain('data-tag="vault/v1"');
    expect(html).toContain('data-callout="warning"');
    expect(html).toContain('data-tone="warn"');
    expect(html).toContain('Backup Key');
    expect(html).toContain('type="checkbox"');
  });

  it('sanitizes dangerous HTML and does not transform highlights inside code blocks', () => {
    const md = '```\n==not highlighted==\n```\n\n<script>alert(1)</script>';
    const html = renderSafeMarkdown(md);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('obsidian-mark');
  });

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
