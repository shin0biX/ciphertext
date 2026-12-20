import { diffWordsWithSpace } from 'diff';
import { AI_REASONING_EFFORTS, type ReasoningEffort } from './ai-reasoning.mjs';
import { ApiError } from './api';
import type {
  AiChatMessage,
  AiContextScope,
  AiNoteAction,
  AiProvider,
  NoteTab,
} from './types';

export interface AiSettings {
  provider: 'auto' | AiProvider;
  apiKey: string;
  accessPassword: string;
  model: string;
  baseUrl: string;
  autoApply: boolean;
  contextScope: AiContextScope;
  reasoningEffort: 'auto' | ReasoningEffort;
}

export interface AiServerStatus {
  serverConfigured: boolean;
  defaultProvider: AiProvider | null;
  defaultModel: string | null;
  availableServerProviders: AiProvider[];
  opencodePasswordRequired?: boolean;
}

export interface AiModelOption {
  id: string;
  name: string;
  free?: boolean;
}

export interface AiModelsResponse {
  provider: AiProvider;
  models: AiModelOption[];
  defaultModel: string;
}

export interface AiChatResponse {
  reply: string;
  actions: AiNoteAction[];
  provider: AiProvider;
  model: string;
}

const AI_SETTINGS_STORAGE_KEY = 'cipherpad:ai-settings';

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'auto',
  apiKey: '',
  accessPassword: '',
  model: '',
  baseUrl: '',
  autoApply: false,
  contextScope: 'active',
  reasoningEffort: 'auto',
};

export function defaultModelForProvider(provider: AiProvider | null | undefined): string {
  if (provider === 'opencode') return 'subq-savant-1.4-free';
  if (provider === 'anthropic') return 'claude-3-5-sonnet-latest';
  if (provider === 'openai') return 'gpt-4o-mini';
  if (provider === 'gemini') return 'gemini-2.5-flash';
  return 'default';
}

export function formatProviderLabel(provider: string | null | undefined): string {
  if (provider === 'opencode') return 'OpenCode Go';
  if (provider === 'gemini') return 'Gemini';
  if (provider === 'anthropic') return 'Anthropic';
  if (provider === 'openai') return 'OpenAI / Compatible';
  return 'Auto';
}

export function loadAiSettings(): AiSettings {
  try {
    const raw = window.localStorage.getItem(AI_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_AI_SETTINGS;
    const p = JSON.parse(raw) as Partial<AiSettings>;
    const provider =
      p.provider === 'opencode' ||
      p.provider === 'gemini' ||
      p.provider === 'anthropic' ||
      p.provider === 'openai' ||
      p.provider === 'auto'
        ? p.provider
        : DEFAULT_AI_SETTINGS.provider;
    const contextScope =
      p.contextScope === 'active' || p.contextScope === 'all' || p.contextScope === 'none'
        ? p.contextScope
        : DEFAULT_AI_SETTINGS.contextScope;
    return {
      provider,
      apiKey: typeof p.apiKey === 'string' ? p.apiKey : '',
      accessPassword: typeof p.accessPassword === 'string' ? p.accessPassword : '',
      model: typeof p.model === 'string' ? p.model : '',
      baseUrl: typeof p.baseUrl === 'string' ? p.baseUrl : '',
      autoApply: typeof p.autoApply === 'boolean' ? p.autoApply : false,
      contextScope,
      reasoningEffort: AI_REASONING_EFFORTS.find((effort) => effort === p.reasoningEffort) ?? 'auto',
    };
  } catch {
    return DEFAULT_AI_SETTINGS;
  }
}

export function saveAiSettings(settings: AiSettings): void {
  try {
    window.localStorage.setItem(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors (e.g. private browsing).
  }
}

async function requestAiApi<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error || 'REQUEST_FAILED',
      data.message || `AI request failed (${res.status})`
    );
  }
  return data as T;
}

export async function fetchAiStatus(): Promise<AiServerStatus> {
  return requestAiApi<AiServerStatus>('/api/ai/status');
}

