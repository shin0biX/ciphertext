import { describe, expect, it } from 'vitest';
import { restoreTabFromTrash } from './trash';
import type { NoteTab } from './types';

const tab = (id: string, title = id): NoteTab => ({
  id,
  title,
  content: `content ${id}`,
  updatedAt: 1,
});

describe('Trash restore helper', () => {
  it('restores a note at its original position', () => {
    const current = [tab('a'), tab('c')];
    const restored = restoreTabFromTrash(current, {
      tab: tab('b'),
      index: 1,
      deletedAt: 2,
    });
    expect(restored.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('removes the blank replacement tab when restoring the only note', () => {
    const blank: NoteTab = { id: 'blank', title: 'Untitled', content: '', updatedAt: 1 };
    const restored = restoreTabFromTrash([blank], {
      tab: tab('old'),
      index: 0,
      deletedAt: 2,
      replacedTabId: 'blank',
    });
    expect(restored.map((t) => t.id)).toEqual(['old']);
  });

  it('keeps the replacement tab when the user typed into it', () => {
    const edited: NoteTab = { ...tab('blank', 'Untitled'), content: 'my new note' };
    const restored = restoreTabFromTrash([edited], {
      tab: tab('old'),
      index: 0,
      deletedAt: 2,
      replacedTabId: 'blank',
    });
    expect(restored.map((t) => t.id)).toEqual(['old', 'blank']);
  });

  it('does not add a duplicate note id', () => {
    const current = [tab('a')];
    const restored = restoreTabFromTrash(current, {
      tab: tab('a'),
      index: 0,
      deletedAt: 2,
    });
    expect(restored.map((t) => t.id)).toEqual(['a']);
  });
});
