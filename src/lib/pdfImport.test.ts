import { describe, expect, it } from 'vitest';
import { assemblePdfText, isPdfFile, pageTextFromItems } from './pdfImport';

describe('PDF import helpers', () => {
  it('detects PDF files by extension or MIME type', () => {
    expect(isPdfFile({ name: 'doc.pdf', type: '' })).toBe(true);
    expect(isPdfFile({ name: 'DOC.PDF', type: 'application/octet-stream' })).toBe(true);
    expect(isPdfFile({ name: 'upload', type: 'application/pdf' })).toBe(true);
    expect(isPdfFile({ name: 'notes.md', type: 'text/markdown' })).toBe(false);
  });

  it('joins text fragments on the same line and splits lines by position', () => {
    const items = [
      { str: 'Hello', transform: [12, 0, 0, 12, 50, 700], width: 30, hasEOL: false },
      { str: 'world', transform: [12, 0, 0, 12, 90, 700], width: 28, hasEOL: false },
      { str: 'Second line', transform: [12, 0, 0, 12, 50, 680], width: 65, hasEOL: true },
      { str: 'Third line', transform: [12, 0, 0, 12, 50, 660], width: 60, hasEOL: true },
    ];
    expect(pageTextFromItems(items)).toBe('Hello world\nSecond line\nThird line');
  });

  it('does not insert spaces inside a word split into fragments', () => {
    const items = [
      { str: 'Cipher', transform: [12, 0, 0, 12, 50, 700], width: 32 },
      { str: 'Pad', transform: [12, 0, 0, 12, 82.5, 700], width: 22, hasEOL: true },
    ];
    expect(pageTextFromItems(items)).toBe('CipherPad');
  });

  it('separates pages with a Markdown rule and drops empty pages', () => {
    const result = assemblePdfText(['Page one  \n\n\n\nstill one', '   ', 'Page two']);
    expect(result.content).toBe('Page one\n\nstill one\n\n---\n\nPage two');
    expect(result.truncated).toBe(false);
  });

  it('truncates long PDFs at the character limit with a notice', () => {
    const result = assemblePdfText(['A'.repeat(120), 'B'.repeat(120)], 150);
    expect(result.truncated).toBe(true);
    expect(result.content.length).toBeLessThanOrEqual(150);
    expect(result.content).toContain('PDF text was truncated');
  });

  it('returns empty content for image-only PDFs with no text', () => {
    expect(assemblePdfText(['', '  '])).toEqual({ content: '', truncated: false });
  });
});
