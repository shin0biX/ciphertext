import {
  isValidAiAction,
  isValidAiModelId,
  MAX_AI_ACTIONS,
  MAX_AI_CHAT_MESSAGES,
  MAX_AI_MESSAGE_CHARS,
  MAX_CONTENT_LENGTH,
  MAX_FOLDER_LENGTH,
  MAX_TABS,
  MAX_TITLE_LENGTH,
  validatePadPayloadDetailed,
} from './crypto';
import type { AiChatMessage, AiNoteAction, NoteTab, PadPayload } from './types';

function makeUniqueId(seen: Set<string>): string {
  for (let i = 0; i < 20; i++) {
    const id =
      globalThis.crypto?.randomUUID?.() ?? `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (!seen.has(id)) return id;
  }
  return `tab-${Date.now()}-${seen.size}`;
}

/**
 * Validates and normalizes an exported workspace backup (.json).
 * Returns null when the data is not a valid pad payload.
 */
const MAX_BACKUP_CHARS = 2_000_000;

function parseAiChatBackup(raw: unknown): AiChatMessage[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const messages: AiChatMessage[] = [];
  for (const item of raw.slice(-MAX_AI_CHAT_MESSAGES)) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    if ((m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') {
      continue;
    }
    const validActions = Array.isArray(m.actions)
      ? (m.actions.filter(isValidAiAction).slice(0, MAX_AI_ACTIONS) as AiNoteAction[])
      : undefined;
    messages.push({
      id: typeof m.id === 'string' && m.id ? m.id.slice(0, 100) : makeUniqueId(new Set()),
      role: m.role,
      content: m.content.slice(0, MAX_AI_MESSAGE_CHARS),
      createdAt:
        typeof m.createdAt === 'number' && Number.isFinite(m.createdAt) ? m.createdAt : Date.now(),
      ...(m.role === 'assistant' && isValidAiModelId(m.model) ? { model: m.model } : {}),
      ...(validActions && validActions.length > 0 ? { actions: validActions } : {}),
    });
  }
  return messages;
}

export function parseWorkspaceBackup(raw: string): PadPayload | null {
  if (typeof raw !== 'string' || raw.length > MAX_BACKUP_CHARS) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (
    record.version !== 1 ||
    !Array.isArray(record.tabs) ||
    record.tabs.length === 0 ||
    record.tabs.length > MAX_TABS
  ) {
    return null;
  }

  const seen = new Set<string>();
  const tabs: NoteTab[] = [];
  for (const item of record.tabs) {
    if (!item || typeof item !== 'object') return null;
    const tab = item as Record<string, unknown>;
    if (
      typeof tab.title !== 'string' ||
      typeof tab.content !== 'string' ||
      tab.title.length > MAX_TITLE_LENGTH ||
      tab.content.length > MAX_CONTENT_LENGTH
    ) {
      return null;
    }
    let id = typeof tab.id === 'string' && tab.id ? tab.id : makeUniqueId(seen);
    if (seen.has(id)) id = makeUniqueId(seen);
    seen.add(id);
    tabs.push({
      id,
      title: tab.title,
      content: tab.content,
      updatedAt:
        typeof tab.updatedAt === 'number' && Number.isFinite(tab.updatedAt)
          ? tab.updatedAt
          : Date.now(),
      ...(typeof tab.folder === 'string' && tab.folder.length <= MAX_FOLDER_LENGTH && tab.folder.trim()
        ? { folder: tab.folder }
        : {}),
    });
  }

  const activeTabId =
    typeof record.activeTabId === 'string' && seen.has(record.activeTabId)
      ? record.activeTabId
      : tabs[0].id;

  const aiChat = parseAiChatBackup(record.aiChat);
  const payload: PadPayload = { version: 1, activeTabId, tabs, ...(aiChat ? { aiChat } : {}) };
  return validatePadPayloadDetailed(payload) === null ? payload : null;
}
