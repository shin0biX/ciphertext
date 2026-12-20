import { useState, type FormEvent } from 'react';
import { Check, Eye, EyeOff, Loader2, Lock, RefreshCw } from 'lucide-react';
import { aiProviderForKey, aiReasoningEfforts } from '../lib/ai-reasoning.mjs';
import {
  defaultModelForProvider,
  formatProviderLabel,
  type AiModelOption,
  type AiServerStatus,
  type AiSettings,
} from '../lib/ai';

interface AiConfigFormProps {
  settings: AiSettings;
  onChange: (updater: (prev: AiSettings) => AiSettings) => void;
  serverStatus: AiServerStatus | null;
  fetchedModels: AiModelOption[];
  fetchingModels: boolean;
  fetchModelsError: string | null;
  onFetchModels: () => void;
  onUnlockOpenCode?: (password: string) => Promise<void>;
  onLockOpenCode?: () => void;
  idPrefix?: string;
}

const CUSTOM_MODEL_SENTINEL = '__custom__';

const OPENAI_PRESETS: Array<{ label: string; provider: AiSettings['provider']; baseUrl: string }> = [
  { label: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1' },
  { label: 'DeepSeek', provider: 'openai', baseUrl: 'https://api.deepseek.com/v1' },
  { label: 'Groq', provider: 'openai', baseUrl: 'https://api.groq.com/openai/v1' },
  { label: 'xAI', provider: 'openai', baseUrl: 'https://api.x.ai/v1' },
  { label: 'OpenCode Zen', provider: 'opencode', baseUrl: 'https://opencode.ai/zen/v1' },
  { label: 'OpenCode Go', provider: 'opencode', baseUrl: 'https://opencode.ai/zen/go/v1' },
];

export function AiConfigForm({
  settings,
  onChange,
  serverStatus,
  fetchedModels,
  fetchingModels,
  fetchModelsError,
  onFetchModels,
  onUnlockOpenCode,
  onLockOpenCode,
  idPrefix = 'ai',
}: AiConfigFormProps) {
  const serverAvailable = Boolean(serverStatus?.serverConfigured);
  const passwordGated = Boolean(
    serverStatus?.serverAccessPasswordRequired ?? serverStatus?.opencodePasswordRequired
  );
  const serverUnlocked = Boolean(settings.accessPassword.trim());
  const canUseServer = serverAvailable && (!passwordGated || serverUnlocked);
  const usingServerMode =
    canUseServer &&
    !settings.apiKey.trim() &&
    (settings.provider === 'auto' || settings.provider === serverStatus?.defaultProvider);

  const [modeTab, setModeTab] = useState<'server' | 'custom'>(() =>
    usingServerMode ? 'server' : 'custom'
  );
  const [showKey, setShowKey] = useState(false);
  const [showAccessPassword, setShowAccessPassword] = useState(false);
  const [unlockDraft, setUnlockDraft] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [forceCustomModel, setForceCustomModel] = useState(false);

  const effectiveMode = canUseServer ? modeTab : 'custom';

  const effectiveProvider =
    settings.provider !== 'auto'
      ? settings.provider
      : settings.apiKey.trim()
        ? aiProviderForKey(settings.apiKey.trim(), settings.baseUrl.trim())
        : effectiveMode === 'server'
          ? serverStatus?.defaultProvider
          : null;
  const defaultPlaceholder =
    (effectiveMode === 'server' &&
      effectiveProvider === serverStatus?.defaultProvider &&
      serverStatus?.defaultModel) ||
    defaultModelForProvider(effectiveProvider);
  const efforts = aiReasoningEfforts({
    provider: effectiveProvider,
    model: settings.model.trim() || defaultPlaceholder,
    baseUrl: settings.baseUrl.trim(),
  });

  const hasModelInList =
    fetchedModels.length > 0 && fetchedModels.some((m) => m.id === settings.model);
  const showSelect =
    fetchedModels.length > 0 && !forceCustomModel && (settings.model === '' || hasModelInList);

  const switchToServer = () => {
    setModeTab('server');
    setForceCustomModel(false);
    onChange((prev) => ({
      ...prev,
      provider: 'auto',
      apiKey: '',
      baseUrl: '',
    }));
  };

  const switchToCustom = () => {
    setModeTab('custom');
    setForceCustomModel(false);
  };

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = unlockDraft.trim();
    if (!trimmed || unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      if (onUnlockOpenCode) {
        await onUnlockOpenCode(trimmed);
      } else {
        onChange((prev) => ({ ...prev, accessPassword: trimmed }));
      }
      setModeTab('server');
      setForceCustomModel(false);
      setUnlockDraft('');
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Incorrect access password.');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="space-y-3 text-[12.5px]">
      {canUseServer && (
        <div
          role="group"
          aria-label="AI connection mode"
          className="grid grid-cols-2 rounded-md border border-[var(--border)] bg-[var(--sidebar)] p-0.5 text-[12px]"
        >
          <button
            type="button"
            aria-pressed={effectiveMode === 'server'}
            onClick={switchToServer}
            className={`cursor-pointer rounded py-1.5 transition-colors ${
              effectiveMode === 'server'
                ? 'bg-[var(--surface)] font-medium text-[var(--fg)] shadow-xs'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
          >
            Default ({formatProviderLabel(serverStatus?.defaultProvider)})
          </button>
          <button
            type="button"
            aria-pressed={effectiveMode === 'custom'}
            onClick={switchToCustom}
            className={`cursor-pointer rounded py-1.5 transition-colors ${
              effectiveMode === 'custom'
                ? 'bg-[var(--surface)] font-medium text-[var(--fg)] shadow-xs'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
          >
            Custom API Key
          </button>
        </div>
      )}

      {effectiveMode === 'server' && passwordGated && serverUnlocked && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12px]">
              <Check className="h-3.5 w-3.5 text-[var(--ok)]" aria-hidden="true" />
              <span className="font-medium text-[var(--fg)]">Server AI unlocked</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setModeTab('custom');
                if (onLockOpenCode) onLockOpenCode();
                else onChange((prev) => ({ ...prev, accessPassword: '' }));
              }}
              className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11.5px] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>Lock</span>
            </button>
          </div>
        </div>
      )}

      {serverAvailable && passwordGated && !serverUnlocked && (
        <details className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
          <summary className="cursor-pointer flex items-center gap-1.5 text-[12px] font-medium text-[var(--fg)]">
            <Lock className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>Have a server access password?</span>
          </summary>
          <form onSubmit={(e) => void handleUnlockSubmit(e)} className="mt-2.5 space-y-2">
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <input
                  id={`${idPrefix}-access-password`}
                  type={showAccessPassword ? 'text' : 'password'}
                  value={unlockDraft}
                  onChange={(e) => {
                    setUnlockDraft(e.target.value);
                    setUnlockError(null);
                  }}
                  placeholder="Enter access password"
                  aria-label="Access password"
                  autoComplete="off"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 pr-8 text-[12px] text-[var(--fg)]"
                />
                <button
                  type="button"
                  onClick={() => setShowAccessPassword((v) => !v)}
                  aria-label={showAccessPassword ? 'Hide access password' : 'Show access password'}
                  className="cursor-pointer absolute inset-y-0 right-1 my-auto flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                >
                  {showAccessPassword ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
              <button
                type="submit"
                disabled={!unlockDraft.trim() || unlocking}
                className="cursor-pointer inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {unlocking && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                <span>Unlock</span>
              </button>
            </div>
            {unlockError && (
              <p role="alert" className="text-[11.5px] text-[var(--danger)]">
                {unlockError}
              </p>
            )}
          </form>
        </details>
      )}

      {effectiveMode === 'custom' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor={`${idPrefix}-provider`} className="block text-[11.5px] text-[var(--fg-muted)]">
                Provider
              </label>
              <select
                id={`${idPrefix}-provider`}
                value={settings.provider}
                onChange={(e) => {
                  const nextProvider = e.target.value as AiSettings['provider'];
                  setForceCustomModel(false);
                  onChange((prev) => ({
                    ...prev,
                    provider: nextProvider,
                    model: '',
                    baseUrl: '',
                  }));
                }}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
              >
                <option value="auto">
                  Auto (
                  {settings.apiKey.trim()
                    ? formatProviderLabel(effectiveProvider)
                    : 'detect from key'}
                  )
                </option>
                <option value="openai">OpenAI-compatible / Custom URL</option>
                <option value="gemini">Google Gemini</option>
                <option value="anthropic">Anthropic (Claude)</option>
                <option value="opencode">OpenCode Go</option>
              </select>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-api-key`} className="block text-[11.5px] text-[var(--fg-muted)]">
                API key (stored locally)
              </label>
              <div className="relative mt-1">
                <input
                  id={`${idPrefix}-api-key`}
                  type={showKey ? 'text' : 'password'}
                  value={settings.apiKey}
                  onChange={(e) => onChange((prev) => ({ ...prev, apiKey: e.target.value }))}
                  placeholder="Paste your API key"
                  autoComplete="off"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 pr-8 text-[12px] text-[var(--fg)]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  className="cursor-pointer absolute inset-y-0 right-1 my-auto flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                >
                  {showKey ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {settings.provider !== 'gemini' && (
            <details className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
              <summary className="cursor-pointer text-[11.5px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]">
                Custom endpoint &amp; presets
              </summary>
              <div className="mt-2 space-y-2">
                <input
                  id={`${idPrefix}-base-url`}
                  type="url"
                  value={settings.baseUrl}
                  onChange={(e) => onChange((prev) => ({ ...prev, baseUrl: e.target.value }))}
                  placeholder={
                    settings.provider === 'opencode'
                      ? 'https://opencode.ai/zen/go/v1'
                      : settings.provider === 'anthropic'
                        ? 'https://api.anthropic.com/v1'
                        : 'https://api.openai.com/v1'
                  }
                  aria-label="Custom Base URL"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
                />
                <div className="flex flex-wrap gap-1">
                  {OPENAI_PRESETS.map((preset) => {
                    const active = settings.baseUrl === preset.baseUrl;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setForceCustomModel(false);
                          onChange((prev) => ({
                            ...prev,
                            provider: preset.provider,
                            baseUrl: preset.baseUrl,
                            model: '',
                          }));
                        }}
                        className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px] transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--fg)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </details>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <div className="flex h-5 items-center justify-between gap-2">
            <label htmlFor={`${idPrefix}-model`} className="block text-[11.5px] text-[var(--fg-muted)]">
              Model
            </label>
            <button
              type="button"
              onClick={onFetchModels}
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

          {showSelect ? (
            <select
              id={`${idPrefix}-model`}
              value={settings.model}
              onChange={(e) => {
                const val = e.target.value;
                if (val === CUSTOM_MODEL_SENTINEL) {
                  setForceCustomModel(true);
                  return;
                }
                onChange((prev) => ({ ...prev, model: val }));
              }}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
            >
              <option value="">Default ({defaultPlaceholder})</option>
              {fetchedModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.free ? `${m.id} (free)` : m.id}
                </option>
              ))}
              <option value={CUSTOM_MODEL_SENTINEL}>Custom model ID…</option>
            </select>
          ) : (
            <div className="mt-1 flex gap-1">
              <input
                id={`${idPrefix}-model`}
                type="text"
                value={settings.model}
                onChange={(e) => onChange((prev) => ({ ...prev, model: e.target.value }))}
                placeholder={defaultPlaceholder}
                className="w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
              />
              {fetchedModels.length > 0 && (
                <button
                  type="button"
                  onClick={() => setForceCustomModel(false)}
                  className="cursor-pointer shrink-0 rounded-md border border-[var(--border)] px-2 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                >
                  List
                </button>
              )}
            </div>
          )}
        </div>

        <div>
          <div className="flex h-5 items-center">
            <label htmlFor={`${idPrefix}-effort`} className="block text-[11.5px] text-[var(--fg-muted)]">
              Reasoning effort
            </label>
          </div>
          <select
            id={`${idPrefix}-effort`}
            disabled={efforts.length === 0}
            value={efforts.some((effort) => effort === settings.reasoningEffort) ? settings.reasoningEffort : 'auto'}
            onChange={(event) => {
              const reasoningEffort = efforts.find((effort) => effort === event.target.value) ?? 'auto';
              onChange((prev) => ({ ...prev, reasoningEffort }));
            }}
            className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)] disabled:opacity-60"
          >
            <option value="auto">Model default</option>
            {efforts.map((effort) => (
              <option key={effort} value={effort}>
                {effort === 'xhigh' ? 'Extra high' : effort[0].toUpperCase() + effort.slice(1)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {fetchModelsError && (
        <p role="alert" className="text-[11.5px] text-[var(--danger)]">
          {fetchModelsError}
        </p>
      )}

      <label className="flex cursor-pointer items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[12.5px]">
        <span>Auto-apply AI note edits</span>
        <input
          type="checkbox"
          checked={settings.autoApply}
          onChange={(e) =>
            onChange((prev) => ({ ...prev, autoApply: e.target.checked }))
          }
          className="h-4 w-4 accent-[var(--accent)]"
        />
      </label>
    </div>
  );
}
