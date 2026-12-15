import { describe, expect, it } from 'vitest';
import { isMarkdownFile, markdownTitleFromFilename } from './importFiles';

describe('Markdown file import helpers', () => {
  it('accepts Markdown and plain text files and rejects other files', () => {
    expect(isMarkdownFile({ name: 'notes.md', type: '' })).toBe(true);
    expect(isMarkdownFile({ name: 'NOTES.MARKDOWN', type: 'text/markdown' })).toBe(true);
    expect(isMarkdownFile({ name: 'todo.mdx', type: '' })).toBe(true);
    expect(isMarkdownFile({ name: 'plain.txt', type: 'text/plain' })).toBe(true);
    expect(isMarkdownFile({ name: 'photo.png', type: 'image/png' })).toBe(false);
    expect(isMarkdownFile({ name: 'archive.zip', type: 'application/zip' })).toBe(false);
  });

  it('builds a note title from the filename', () => {
    expect(markdownTitleFromFilename('Meeting Notes.md')).toBe('Meeting Notes');
    expect(markdownTitleFromFilename('backup.markdown')).toBe('backup');
    expect(markdownTitleFromFilename('   .md')).toBe('Imported note');
  });
});
