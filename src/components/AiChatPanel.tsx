import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Eraser,
  FileEdit,
  FilePlus2,
  KeyRound,
  Loader2,
  RotateCcw,
  SendHorizontal,
  Settings,
  Sparkles,
  Square,
  Type,
  X,
} from 'lucide-react';
import {
  defaultModelForProvider,
  type AiModelOption,
  type AiServerStatus,
  type AiSettings,
} from '../lib/ai';
import type { AiChatMessage, AiContextScope, AiNoteAction, NoteTab } from '../lib/types';
import { AiConfigForm, formatProviderLabel } from './AiConfigForm';

interface AiChatPanelProps {
  open: boolean;
  onClose: () => void;
  messages: AiChatMessage[];
  sending: boolean;
  error: string | null;
  activeTab: NoteTab;
  tabs: NoteTab[];
  selectionText: string;
  onClearSelection: () => void;
  settings: AiSettings;
  onUpdateSettings: (updater: (prev: AiSettings) => AiSettings) => void;
  serverStatus: AiServerStatus | null;
  fetchedModels: AiModelOption[];
  fetchingModels: boolean;
  fetchModelsError: string | null;
  onFetchModels: () => void;
  onChangeScope: (scope: AiContextScope) => void;
  onSend: (prompt: string) => void;
  onCancel: () => void;
  onClearChat: () => void;
  onApplyAction: (messageId: string, actionId: string) => void;
  onRevertAction: (messageId: string, actionId: string) => void;
  onDismissAction: (messageId: string, actionId: string) => void;
  onOpenAiSettings: () => void;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

function ActionCard({
  action,
  tabs,
  onApply,
  onRevert,
  onDismiss,
}: {
  action: AiNoteAction;
  tabs: NoteTab[];
  onApply: () => void;
  onRevert: () => void;
  onDismiss: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const targetTitle =
    action.type === 'create_note'
      ? action.title
      : (action.tabId ? tabs.find((t) => t.id === action.tabId)?.title : undefined) || 'Active note';

  const Icon =
    action.type === 'create_note'
      ? FilePlus2
      : action.type === 'rename_note'
        ? Type
        : FileEdit;

  const badgeLabel =
    action.type === 'create_note'
      ? 'New note'
      : action.type === 'rename_note'
        ? 'Rename note'
        : action.mode === 'append'
          ? 'Append to note'
          : action.mode === 'prepend'
            ? 'Prepend to note'
            : action.mode === 'replace_text'
              ? 'Edit snippet'
              : 'Replace note';

  const previewText =
    action.type === 'create_note'
      ? action.content
      : action.type === 'rename_note'
        ? `New title: ${action.title}`
        : action.mode === 'replace_text'
          ? `- ${action.findText ?? ''}\n+ ${action.replaceText ?? ''}`
          : action.content ?? '';

  return (
    <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-[12px]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
            <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span>{badgeLabel}</span>
            <span>·</span>
            <span className="truncate text-[var(--fg)]">{targetTitle}</span>
          </div>
          <p className="mt-1 text-[12.5px] font-medium text-[var(--fg)]">{action.summary}</p>
        </div>

        {previewText && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Hide edit preview' : 'Show edit preview'}
            className="cursor-pointer inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
          >
            <span>{expanded ? 'Hide' : 'Preview'}</span>
            {expanded ? (
              <ChevronUp className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {expanded && previewText && (
        <pre className="mt-2 max-h-40 overflow-auto rounded border border-[var(--border)] bg-[var(--sidebar)] p-2 font-mono text-[11px] whitespace-pre-wrap text-[var(--fg)]">
          {previewText}
        </pre>
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        {action.status === 'pending' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onApply}
              className="cursor-pointer inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Apply</span>
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="cursor-pointer rounded-md border border-[var(--border)] px-2 py-1 text-[11.5px] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              Dismiss
            </button>
          </div>
        )}

        {action.status === 'applied' && (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--ok)]">
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Applied</span>
            </span>
            <button
              type="button"
              onClick={onRevert}
              className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-0.5 text-[11.5px] text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Undo</span>
            </button>
          </div>
        )}

        {action.status === 'reverted' && (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-[11.5px] text-[var(--fg-muted)]">Reverted</span>
            <button
              type="button"
              onClick={onApply}
              className="cursor-pointer rounded-md border border-[var(--border)] px-2 py-0.5 text-[11.5px] text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Re-apply
            </button>
          </div>
        )}

        {action.status === 'dismissed' && (
          <span className="text-[11.5px] text-[var(--fg-muted)]">Dismissed</span>
        )}
      </div>
    </div>
  );
}

export function AiChatPanel({
  open,
  onClose,
  messages,
  sending,
  error,
  activeTab,
  tabs,
  selectionText,
  onClearSelection,
  settings,
  onUpdateSettings,
  serverStatus,
  fetchedModels,
  fetchingModels,
  fetchModelsError,
  onFetchModels,
  onChangeScope,
  onSend,
  onCancel,
  onClearChat,
  onApplyAction,
  onRevertAction,
  onDismissAction,
  onOpenAiSettings,
  inputRef,
}: AiChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [renderMd, setRenderMd] = useState<((md: string) => string) | null>(null);
  const localInputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const effectiveInputRef = inputRef ?? localInputRef;

  useEffect(() => {
    if (!open || renderMd) return;
    let cancelled = false;
    void import('../lib/markdown').then((mod) => {
      if (!cancelled) setRenderMd(() => mod.renderSafeMarkdown);
    });
    return () => {
      cancelled = true;
    };
  }, [open, renderMd]);

  useEffect(() => {
    if (!open) return;
    window.requestAnimationFrame(() => effectiveInputRef.current?.focus());
  }, [open, effectiveInputRef]);

  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, messages.length, sending]);

  if (!open) return null;

  const hasKey = Boolean(settings.apiKey.trim() || serverStatus?.serverConfigured);
  const activeProvider =
    settings.provider === 'auto' ? serverStatus?.defaultProvider : settings.provider;
  const activeModel =
    settings.model.trim() ||
    (settings.provider === 'auto' || settings.provider === serverStatus?.defaultProvider
      ? serverStatus?.defaultModel
      : null) ||
    (activeProvider ? defaultModelForProvider(activeProvider) : 'Not set');

  const submitPrompt = () => {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    setDraft('');
    onSend(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitPrompt();
    }
  };

  const starterPrompts = [
    {
      label: 'Summarize note',
      prompt: 'Summarize my current note in clear bullet points.',
    },
    {
      label: 'Polish & format',
      prompt: 'Improve the writing and format my current note cleanly with Markdown.',
    },
    {
      label: 'Add Mermaid diagram',
      prompt: 'Create a Mermaid flowchart for the topic in my current note and update the note.',
    },
    {
      label: 'Ask anything',
      prompt: 'Explain how AES-GCM authenticated encryption works in simple terms.',
    },
  ];

  return (
    <aside
      aria-label="AI Assistant"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[420px] flex-col border-l border-[var(--border)] bg-[var(--sidebar)] shadow-popover md:static md:z-auto md:w-[370px] lg:w-[400px] md:shrink-0 md:shadow-none print:hidden"
    >
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--toolbar)] px-3">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
          <span className="text-[12.5px] font-semibold text-[var(--fg)]">AI Assistant</span>
        </div>

        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              title="Clear chat history"
              aria-label="Clear chat history"
              className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            title="Configure API key and model"
            aria-expanded={configOpen}
            aria-label="Configure AI key and model"
            className={`cursor-pointer inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
              configOpen
                ? 'bg-[var(--accent-soft)] text-[var(--fg)]'
                : 'text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]'
            }`}
          >
            <KeyRound className="h-3 w-3" aria-hidden="true" />
            <span>Key &amp; Model</span>
          </button>
          <button
            type="button"
            onClick={onOpenAiSettings}
            title="Workspace settings"
            aria-label="AI settings"
            className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close AI Assistant"
            aria-label="Close AI Assistant"
            className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Context Scope Bar */}
      <div className="border-b border-[var(--border)] bg-[var(--toolbar)]/60 px-3 py-2">
        <div
          role="group"
          aria-label="AI note context scope"
          className="grid grid-cols-3 rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-[11.5px]"
        >
          {(
            [
              ['active', 'This note'],
              ['all', `All (${tabs.length})`],
              ['none', 'Chat only'],
            ] as [AiContextScope, string][]
          ).map(([scope, label]) => (
            <button
              key={scope}
              type="button"
              onClick={() => onChangeScope(scope)}
              aria-pressed={settings.contextScope === scope}
              className={`cursor-pointer rounded py-1 font-medium transition-colors ${
                settings.contextScope === scope
                  ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-[var(--fg-muted)]">
          {settings.contextScope === 'none'
            ? 'Sends chat history and your message to the AI provider.'
            : settings.contextScope === 'all'
              ? 'Shares workspace notes with the AI provider when you send a message.'
              : `Shares "${activeTab.title || 'Untitled'}" with the AI provider when you send a message.`}
        </p>

        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)]">
          <span className="truncate font-mono">
            {formatProviderLabel(activeProvider)} · {activeModel}
            {settings.apiKey.trim() ? ' (custom key)' : serverStatus?.serverConfigured ? ' (system key)' : ''}
          </span>
          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            className="cursor-pointer shrink-0 font-medium text-[var(--accent)] hover:underline"
          >
            {configOpen ? 'Hide config' : 'Change'}
          </button>
        </div>
      </div>

      {configOpen && (
        <div className="border-b border-[var(--border)] bg-[var(--surface)] p-3">
          <AiConfigForm
            idPrefix="panel-ai"
            settings={settings}
            onChange={onUpdateSettings}
            serverStatus={serverStatus}
            fetchedModels={fetchedModels}
            fetchingModels={fetchingModels}
            fetchModelsError={fetchModelsError}
            onFetchModels={onFetchModels}
          />
        </div>
      )}

      {/* Messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {!hasKey && (
          <div className="rounded-lg border border-[var(--warn)]/30 bg-[var(--warn-soft)] p-3 text-[12px] text-[var(--warn)]">
            <p className="font-medium">AI key needed</p>
            <p className="mt-1 leading-relaxed">
              Add an API key below (OpenCode Go, OpenRouter, DeepSeek, Groq, Gemini, Anthropic, or OpenAI), or configure one on the server.
            </p>
            <button
              type="button"
              onClick={() => setConfigOpen(true)}
              className="cursor-pointer mt-2 rounded-md bg-[var(--surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--fg)] shadow-xs hover:bg-[var(--surface-hover)]"
            >
              Configure Key &amp; Model
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]">
              <Bot className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
            </div>
            <p className="mt-3 text-[13px] font-medium text-[var(--fg)]">
              Chat &amp; edit notes with AI
            </p>
            <p className="mt-1 max-w-[260px] text-[12px] leading-relaxed text-[var(--fg-muted)]">
              Ask general questions, discuss your notes, or ask me to update, format, or create new notes.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {starterPrompts.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onSend(item.prompt)}
                  disabled={sending}
                  className="cursor-pointer rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11.5px] text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-3 py-2 text-[12.5px] leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-[var(--accent)] text-[var(--on-accent)] whitespace-pre-wrap'
                    : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)]'
                }`}
              >
                {msg.role === 'user' ? (
                  msg.content
                ) : renderMd ? (
                  <div
                    className="prose-cipher text-[12.5px]"
                    dangerouslySetInnerHTML={{ __html: renderMd(msg.content) }}
                  />
                ) : (
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                )}

                {msg.actions?.map((action) => (
                  <ActionCard
                    key={action.id}
                    action={action}
                    tabs={tabs}
                    onApply={() => onApplyAction(msg.id, action.id)}
                    onRevert={() => onRevertAction(msg.id, action.id)}
                    onDismiss={() => onDismissAction(msg.id, action.id)}
                  />
                ))}
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px] text-[var(--fg-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" />
            <span>Thinking…</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
          >
            {error}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-[var(--border)] bg-[var(--toolbar)] p-2.5">
        {selectionText.trim() && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] text-[var(--fg-muted)]">
            <span className="truncate">
              Selection attached ({selectionText.length} chars)
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Detach selection"
              className="cursor-pointer rounded p-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1.5 focus-within:ring-2 focus-within:ring-[var(--accent)]">
          <textarea
            ref={effectiveInputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={2}
            placeholder="Ask anything or tell AI to edit your note..."
            aria-label="Message AI assistant"
            className="max-h-36 min-h-[42px] w-full resize-none bg-transparent px-1.5 py-1 text-[12.5px] text-[var(--fg)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
          />
          {sending ? (
            <button
              type="button"
              onClick={onCancel}
              title="Stop request"
              aria-label="Stop AI request"
              className="cursor-pointer inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submitPrompt}
              disabled={!draft.trim()}
              title="Send (Enter)"
              aria-label="Send message"
              className="cursor-pointer inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--surface-hover)] disabled:text-[var(--fg-muted)]"
            >
              <SendHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