export async function authorizeOpenCodeAccess(password: string): Promise<{ authorized: boolean }> {
  return requestAiApi<{ authorized: boolean }>('/api/ai/authorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
}

function buildProviderConfigPayload(settings: AiSettings): Record<string, string> {
  const providerConfig: Record<string, string> = {};
  if (settings.provider !== 'auto') providerConfig.provider = settings.provider;
  if (settings.apiKey.trim()) {
    providerConfig.apiKey = settings.apiKey.trim();
  } else if (settings.accessPassword.trim()) {
    providerConfig.accessPassword = settings.accessPassword.trim();
  }
  if (settings.model.trim()) providerConfig.model = settings.model.trim();
  if (
    (settings.provider === 'openai' ||
      settings.provider === 'opencode' ||
      settings.provider === 'anthropic' ||
      settings.provider === 'auto') &&
    settings.baseUrl.trim()
  ) {
    providerConfig.baseUrl = settings.baseUrl.trim();
  }
  return providerConfig;
}

export async function fetchAiModels(
  settings: AiSettings,
  signal?: AbortSignal
): Promise<AiModelsResponse> {
  return requestAiApi<AiModelsResponse>('/api/ai/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      providerConfig: buildProviderConfigPayload(settings),
    }),
  });
}

export async function sendAiChat(params: {
  messages: Pick<AiChatMessage, 'role' | 'content'>[];
  scope: AiContextScope;
  activeTabId: string;
  tabs: NoteTab[];
  selection?: string;
  settings: AiSettings;
  sessionId?: string;
  signal?: AbortSignal;
}): Promise<AiChatResponse> {
  const { messages, scope, activeTabId, tabs, selection, settings, sessionId, signal } = params;
  const scopedTabs =
    scope === 'none'
      ? []
      : scope === 'active'
        ? tabs.filter((t) => t.id === activeTabId)
        : tabs;

  const providerConfig = buildProviderConfigPayload(settings);
  if (settings.reasoningEffort !== 'auto') providerConfig.reasoningEffort = settings.reasoningEffort;

  return requestAiApi<AiChatResponse>('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      sessionId,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      context: {
        scope,
        activeTabId,
        selection: selection ?? '',
        tabs: scopedTabs.map((t) => ({ id: t.id, title: t.title, content: t.content })),
      },
      providerConfig,
    }),
  });
}

function makeNoteId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
}

export interface ActionExecutionResult {
  tabs: NoteTab[];
  activeTabId: string;
  action: AiNoteAction;
  error?: string;
}

export interface AiEditRange {
  start: number;
  end: number;
}

export function getAiEditRanges(before: string, after: string, action?: AiNoteAction): AiEditRange[] {
  if (before === after) return [];

  let offset = 0;
  if (action?.type === 'update_note') {
    if (action.mode === 'append') {
      return [{ start: before.trimEnd().length, end: after.length }];
    }
    if (action.mode === 'prepend') {
      return [{ start: 0, end: after.length - before.trimStart().length }];
    }
    if (action.mode === 'replace_text') {
      const find = action.findText?.replace(/\r\n?/g, '\n') ?? '';
      const start = before.indexOf(find);
      const replacementLength = find.length + after.length - before.length;
      if (find && start !== -1) {
        offset = start;
        before = find;
        after = after.slice(start, start + replacementLength);
      }
    }
  }

  const parts = diffWordsWithSpace(before, after, { timeout: 40 });
  if (!parts) {
    let start = 0;
    let end = after.length;
    while (start < end && before[start] === after[start]) start++;
    let oldEnd = before.length;
    while (oldEnd > start && end > start && before[oldEnd - 1] === after[end - 1]) {
      oldEnd--;
      end--;
    }
    return [{ start: offset + start, end: offset + end }];
  }

  const ranges: AiEditRange[] = [];
  let change: AiEditRange | undefined;
  for (const part of parts) {
    if (!part.added && !part.removed) {
      offset += part.value.length;
      change = undefined;
      continue;
    }
    if (!change) {
      change = { start: offset, end: offset };
      ranges.push(change);
    }
    if (part.added) {
      offset += part.value.length;
      change.end = offset;
    }
  }
  return ranges;
}

