import { describe, expect, it } from 'vitest';
import { buildNotesZip, safeFolderPath, safeNoteFilename } from './exportNotes';

function readZipEntries(bytes: Uint8Array): Array<{ name: string; content: string }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries: Array<{ name: string; content: string }> = [];
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const name = decoder.decode(bytes.slice(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen;
    const content = decoder.decode(bytes.slice(dataStart, dataStart + size));
    entries.push({ name, content });
    offset = dataStart + size;
  }
  return entries;
}

describe('Markdown export helpers', () => {
  it('builds clean filenames from titles', () => {
    expect(safeNoteFilename('My / Note: "Draft"')).toBe('My - Note- -Draft.md');
    expect(safeNoteFilename('   ')).toBe('untitled.md');
    expect(safeNoteFilename('  ...hidden  ')).toBe('hidden.md');
  });

  it('sanitizes folder names for ZIP archives', () => {
    expect(safeFolderPath('Work: 2026?/Sub*Dir')).toBe('Work- 2026/Sub-Dir');
    expect(safeFolderPath('..')).toBe('');
    expect(safeFolderPath('CON')).toBe('_CON');
  });

  it('uses sanitized folder paths inside the zip', () => {
    const zip = buildNotesZip([
      { id: '1', title: 'Plan', content: 'x', updatedAt: 1, folder: 'Work: 2026?/Sub*Dir' },
    ]);
    expect(readZipEntries(zip)[0].name).toBe('Work- 2026/Sub-Dir/Plan.md');
  });

  it('zips every note as Markdown, grouped by folder with unique names', () => {
    const zip = buildNotesZip([
      { id: '1', title: 'Plan', content: '# Plan', updatedAt: 1 },
      { id: '2', title: 'Plan', content: 'second', updatedAt: 2, folder: 'Work/2026' },
      { id: '3', title: 'Plan', content: 'third', updatedAt: 3, folder: 'Work/2026' },
      { id: '4', title: 'Ideas', content: 'root ideas', updatedAt: 4 },
    ]);
    const entries = readZipEntries(zip);
    expect(entries).toEqual([
      { name: 'Plan.md', content: '# Plan' },
      { name: 'Work/2026/Plan.md', content: 'second' },
      { name: 'Work/2026/Plan-2.md', content: 'third' },
      { name: 'Ideas.md', content: 'root ideas' },
    ]);
    // End-of-central-directory record is present at the tail.
    const tail = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(tail.getUint32(zip.length - 22, true)).toBe(0x06054b50);
  });
});
