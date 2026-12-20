import type { NoteTab } from './types';

export const MAX_FOLDER_LENGTH = 200;

/**
 * Normalizes a folder path for note organization. Supports nested folders
 * with "/" separators (for example "Work/2026"). Empty means the root.
 */
export function normalizeFolder(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const parts = raw
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter((part) => part.length > 0 && part !== '.' && part !== '..');
  return parts.join('/').slice(0, MAX_FOLDER_LENGTH);
}

export function listFolders(tabs: NoteTab[]): string[] {
  const folders = new Set<string>();
  for (const tab of tabs) {
    const folder = normalizeFolder(tab.folder);
    if (folder) folders.add(folder);
  }
  return Array.from(folders).sort((a, b) => a.localeCompare(b));
}

export function folderDisplayName(folder: string): string {
  return normalizeFolder(folder).split('/').join(' / ');
}
