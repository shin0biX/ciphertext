import type { NoteTab } from './types';

export interface TrashEntry {
  tab: NoteTab;
  index: number;
  deletedAt: number;
  /** Id of a blank replacement tab created when the last note was deleted. */
  replacedTabId?: string;
}

function isBlankNote(tab: NoteTab): boolean {
  return tab.title === 'Untitled' && tab.content.trim() === '';
}

export function restoreTabFromTrash(tabs: NoteTab[], entry: TrashEntry): NoteTab[] {
  const base = entry.replacedTabId
    ? tabs.filter((t) => !(t.id === entry.replacedTabId && isBlankNote(t)))
    : tabs;
  if (base.some((t) => t.id === entry.tab.id)) return base;
  const next = [...base];
  next.splice(Math.min(entry.index, next.length), 0, entry.tab);
  return next;
}
