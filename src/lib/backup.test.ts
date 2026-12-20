import { describe, expect, it } from 'vitest';
import { parseWorkspaceBackup } from './backup';

describe('Workspace backup parser', () => {
  it('parses a valid exported workspace', () => {
    const backup = {
      version: 1,
      activeTabId: 'b',
      tabs: [
        { id: 'a', title: 'First', content: 'hello', updatedAt: 100 },
        { id: 'b', title: 'Second', content: '# world', updatedAt: 200 },
      ],
      aiChat: [
        { id: 'old', role: 'assistant', content: 'An older reply', createdAt: 90 },
        { id: 'new', role: 'assistant', content: 'A labeled reply', createdAt: 110, model: 'subq-savant-1.4-free' },
      ],
    };
    const parsed = parseWorkspaceBackup(JSON.stringify(backup));
    expect(parsed).toEqual(backup);
  });

  it('rejects invalid JSON and malformed payloads', () => {
    expect(parseWorkspaceBackup('not json')).toBeNull();
    expect(parseWorkspaceBackup('null')).toBeNull();
    expect(parseWorkspaceBackup(JSON.stringify({ version: 2, tabs: [] }))).toBeNull();
    expect(parseWorkspaceBackup(JSON.stringify({ version: 1, tabs: [] }))).toBeNull();
    expect(parseWorkspaceBackup(JSON.stringify({ version: 1, tabs: [{ title: 'x' }] }))).toBeNull();
  });

  it('rejects oversized backups and oversized fields', () => {
    expect(parseWorkspaceBackup(' '.repeat(2_000_001))).toBeNull();
    expect(
      parseWorkspaceBackup(
        JSON.stringify({
          version: 1,
          tabs: [{ title: 'x', content: 'a'.repeat(1_000_001) }],
        })
      )
    ).toBeNull();
    expect(
      parseWorkspaceBackup(
        JSON.stringify({
          version: 1,
          tabs: [{ title: 'x'.repeat(1_001), content: 'a' }],
        })
      )
    ).toBeNull();
    const tooManyTabs = Array.from({ length: 201 }, (_, i) => ({
      id: `t${i}`,
      title: 'n',
      content: '',
    }));
    expect(parseWorkspaceBackup(JSON.stringify({ version: 1, tabs: tooManyTabs }))).toBeNull();
    const longTitle = JSON.stringify({ version: 1, tabs: [{ title: 'x'.repeat(501), content: 'a' }] });
    expect(parseWorkspaceBackup(longTitle)).toBeNull();
  });

  it('fixes duplicate ids, missing fields, and an invalid activeTabId', () => {
    const parsed = parseWorkspaceBackup(
      JSON.stringify({
        version: 1,
        activeTabId: 'missing',
        tabs: [
          { id: 'same', title: 'One', content: 'a' },
          { id: 'same', title: 'Two', content: 'b' },
          { title: 'Three', content: 'c', updatedAt: 50 },
        ],
      })
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.tabs).toHaveLength(3);
    const ids = new Set(parsed!.tabs.map((t) => t.id));
    expect(ids.size).toBe(3);
    expect(parsed!.activeTabId).toBe(parsed!.tabs[0].id);
    expect(typeof parsed!.tabs[0].updatedAt).toBe('number');
    expect(parsed!.tabs[2].updatedAt).toBe(50);
  });
});