export function applyAiAction(
  tabs: NoteTab[],
  activeTabId: string,
  action: AiNoteAction
): ActionExecutionResult {
  const now = Date.now();

  if (action.type === 'create_note') {
    const newId = makeNoteId();
    const newTab: NoteTab = {
      id: newId,
      title: action.title || 'Untitled AI Note',
      content: action.content,
      updatedAt: now,
    };
    return {
      tabs: [newTab, ...tabs],
      activeTabId: newId,
      action: {
        ...action,
        status: 'applied',
        createdTabId: newId,
        previousActiveTabId: activeTabId,
      },
    };
  }

  const targetId = action.tabId || activeTabId;
  const target = tabs.find((t) => t.id === targetId);
  if (!target) {
    return {
      tabs,
      activeTabId,
      action,
      error: 'Target note could not be found.',
    };
  }

  if (action.type === 'rename_note') {
    const updatedTabs = tabs.map((t) =>
      t.id === target.id ? { ...t, title: action.title, updatedAt: now } : t
    );
    return {
      tabs: updatedTabs,
      activeTabId,
      action: {
        ...action,
        status: 'applied',
        previousSnapshot: { tabId: target.id, title: target.title },
      },
    };
  }

  // update_note
  let nextContent = target.content;
  const patchText = action.content ?? '';
  if (action.mode === 'replace') {
    nextContent = patchText;
  } else if (action.mode === 'append') {
    nextContent = target.content.trimEnd()
      ? `${target.content.trimEnd()}\n\n${patchText}`
      : patchText;
  } else if (action.mode === 'prepend') {
    nextContent = target.content.trimStart()
      ? `${patchText}\n\n${target.content.trimStart()}`
      : patchText;
  } else if (action.mode === 'replace_text') {
    const find = action.findText ?? '';
    const replace = action.replaceText ?? '';
    if (!find || !target.content.includes(find)) {
      return {
        tabs,
        activeTabId,
        action,
        error: 'Could not find the target snippet in the note.',
      };
    }
    nextContent = target.content.replace(find, () => replace);
  }

  const nextTitle = typeof action.title === 'string' && action.title.trim() ? action.title : target.title;
  const updatedTabs = tabs.map((t) =>
    t.id === target.id
      ? { ...t, title: nextTitle, content: nextContent, updatedAt: now }
      : t
  );

  return {
    tabs: updatedTabs,
    activeTabId: target.id,
    action: {
      ...action,
      status: 'applied',
      previousSnapshot: {
        tabId: target.id,
        title: target.title,
        content: target.content,
      },
    },
  };
}

export function revertAiAction(
  tabs: NoteTab[],
  activeTabId: string,
  action: AiNoteAction
): ActionExecutionResult {
  const now = Date.now();

  if (action.type === 'create_note') {
    const createdId = action.createdTabId;
    if (!createdId || !tabs.some((t) => t.id === createdId)) {
      return {
        tabs,
        activeTabId,
        action: { ...action, status: 'reverted' },
      };
    }
    const remaining = tabs.filter((t) => t.id !== createdId);
    if (remaining.length === 0) {
      const blankId = makeNoteId();
      return {
        tabs: [{ id: blankId, title: 'Untitled', content: '', updatedAt: now }],
        activeTabId: blankId,
        action: { ...action, status: 'reverted' },
      };
    }
    const nextActive =
      action.previousActiveTabId && remaining.some((t) => t.id === action.previousActiveTabId)
        ? action.previousActiveTabId
        : remaining[0].id;
    return {
      tabs: remaining,
      activeTabId: activeTabId === createdId ? nextActive : activeTabId,
      action: { ...action, status: 'reverted' },
    };
  }

  if (action.type === 'rename_note') {
    const snap = action.previousSnapshot;
    if (!snap) {
      return {
        tabs,
        activeTabId,
        action,
        error: 'No undo snapshot saved for this edit.',
      };
    }
    if (!tabs.some((t) => t.id === snap.tabId)) {
      return {
        tabs,
        activeTabId,
        action,
        error: 'Target note no longer exists.',
      };
    }
    return {
      tabs: tabs.map((t) => (t.id === snap.tabId ? { ...t, title: snap.title, updatedAt: now } : t)),
      activeTabId,
      action: { ...action, status: 'reverted' },
    };
  }

  const snap = action.previousSnapshot;
  if (!snap) {
    return {
      tabs,
      activeTabId,
      action,
      error: 'No undo snapshot saved for this edit.',
    };
  }
  if (!tabs.some((t) => t.id === snap.tabId)) {
    return {
      tabs,
      activeTabId,
      action,
      error: 'Target note no longer exists.',
    };
  }

  return {
    tabs: tabs.map((t) =>
      t.id === snap.tabId
        ? { ...t, title: snap.title, content: snap.content, updatedAt: now }
        : t
    ),
    activeTabId,
    action: { ...action, status: 'reverted' },
  };
}
