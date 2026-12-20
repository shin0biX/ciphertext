export interface NoteTab {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
  folder?: string;
}

export type AiProvider = 'opencode' | 'gemini' | 'anthropic' | 'openai';
export type AiContextScope = 'active' | 'all' | 'none';
export type AiActionStatus = 'pending' | 'applied' | 'reverted' | 'dismissed';

export interface AiUpdateNoteAction {
  id: string;
  type: 'update_note';
  tabId?: string;
  mode: 'replace' | 'append' | 'prepend' | 'replace_text';
  title?: string;
  content?: string;
  findText?: string;
  replaceText?: string;
  summary: string;
  status: AiActionStatus;
  previousSnapshot?: {
    tabId: string;
    title: string;
    content: string;
  };
}

export interface AiCreateNoteAction {
  id: string;
  type: 'create_note';
  title: string;
  content: string;
  summary: string;
  status: AiActionStatus;
  createdTabId?: string;
  previousActiveTabId?: string;
}

export interface AiRenameNoteAction {
  id: string;
  type: 'rename_note';
  tabId?: string;
  title: string;
  summary: string;
  status: AiActionStatus;
  previousSnapshot?: {
    tabId: string;
    title: string;
  };
}

export type AiNoteAction = AiUpdateNoteAction | AiCreateNoteAction | AiRenameNoteAction;

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  model?: string;
  actions?: AiNoteAction[];
}

export interface PadPayload {
  version: 1;
  activeTabId: string;
  tabs: NoteTab[];
  aiChat?: AiChatMessage[];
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

export interface SharedNotePayload {
  title: string;
  content: string;
  createdAt: number;
}

export interface EncryptedShareRecord {
  id: string;
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: number;
  expiresAt?: number;
}
