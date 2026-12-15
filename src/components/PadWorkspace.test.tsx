import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SHORTCUTS, loadShortcuts } from './PadWorkspace';

afterEach(() => {
  window.localStorage.clear();
});

describe('Workspace shortcut settings', () => {
  it('returns defaults when nothing is stored or the stored value is broken', () => {
    expect(loadShortcuts()).toEqual(DEFAULT_SHORTCUTS);
    window.localStorage.setItem('cipherpad:shortcuts', '{broken');
    expect(loadShortcuts()).toEqual(DEFAULT_SHORTCUTS);
  });

  it('migrates the old Mod+B toggle shortcut that clashed with editor bold', () => {
    window.localStorage.setItem(
      'cipherpad:shortcuts',
      JSON.stringify({ toggleSidebar: 'Mod+B', searchNotes: 'Alt+F', newNote: 'Mod+Shift+N' })
    );
    expect(loadShortcuts()).toEqual({
      toggleSidebar: DEFAULT_SHORTCUTS.toggleSidebar,
      searchNotes: 'Alt+F',
      newNote: 'Mod+Shift+N',
    });
  });

  it('keeps valid saved shortcuts', () => {
    window.localStorage.setItem(
      'cipherpad:shortcuts',
      JSON.stringify({ toggleSidebar: 'Alt+S', searchNotes: 'Alt+F', newNote: 'Alt+N' })
    );
    expect(loadShortcuts()).toEqual({
      toggleSidebar: 'Alt+S',
      searchNotes: 'Alt+F',
      newNote: 'Alt+N',
    });
  });
});
