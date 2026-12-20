import { describe, expect, it } from 'vitest';
import { folderDisplayName, listFolders, normalizeFolder } from './folders';

describe('Note folders', () => {
  it('normalizes folder paths and supports nesting', () => {
    expect(normalizeFolder('  Work / 2026  ')).toBe('Work/2026');
    expect(normalizeFolder('Work\\\\Ideas')).toBe('Work/Ideas');
    expect(normalizeFolder(' / ../  ')).toBe('');
    expect(normalizeFolder(undefined)).toBe('');
    expect(folderDisplayName('Work/2026')).toBe('Work / 2026');
  });

  it('lists unique folders sorted alphabetically', () => {
    const tabs = [
      { id: '1', title: 'A', content: '', updatedAt: 1, folder: 'Work' },
      { id: '2', title: 'B', content: '', updatedAt: 2, folder: 'Work' },
      { id: '3', title: 'C', content: '', updatedAt: 3, folder: 'Personal/Ideas' },
      { id: '4', title: 'D', content: '', updatedAt: 4 },
    ];
    expect(listFolders(tabs)).toEqual(['Personal/Ideas', 'Work']);
  });
});
