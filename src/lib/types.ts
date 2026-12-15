export interface NoteTab {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
}

export interface PadPayload {
  version: 1;
  activeTabId: string;
  tabs: NoteTab[];
}

export interface EncryptedPadRecord {
  slug: string;
  exists: true;
  salt: string;
  iv: string;
  ciphertext: string;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export interface MissingPadRecord {
  slug: string;
  exists: false;
}

export type PadFetchResult = EncryptedPadRecord | MissingPadRecord;

export interface SavePadResponse {
  slug: string;
  version: number;
  updatedAt: number;
}

export type EditorMode = 'edit' | 'split' | 'preview';
export type ThemeMode = 'light' | 'dark';
