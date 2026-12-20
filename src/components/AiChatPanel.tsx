import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Eraser,
  Eye,
  EyeOff,
  FileEdit,
  FilePlus2,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  Square,
  Type,
  X,
} from 'lucide-react';
import { aiProviderForKey, aiReasoningEfforts } from '../lib/ai-reasoning.mjs';
import {
  defaultModelForProvider,
  formatProviderLabel,
  type AiModelOption,
  type AiServerStatus,
  type AiSettings,
} from '../lib/ai';
import { clamp, startPointerDrag } from '../lib/resize';
import type { AiChatMessage, AiContextScope, AiNoteAction, NoteTab, ThemeMode } from '../lib/types';
import AiChatMarkdown from './AiChatMarkdown';
import { ResizeHandle } from './ResizeHandle';

interface AiChatPanelProps {
  open: boolean;
  theme: ThemeMode;
  width: number;
  onStartResize: (e: React.PointerEvent) => void;
  onStepResize: (delta: number) => void;
  onResetResize: () => void;
  onClose: () => void;
  messages: AiChatMessage[];
  sending: boolean;
  error: string | null;
  activeTab: NoteTab;
  tabs: NoteTab[];
  selectionText: string;
  onClearSelection: () => void;
  contextScope: AiContextScope;
  hasKey: boolean;
  opencodeLocked: boolean;
  opencodeUnlocked: boolean;
  onUnlockOpenCode: (password: string) => Promise<void>;
  onLockOpenCode: () => void;
  onChangeScope: (scope: AiContextScope) => void;
  aiSettings: AiSettings;
  aiServerStatus: AiServerStatus | null;
  fetchedModels: AiModelOption[];
  fetchingModels: boolean;
  fetchModelsError: string | null;
  onChangeAiSettings: (updater: (prev: AiSettings) => AiSettings) => void;
  onFetchAiModels: () => void;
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
  theme,
  width,
  onStartResize,
  onStepResize,
  onResetResize,
  onClose,
  messages,
  sending,
  error,
  activeTab,
  tabs,
  selectionText,
  onClearSelection,
  contextScope,
  hasKey,
  opencodeLocked,
  opencodeUnlocked,
  onUnlockOpenCode,
  onLockOpenCode,
  onChangeScope,
  aiSettings,
  aiServerStatus,
  fetchedModels,
  fetchingModels,
  fetchModelsError,
  onChangeAiSettings,
  onFetchAiModels,
  onSend,
  onCancel,
  onClearChat,
  onApplyAction,
  onRevertAction,
  onDismissAction,
  onOpenAiSettings,
  inputRef,
}: AiChatPanelProps) {
  const defaultComposerHeight =
    typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches ? 52 : 42;
  const [draft, setDraft] = useState('');
  const [composerHeight, setComposerHeight] = useState(defaultComposerHeight);
  const [unlockDraft, setUnlockDraft] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const localInputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const effectiveInputRef = inputRef ?? localInputRef;

  useEffect(() => {
    if (!open) return;
    window.requestAnimationFrame(() => effectiveInputRef.current?.focus());
  }, [open, effectiveInputRef]);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const closeOnOutside = (e: PointerEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const closeOnEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setModelMenuOpen(false);
    };
    window.addEventListener('pointerdown', closeOnOutside);
    window.addEventListener('keydown', closeOnEsc);
    return () => {
      window.removeEventListener('pointerdown', closeOnOutside);
      window.removeEventListener('keydown', closeOnEsc);
    };
  }, [modelMenuOpen]);

  useEffect(() => {
    if (!open || opencodeLocked) setModelMenuOpen(false);
  }, [open, opencodeLocked]);

  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, messages.length, sending]);

  if (!open) return null;

  const submitPrompt = () => {
    const trimmed = draft.trim();
    if (!trimmed || sending || opencodeLocked) return;
    setDraft('');
    onSend(trimmed);
  };

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = unlockDraft.trim();
    if (!trimmed || unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      await onUnlockOpenCode(trimmed);
      setUnlockDraft('');
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Incorrect server AI access password.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitPrompt();
    }
  };

  const effectiveProvider =
    aiSettings.provider !== 'auto'
      ? aiSettings.provider
      : aiSettings.apiKey.trim()
        ? aiProviderForKey(aiSettings.apiKey.trim(), aiSettings.baseUrl.trim())
        : aiServerStatus?.defaultProvider;
  const defaultQuickModel =
    (effectiveProvider === aiServerStatus?.defaultProvider && aiServerStatus?.defaultModel) ||
    defaultModelForProvider(effectiveProvider);
  const currentQuickModel = aiSettings.model.trim() || defaultQuickModel;
  const quickEfforts = aiReasoningEfforts({
    provider: effectiveProvider,
    model: currentQuickModel,
    baseUrl: aiSettings.baseUrl.trim(),
  });
  const quickEffortValue = quickEfforts.some((effort) => effort === aiSettings.reasoningEffort)
    ? aiSettings.reasoningEffort
    : 'auto';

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
      label: 'Show a diagram',
      prompt: 'Show a Mermaid flowchart for the topic in my current note here in the chat.',
    },
    {
      label: 'Ask anything',
      prompt: 'Explain how AES-GCM authenticated encryption works in simple terms.',
    },
  ];

  const startComposerResize = (e: React.PointerEvent) => {
    const startH = composerHeight;
    startPointerDrag(e, {
      axis: 'y',
      onDelta: (delta) => setComposerHeight(clamp(Math.round(startH - delta), 42, 260)),
    });
  };

  return (
    <aside
      aria-label="AI Assistant"
      style={{ '--ai-width': `${width}px` } as React.CSSProperties}
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-none flex-col border-l border-[var(--border)] bg-[var(--sidebar)] pt-safe shadow-popover md:relative md:inset-auto md:z-auto md:w-[var(--ai-width)] md:max-w-[70vw] md:shrink-0 md:pt-0 md:shadow-none print:hidden"
    >
      <ResizeHandle
        orientation="vertical"
        label="Resize AI chat panel"
        value={width}
        min={280}
        max={760}
        onStartDrag={onStartResize}
        onStep={(delta) => onStepResize(-delta)}
        onReset={onResetResize}
        className="hidden md:block absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize transition-colors hover:bg-[var(--accent)]/35 focus-visible:bg-[var(--accent)]/50"
      />
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--toolbar)] px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span className="shrink-0 text-[12.5px] font-semibold text-[var(--fg)]">AI Assistant</span>
          {hasKey && !opencodeLocked && (
            <div className="relative min-w-0" ref={modelMenuRef}>
              <button
                type="button"
                onClick={() => setModelMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={modelMenuOpen}
                aria-label={`AI model: ${currentQuickModel}`}
                title="Switch model and reasoning effort"
                className="cursor-pointer inline-flex h-6 min-w-0 max-w-[150px] items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 text-[11px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
              >
                <span className="truncate">{currentQuickModel}</span>
                <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
              {modelMenuOpen && (
                <div
                  aria-hidden="true"
                  onClick={() => setModelMenuOpen(false)}
                  className="fixed inset-0 z-30 bg-black/10 md:hidden"
                />
              )}
              {modelMenuOpen && (
                <div
                  role="menu"
                  aria-label="Quick AI settings"
                  className="fixed left-3 right-3 top-[calc(env(safe-area-inset-top)+3.25rem)] z-40 max-h-[calc(100dvh-6rem)] space-y-2.5 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 shadow-popover md:absolute md:top-8 md:right-auto md:left-0 md:z-30 md:max-h-none md:w-72 md:max-w-[calc(100vw-2rem)] md:overflow-visible"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="quick-ai-model" className="text-[11.5px] text-[var(--fg-muted)]">
                        Model · {formatProviderLabel(effectiveProvider)}
                      </label>
                      <button
                        type="button"
                        onClick={onFetchAiModels}
                        disabled={fetchingModels}
                        className="cursor-pointer inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-50"
                      >
                        {fetchingModels ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>Refresh</span>
                      </button>
                    </div>
                    <input
                      id="quick-ai-model"
                      type="text"
                      list="quick-ai-model-options"
                      value={aiSettings.model}
                      onChange={(e) => onChangeAiSettings((prev) => ({ ...prev, model: e.target.value }))}
                      placeholder={defaultQuickModel}
                      autoComplete="off"
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    />
                    <datalist id="quick-ai-model-options">
                      {fetchedModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.free ? `${m.id} (free)` : m.id}
                        </option>
                      ))}
                    </datalist>
                    {fetchedModels.length > 0 && (
                      <div
                        role="listbox"
                        aria-label="Available models"
                        className="mt-1.5 max-h-44 space-y-0.5 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--bg)] p-1"
                      >
                        {fetchedModels.map((m) => {
                          const selected = currentQuickModel === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onClick={() => {
                                onChangeAiSettings((prev) => ({ ...prev, model: m.id }));
                                setModelMenuOpen(false);
                              }}
                              className={`flex w-full cursor-pointer items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11.5px] transition-colors ${
                                selected
                                  ? 'bg-[var(--accent-soft)] font-medium text-[var(--fg)]'
                                  : 'text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]'
                              }`}
                            >
                              <span className="min-w-0 flex-1 truncate">{m.id}</span>
                              {m.free && (
                                <span className="shrink-0 rounded bg-[var(--ok-soft)] px-1 py-0.5 text-[10px] font-medium text-[var(--ok)]">
                                  Free
                                </span>
                              )}
                              {selected && (
                                <Check className="h-3 w-3 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {fetchedModels.length === 0 && !fetchModelsError && (
                      <p className="mt-1 text-[10.5px] text-[var(--fg-muted)]">
                        Tap Refresh to load the model list, or type a model id.
                      </p>
                    )}
                    {fetchModelsError && (
                      <p role="alert" className="mt-1 text-[10.5px] text-[var(--danger)]">
                        {fetchModelsError}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="quick-ai-effort" className="text-[11.5px] text-[var(--fg-muted)]">
                      Reasoning effort
                    </label>
                    <select
                      id="quick-ai-effort"
                      disabled={quickEfforts.length === 0}
                      value={quickEffortValue}
                      onChange={(e) => {
                        const reasoningEffort =
                          quickEfforts.find((effort) => effort === e.target.value) ?? 'auto';
                        onChangeAiSettings((prev) => ({ ...prev, reasoningEffort }));
                      }}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)] disabled:opacity-60"
                    >
                      <option value="auto">Model default</option>
                      {quickEfforts.map((effort) => (
                        <option key={effort} value={effort}>
                          {effort === 'xhigh' ? 'Extra high' : effort[0].toUpperCase() + effort.slice(1)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          {opencodeUnlocked && (
            <button
              type="button"
              onClick={onLockOpenCode}
              title="Lock server AI access"
              aria-label="Lock server AI access"
              className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {!opencodeLocked && messages.length > 0 && (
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
            onClick={onClose}
            title="Close AI Assistant"
            aria-label="Close AI Assistant"
            className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {hasKey && opencodeLocked ? (
        <div className="flex flex-1 flex-col justify-center px-4 py-6">
          <form
            onSubmit={(e) => void handleUnlockSubmit(e)}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-[12.5px]"
          >
            <div className="flex items-center gap-2 font-medium text-[var(--fg)]">
              <Lock className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <span>AI Assistant locked</span>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--fg-muted)]">
              Enter the access password to use the server AI, or use your own API key.
            </p>
            <div className="relative mt-3">
              <input
                type={showUnlockPassword ? 'text' : 'password'}
                value={unlockDraft}
                onChange={(e) => {
                  setUnlockDraft(e.target.value);
                  setUnlockError(null);
                }}
                placeholder="Access password"
                aria-label="Access password"
                autoComplete="off"
                className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 pr-8 text-[12.5px] text-[var(--fg)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => setShowUnlockPassword((v) => !v)}
                aria-label={showUnlockPassword ? 'Hide access password' : 'Show access password'}
                className="cursor-pointer absolute inset-y-0 right-1 my-auto flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
              >
                {showUnlockPassword ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
            {unlockError && (
              <p role="alert" className="mt-2 text-[11.5px] text-[var(--danger)]">
                {unlockError}
              </p>
            )}
            <button
              type="submit"
              disabled={!unlockDraft.trim() || unlocking}
              className="cursor-pointer mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {unlocking && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>Unlock</span>
            </button>

            <div className="my-3 flex items-center gap-2 text-[11px] text-[var(--fg-muted)]">
              <span className="h-px flex-1 bg-[var(--border)]" />
              <span>or</span>
              <span className="h-px flex-1 bg-[var(--border)]" />
            </div>

            <button
              type="button"
              onClick={onOpenAiSettings}
              className="cursor-pointer w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-[12px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Use your own API key
            </button>
          </form>
        </div>
      ) : (
        <>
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
                  aria-pressed={contextScope === scope}
                  className={`cursor-pointer rounded py-1 font-medium transition-colors ${
                    contextScope === scope
                      ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-[var(--fg-muted)]">
              {contextScope === 'none'
                ? 'Sends chat history and your message to the AI provider.'
                : contextScope === 'all'
                  ? 'Shares workspace notes with the AI provider when you send a message.'
                  : `Shares "${activeTab.title || 'Untitled'}" with the AI provider when you send a message.`}
            </p>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {!hasKey && (
              <div className="rounded-lg border border-[var(--warn)]/30 bg-[var(--warn-soft)] p-3 text-[12px] text-[var(--warn)]">
                <p className="font-medium">AI key needed</p>
                <p className="mt-1 leading-relaxed">
                  Add your provider key in Workspace Settings to start chatting.
                </p>
                <button
                  type="button"
                  onClick={onOpenAiSettings}
                  className="cursor-pointer mt-2 rounded-md bg-[var(--surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--fg)] shadow-xs hover:bg-[var(--surface-hover)]"
                >
                  Open AI Settings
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
                className={`ai-chat-message min-w-0 max-w-[92%] break-words rounded-xl px-3 py-2 text-[12.5px] leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-[var(--accent)] text-[var(--on-accent)] whitespace-pre-wrap'
                    : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)]'
                }`}
              >
                {msg.role === 'user' ? (
                  msg.content
                ) : (
                  <>
                    <p
                      title={msg.model}
                      className="mb-1.5 truncate text-[10.5px] font-medium text-[var(--fg-muted)]"
                    >
                      {msg.model && <span className="sr-only">Answered by </span>}
                      {msg.model ?? 'Model not recorded'}
                    </p>
                    <AiChatMarkdown content={msg.content} theme={theme} />
                  </>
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
      <div className="relative shrink-0 border-t border-[var(--border)] bg-[var(--toolbar)] p-2.5 pb-safe">
        <ResizeHandle
          orientation="horizontal"
          label="Resize chat input"
          value={composerHeight}
          min={42}
          max={260}
          onStartDrag={startComposerResize}
          onStep={(delta) => setComposerHeight((h) => clamp(h - delta, 42, 260))}
          onReset={() => setComposerHeight(defaultComposerHeight)}
          className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize transition-colors hover:bg-[var(--accent)]/35 focus-visible:bg-[var(--accent)]/50"
        />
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
            style={{ height: `${composerHeight}px` }}
            className="min-h-[42px] max-h-[260px] w-full resize-none bg-transparent px-1.5 py-1 text-[12.5px] text-[var(--fg)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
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
        </>
      )}
    </aside>
  );
}
